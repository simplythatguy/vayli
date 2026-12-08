import Foundation

/// Where the app's audio files live, and the guard that keeps deletion inside the app.
enum AppDirectories {
  /// Natural-voice clips: Application Support (kept until the app deletes them, unlike Caches),
  /// excluded from iCloud and device backups because they can be fetched again.
  static func clipCache() throws -> URL {
    let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    var directory = base.appendingPathComponent("TingAudioCache", isDirectory: true)
    if !FileManager.default.fileExists(atPath: directory.path) {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try directory.setResourceValues(values)
    }
    return directory
  }

  /// Where the live interpreter saves utterance clips (`LiveEngine.clipDirectory()`: Application Support,
  /// never purged, excluded from backup), and the Caches folder earlier builds wrote them to (older log
  /// lines may still point there until they are deleted).
  static var recordedClips: [URL] {
    let manager = FileManager.default
    return [
      manager.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("TingRecordedClips", isDirectory: true),
      manager.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("clips", isDirectory: true),
    ]
  }

  /// A cache key is a plain file name.
  static func isValidKey(_ key: String) -> Bool {
    !key.isEmpty && key.count <= 200 && key != "." && key != ".." && !key.contains("/") && !key.contains("\0")
  }

  /// True when `path`, with `..` and symlinks resolved, is inside the app's own container.
  static func isInsideContainer(_ path: String) -> Bool {
    let home = URL(fileURLWithPath: NSHomeDirectory()).standardizedFileURL.resolvingSymlinksInPath().path
    let target = URL(fileURLWithPath: path).standardizedFileURL.resolvingSymlinksInPath().path
    return target.hasPrefix(home + "/")
  }

  /// Bytes of a file, or of everything under a directory; 0 when missing.
  static func size(of url: URL) -> Int64 {
    let manager = FileManager.default
    var isDirectory: ObjCBool = false
    guard manager.fileExists(atPath: url.path, isDirectory: &isDirectory) else { return 0 }
    let keys: Set<URLResourceKey> = [.totalFileAllocatedSizeKey, .fileSizeKey, .isRegularFileKey]
    if !isDirectory.boolValue { return fileBytes(url, keys: keys) }
    var total: Int64 = 0
    let entries = manager.enumerator(at: url, includingPropertiesForKeys: Array(keys))
    while let entry = entries?.nextObject() as? URL {
      total += fileBytes(entry, keys: keys)
    }
    return total
  }

  private static func fileBytes(_ url: URL, keys: Set<URLResourceKey>) -> Int64 {
    guard let values = try? url.resourceValues(forKeys: keys), values.isRegularFile ?? true else { return 0 }
    return Int64(values.fileSize ?? 0)
  }
}
