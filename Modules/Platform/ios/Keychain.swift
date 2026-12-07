import Foundation
import Security

/// Generic-password items under one service, readable after the first unlock since boot and never
/// copied off this device (not in backups, not restored to another phone).
enum Keychain {
  static let service = (Bundle.main.bundleIdentifier ?? "ting") + ".secrets"

  private static func query(_ key: String) -> [String: Any] {
    [kSecClass as String: kSecClassGenericPassword,
     kSecAttrService as String: service,
     kSecAttrAccount as String: key]
  }

  static func read(_ key: String) throws -> String? {
    var request = query(key)
    request[kSecReturnData as String] = true
    request[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(request as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = result as? Data else { throw failure("read", status) }
    return String(data: data, encoding: .utf8)
  }

  static func write(_ key: String, _ value: String) throws {
    let data = Data(value.utf8)
    let attributes: [String: Any] = [
      kSecValueData as String: data,
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]
    var status = SecItemUpdate(query(key) as CFDictionary, attributes as CFDictionary)
    if status == errSecItemNotFound {
      status = SecItemAdd(query(key).merging(attributes) { $1 } as CFDictionary, nil)
    }
    guard status == errSecSuccess else { throw failure("write", status) }
  }

  static func delete(_ key: String) throws {
    let status = SecItemDelete(query(key) as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw failure("delete", status) }
  }

  private static func failure(_ action: String, _ status: OSStatus) -> Error {
    let message = SecCopyErrorMessageString(status, nil) as String? ?? "OSStatus \(status)"
    return NSError(domain: "TingKeychain", code: Int(status), userInfo: [NSLocalizedDescriptionKey: "Keychain \(action) failed: \(message)"])
  }
}
