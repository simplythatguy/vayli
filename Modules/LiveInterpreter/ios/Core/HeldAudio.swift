import Foundation

/// Translated audio that is not on the player yet: held while a voice waits (an output switch, a
/// turn in `speakerTurns`, a mode change), and the backlog a released voice is still feeding to
/// the player. In order, oldest first.
///
/// Bounded: kept as the session's own 24 kHz mono 16-bit PCM (routed to channels only when it is
/// scheduled), the newest `memoryLimitSamples` in memory and anything older spilled to a file that
/// is read back one item at a time. Past `maxSamples` in all, the oldest audio is dropped and
/// counted. Used on one queue only.
final class HeldAudio {
  struct Item: Equatable {
    /// Silence to play before `pcm` (the jitter cushion before speech that starts a burst).
    var leadingSilenceSamples: Int
    var pcm: [Int16]
    /// Fade the first 4 ms in (after a forced hole).
    var fadeIn: Bool

    var samples: Int { leadingSilenceSamples + pcm.count }
  }

  let memoryLimitSamples: Int
  let maxSamples: Int
  private let directory: URL
  private let name: String
  /// Re-queued audio from the player (an engine restart): older than everything else.
  private var front: [Item] = []
  /// Newest items, in memory.
  private var memory: [Item] = []
  private var memoryPcmSamples = 0
  // Spilled items, oldest of all after `front`: a file of records written at the end, read from `readOffset`.
  private var file: FileHandle?
  private var fileURL: URL?
  private var readOffset: UInt64 = 0
  private var writeOffset: UInt64 = 0
  private var spilledCount = 0
  private(set) var totalSamples = 0
  /// Samples dropped because more than `maxSamples` was waiting.
  private(set) var droppedSamples = 0
  /// Largest number of samples ever spilled at once (for the sustained-session measurement).
  private(set) var peakSpilledBytes = 0

  /// Defaults: 20 s in memory (960 KB), 10 minutes in all (spill file at most 28.8 MB).
  init(name: String, directory: URL = FileManager.default.temporaryDirectory.appendingPathComponent("ting-held", isDirectory: true),
       memoryLimitSamples: Int = 20 * LiveProtocol.outputSampleRate, maxSamples: Int = 600 * LiveProtocol.outputSampleRate) {
    self.name = name
    self.directory = directory
    self.memoryLimitSamples = memoryLimitSamples
    self.maxSamples = maxSamples
  }

  deinit {
    closeFile()
  }

  var isEmpty: Bool { front.isEmpty && memory.isEmpty && spilledCount == 0 }
  var durationMs: Double { Double(totalSamples) / Double(LiveProtocol.outputSampleRate) * 1000 }
  /// PCM bytes held in memory now.
  var memoryBytes: Int { (memoryPcmSamples + front.reduce(0) { $0 + $1.pcm.count }) * 2 }
  var spilledBytes: Int { Int(writeOffset - readOffset) }

  func append(_ item: Item) {
    memory.append(item)
    memoryPcmSamples += item.pcm.count
    totalSamples += item.samples
    while memoryPcmSamples > memoryLimitSamples, memory.count > 1 {
      let oldest = memory.removeFirst()
      memoryPcmSamples -= oldest.pcm.count
      spill(oldest)
    }
    while totalSamples > maxSamples, let dropped = popFirst() {
      droppedSamples += dropped.samples
    }
  }

  /// Puts items back at the very front, in their order (audio taken off the player by a restart).
  func prepend(_ items: [Item]) {
    front.insert(contentsOf: items, at: 0)
    totalSamples += items.reduce(0) { $0 + $1.samples }
  }

  /// The oldest item, removed.
  func popFirst() -> Item? {
    let item: Item?
    if !front.isEmpty {
      item = front.removeFirst()
    } else if spilledCount > 0 {
      item = readSpilled()
    } else if !memory.isEmpty {
      let first = memory.removeFirst()
      memoryPcmSamples -= first.pcm.count
      item = first
    } else {
      item = nil
    }
    if let item { totalSamples -= item.samples }
    if spilledCount == 0 { closeFile() }
    return item
  }

  func removeAll() {
    front.removeAll()
    memory.removeAll()
    memoryPcmSamples = 0
    totalSamples = 0
    spilledCount = 0
    closeFile()
  }

  // MARK: Spill file: records of [leading silence Int32][count Int32][fade UInt8][count × Int16 LE]

  private func spill(_ item: Item) {
    if file == nil { openFile() }
    guard let file else {
      // No file (disk full, sandbox): keep it in memory rather than lose it.
      memory.insert(item, at: 0)
      memoryPcmSamples += item.pcm.count
      return
    }
    var record = Data(capacity: 9 + item.pcm.count * 2)
    withUnsafeBytes(of: Int32(item.leadingSilenceSamples).littleEndian) { record.append(contentsOf: $0) }
    withUnsafeBytes(of: Int32(item.pcm.count).littleEndian) { record.append(contentsOf: $0) }
    record.append(item.fadeIn ? 1 : 0)
    item.pcm.withUnsafeBytes { record.append(contentsOf: $0) }
    do {
      try file.seek(toOffset: writeOffset)
      try file.write(contentsOf: record)
      writeOffset += UInt64(record.count)
      spilledCount += 1
      peakSpilledBytes = max(peakSpilledBytes, spilledBytes)
    } catch {
      memory.insert(item, at: 0)
      memoryPcmSamples += item.pcm.count
    }
  }

  private func readSpilled() -> Item? {
    guard let file else { spilledCount = 0; return nil }
    do {
      try file.seek(toOffset: readOffset)
      guard let header = try file.read(upToCount: 9), header.count == 9 else { throw CocoaError(.fileReadCorruptFile) }
      let silence = header.withUnsafeBytes { Int(Int32(littleEndian: $0.loadUnaligned(fromByteOffset: 0, as: Int32.self))) }
      let count = header.withUnsafeBytes { Int(Int32(littleEndian: $0.loadUnaligned(fromByteOffset: 4, as: Int32.self))) }
      let fade = header[header.startIndex + 8] == 1
      let body = count > 0 ? (try file.read(upToCount: count * 2) ?? Data()) : Data()
      guard body.count == count * 2 else { throw CocoaError(.fileReadCorruptFile) }
      var pcm = [Int16](repeating: 0, count: count)
      pcm.withUnsafeMutableBytes { _ = body.copyBytes(to: $0) }
      readOffset += UInt64(9 + count * 2)
      spilledCount -= 1
      return Item(leadingSilenceSamples: silence, pcm: pcm.map { Int16(littleEndian: $0) }, fadeIn: fade)
    } catch {
      spilledCount = 0
      closeFile()
      return nil
    }
  }

  private func openFile() {
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let url = directory.appendingPathComponent("\(name)-\(UUID().uuidString).pcm")
    guard FileManager.default.createFile(atPath: url.path, contents: nil),
          let handle = try? FileHandle(forUpdating: url) else { return }
    file = handle
    fileURL = url
    readOffset = 0
    writeOffset = 0
  }

  private func closeFile() {
    try? file?.close()
    file = nil
    if let fileURL { try? FileManager.default.removeItem(at: fileURL) }
    fileURL = nil
    readOffset = 0
    writeOffset = 0
  }
}
