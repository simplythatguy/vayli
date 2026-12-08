import Foundation
import NitroModules

/// File work for JS. Every promise runs on one serial I/O queue, so a write and a later lookup or
/// delete of the same key happen in call order.
final class HybridAppFiles: HybridAppFilesSpec {
  private static let queue = DispatchQueue(label: "ting.platform.files", qos: .utility)

  static func cachedClipPath(key: String) throws -> String? {
    guard AppDirectories.isValidKey(key) else { return nil }
    let url = try AppDirectories.clipCache().appendingPathComponent(key)
    return FileManager.default.fileExists(atPath: url.path) ? url.path : nil
  }

  static func writeCachedClip(key: String, bytes: ArrayBuffer) throws -> any Promise<String> {
    guard AppDirectories.isValidKey(key) else {
      return Promise_swift__String.rejected(with: RuntimeError("Invalid cache key \"\(key)\""))
    }
    // The JS buffer is only valid during this call: copy it before leaving the JS thread.
    let data = bytes.toData(copyIfNeeded: true)
    return Promise_swift__String.parallel(queue) {
      let url = try AppDirectories.clipCache().appendingPathComponent(key)
      try data.write(to: url, options: .atomic)
      return url.path
    }
  }

  static func removeCachedClip(key: String) throws -> any Promise<Bool> {
    guard AppDirectories.isValidKey(key) else { return Promise_bool.resolved(with: false) }
    return Promise_bool.parallel(queue) {
      let url = try AppDirectories.clipCache().appendingPathComponent(key)
      guard FileManager.default.fileExists(atPath: url.path) else { return false }
      try FileManager.default.removeItem(at: url)
      return true
    }
  }

  static func cachedClipsSize() throws -> any Promise<Double> {
    Promise_double.parallel(queue) { Double(AppDirectories.size(of: try AppDirectories.clipCache())) }
  }

  static func clearCachedClips() throws -> any Promise<Void> {
    Promise_void.parallel(queue) {
      let directory = try AppDirectories.clipCache()
      for entry in try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) {
        try FileManager.default.removeItem(at: entry)
      }
    }
  }

  static func sizeOfFiles(paths: [String]) throws -> any Promise<Double> {
    Promise_double.parallel(queue) {
      Double(paths.reduce(Int64(0)) { $0 + AppDirectories.size(of: URL(fileURLWithPath: $1)) })
    }
  }

  static func removeFiles(paths: [String]) throws -> any Promise<Double> {
    Promise_double.parallel(queue) {
      var removed = 0
      for path in paths where !path.isEmpty && AppDirectories.isInsideContainer(path) {
        guard FileManager.default.fileExists(atPath: path) else { continue }
        try FileManager.default.removeItem(atPath: path)
        removed += 1
      }
      return Double(removed)
    }
  }

  static func recordedClipsSize() throws -> any Promise<Double> {
    Promise_double.parallel(queue) { Double(AppDirectories.recordedClips.reduce(Int64(0)) { $0 + AppDirectories.size(of: $1) }) }
  }
}
