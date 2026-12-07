import Foundation

/// The voiceprints on disk: one JSON file of numbers (centroid vectors, seconds heard, names the
/// owner gave). No audio. Application Support, excluded from iCloud and device backups, protected
/// until the phone is first unlocked after a restart. Written atomically; deleted by `forgetAll`.
struct SpeakerStore {
  let url: URL

  static func directory() throws -> URL {
    let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    var directory = base.appendingPathComponent("TingSpeakers", isDirectory: true)
    if !FileManager.default.fileExists(atPath: directory.path) {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try directory.setResourceValues(values)
    return directory
  }

  func load() -> SpeakerBookState? {
    guard let data = try? Data(contentsOf: url),
          let state = try? JSONDecoder().decode(SpeakerBookState.self, from: data),
          state.version == SpeakerBookState().version else { return nil }
    return state
  }

  func save(_ state: SpeakerBookState) {
    guard let data = try? JSONEncoder().encode(state) else { return }
    #if os(iOS)
    try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    #else
    try? data.write(to: url, options: [.atomic])
    #endif
  }

  func delete() {
    try? FileManager.default.removeItem(at: url)
  }
}
