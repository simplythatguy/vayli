import NitroModules
import UIKit

/// `hasStrings` never shows the paste notice; `string` does, so it is read once and only when
/// there is text. NitroUI calls this on the main thread, where UIPasteboard must be used.
final class HybridPasteboard: HybridPasteboardSpec {
  static func readText() throws -> any Promise<String?> {
    let read = { () -> String? in
      let board = UIPasteboard.general
      guard board.hasStrings else { return nil }
      return board.string
    }
    if Thread.isMainThread { return Promise_swift__Optional_swift__String_.resolved(with: read()) }
    let promise = Promise_swift__Optional_swift__String_.pending()
    DispatchQueue.main.async { promise.resolve(result: read()) }
    return promise
  }
}
