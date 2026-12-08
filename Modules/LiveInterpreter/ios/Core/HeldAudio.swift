import Foundation

/// Translated audio that is not on the player yet: held while a voice waits (an output switch, a
/// turn in `speakerTurns`, a mode change), and the backlog a released voice is still feeding to
/// the player. In order, oldest first.
///
/// Bounded in memory and on disk: kept as the session's own 24 kHz mono 16-bit PCM (routed to
/// channels only when it is scheduled), the newest `memoryLimitSamples` in memory and anything older
/// spilled to segment files of about `segmentBytes`, read back one item at a time; a segment is
/// deleted as soon as it has been read, so the files hold the waiting audio plus at most one segment.
/// Past `maxSamples` in all, the oldest audio is dropped and counted. When a spill cannot be written
/// (disk full, sandbox), the item that would have gone to the file (the oldest in memory) is dropped
/// and counted instead, so memory stays at `memoryLimitSamples`. Used on one queue only.
final class HeldAudio {
  struct Item: Equatable {
    /// Silence to play before `pcm` (the jitter cushion before speech that starts a burst).
    var leadingSilenceSamples: Int
    var pcm: [Int16]
    /// Fade the first 4 ms in (after a forced hole).
    var fadeIn: Bool

    var samples: Int { leadingSilenceSamples + pcm.count }
  }

  /// One spill file: records written at `writeOffset`, read from `readOffset`.
  private final class Segment {
    let handle: FileHandle
    let url: URL
    var readOffset: UInt64 = 0
    var writeOffset: UInt64 = 0
    var count = 0
    var samples = 0

    init(handle: FileHandle, url: URL) {
      self.handle = handle
      self.url = url
    }

    func delete() {
      try? handle.close()
      try? FileManager.default.removeItem(at: url)
    }
  }

  let memoryLimitSamples: Int
  let maxSamples: Int
  let segmentBytes: Int
  private let directory: URL
  private let name: String
  /// Re-queued audio from the player (an engine restart): older than everything else.
  private var front: [Item] = []
  /// Newest items, in memory.
  private var memory: [Item] = []
  private var memoryPcmSamples = 0
  /// Spilled items, oldest of all after `front`, oldest segment first.
  private var segments: [Segment] = []
  private(set) var totalSamples = 0
  /// Samples dropped: more than `maxSamples` waiting, or a spill that could not be written or read back.
  private(set) var droppedSamples = 0
  /// Largest number of bytes ever spilled at once (for the sustained-session measurement).
  private(set) var peakSpilledBytes = 0

  /// Defaults: 20 s in memory (960 KB), 10 minutes in all (28.8 MB spilled at most), 1 MB segments.
  init(name: String, directory: URL = FileManager.default.temporaryDirectory.appendingPathComponent("ting-held", isDirectory: true),
       memoryLimitSamples: Int = 20 * LiveProtocol.outputSampleRate, maxSamples: Int = 600 * LiveProtocol.outputSampleRate,
       segmentBytes: Int = 1 << 20) {
    self.name = name
    self.directory = directory
    self.memoryLimitSamples = memoryLimitSamples
    self.maxSamples = maxSamples
    self.segmentBytes = segmentBytes
  }

  deinit {
    removeSegments()
  }

  var isEmpty: Bool { front.isEmpty && memory.isEmpty && segments.isEmpty }
  var durationMs: Double { Double(totalSamples) / Double(LiveProtocol.outputSampleRate) * 1000 }
  /// PCM bytes held in memory now.
  var memoryBytes: Int { (memoryPcmSamples + front.reduce(0) { $0 + $1.pcm.count }) * 2 }
  /// Spilled bytes not read back yet.
  var spilledBytes: Int { segments.reduce(0) { $0 + Int($1.writeOffset - $1.readOffset) } }

