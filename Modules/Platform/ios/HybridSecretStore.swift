import Foundation
import NitroModules

final class HybridSecretStore: HybridSecretStoreSpec {
  static func get(key: String) throws -> String? {
    try Keychain.read(key)
  }

  static func set(key: String, value: String) throws {
    try Keychain.write(key, value)
  }

  static func remove(key: String) throws {
    try Keychain.delete(key)
  }
}