  func append(_ item: Item) {
    memory.append(item)
    memoryPcmSamples += item.pcm.count
    totalSamples += item.samples
    while memoryPcmSamples > memoryLimitSamples, memory.count > 1 {
      let oldest = memory.removeFirst()
      memoryPcmSamples -= oldest.pcm.count
      if !spill(oldest) { drop(oldest.samples) }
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
    if !front.isEmpty {
      let item = front.removeFirst()
      totalSamples -= item.samples
      return item
    }
    while let segment = segments.first {
      if let item = readSpilled(segment) {
        totalSamples -= item.samples
        return item
      }
    }
    guard !memory.isEmpty else { return nil }
    let item = memory.removeFirst()
    memoryPcmSamples -= item.pcm.count
    totalSamples -= item.samples
    return item
  }

  func removeAll() {
    front.removeAll()
    memory.removeAll()
    memoryPcmSamples = 0
    totalSamples = 0
    removeSegments()
  }

  private func drop(_ samples: Int) {
    totalSamples -= samples
    droppedSamples += samples
  }

  // MARK: Spill files: records of [leading silence Int32][count Int32][fade UInt8][count × Int16 LE]

  /// Writes the item at the end of the newest segment (a new one once it is full). False when it cannot.
  private func spill(_ item: Item) -> Bool {
    if segments.last.map({ $0.writeOffset >= UInt64(segmentBytes) }) ?? true {
      guard let segment = openSegment() else { return false }
      segments.append(segment)
    }
    let segment = segments[segments.count - 1]
    var record = Data(capacity: 9 + item.pcm.count * 2)
    withUnsafeBytes(of: Int32(item.leadingSilenceSamples).littleEndian) { record.append(contentsOf: $0) }
    withUnsafeBytes(of: Int32(item.pcm.count).littleEndian) { record.append(contentsOf: $0) }
    record.append(item.fadeIn ? 1 : 0)
    item.pcm.withUnsafeBytes { record.append(contentsOf: $0) }
    do {
      try segment.handle.seek(toOffset: segment.writeOffset)
      try segment.handle.write(contentsOf: record)
    } catch {
      if segment.count == 0 { segments.removeLast(); segment.delete() }
      return false
    }
    segment.writeOffset += UInt64(record.count)
    segment.count += 1
    segment.samples += item.samples
    peakSpilledBytes = max(peakSpilledBytes, spilledBytes)
    return true
  }

  /// The segment's next item. A segment read to its end is deleted; one that cannot be read is
  /// dropped whole and counted.
  private func readSpilled(_ segment: Segment) -> Item? {
    do {
      try segment.handle.seek(toOffset: segment.readOffset)
      guard let header = try segment.handle.read(upToCount: 9), header.count == 9 else { throw CocoaError(.fileReadCorruptFile) }
      let silence = header.withUnsafeBytes { Int(Int32(littleEndian: $0.loadUnaligned(fromByteOffset: 0, as: Int32.self))) }
      let count = header.withUnsafeBytes { Int(Int32(littleEndian: $0.loadUnaligned(fromByteOffset: 4, as: Int32.self))) }
      let fade = header[header.startIndex + 8] == 1
      let body = count > 0 ? (try segment.handle.read(upToCount: count * 2) ?? Data()) : Data()
      guard body.count == count * 2 else { throw CocoaError(.fileReadCorruptFile) }
      var pcm = [Int16](repeating: 0, count: count)
      pcm.withUnsafeMutableBytes { _ = body.copyBytes(to: $0) }
      let item = Item(leadingSilenceSamples: silence, pcm: pcm.map { Int16(littleEndian: $0) }, fadeIn: fade)
      segment.readOffset += UInt64(9 + count * 2)
      segment.count -= 1
      segment.samples -= item.samples
      if segment.count == 0 { removeFirstSegment() }
      return item
    } catch {
      drop(segment.samples)
      removeFirstSegment()
      return nil
    }
  }

  private func openSegment() -> Segment? {
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let url = directory.appendingPathComponent("\(name)-\(UUID().uuidString).pcm")
    guard FileManager.default.createFile(atPath: url.path, contents: nil),
          let handle = try? FileHandle(forUpdating: url) else { return nil }
    return Segment(handle: handle, url: url)
  }

  private func removeFirstSegment() {
    segments.removeFirst().delete()
  }

  private func removeSegments() {
    for segment in segments { segment.delete() }
    segments.removeAll()
  }
}
