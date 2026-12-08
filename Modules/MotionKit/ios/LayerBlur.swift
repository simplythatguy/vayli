internal import UIKit

/// Gaussian blur on a layer's own content, animated by the render server.
///
/// iOS has no public API that blurs an arbitrary layer's content. Core Animation's `CAFilter` does, and
/// it is what UIKit's visual-effect views and SwiftUI's `.blur` use underneath. It is reached by name, so
/// when it is missing (a future iOS) every caller falls back to opacity and movement only. App Store
/// review can flag private class names; Ting is a personal build. See docs/MOTION.md, "Technique".
enum LayerBlur {
  static let keyPath = "filters.gaussianBlur.inputRadius"

  private static let filterClass: NSObject.Type? = NSClassFromString("CAFilter") as? NSObject.Type
  private static let backdropClass: AnyClass? = NSClassFromString("CABackdropLayer")

  static var supported: Bool { make() != nil }
  static var backdropSupported: Bool { supported && backdropClass != nil }

  static var backdropLayerClass: AnyClass { backdropClass ?? CALayer.self }

  static func make() -> NSObject? {
    guard let type = filterClass else { return nil }
    let selector = NSSelectorFromString("filterWithType:")
    guard type.responds(to: selector),
          let filter = type.perform(selector, with: "gaussianBlur")?.takeUnretainedValue() as? NSObject
    else { return nil }
    filter.setValue("gaussianBlur", forKey: "name")
    return filter
  }

  /// Installs a radius-0 blur filter if the layer has none. Returns false when blur is unavailable.
  /// `normalizeEdges`: a backdrop's blur samples only inside its bounds; without it the edge rows blend with
  /// transparent pixels and the soft edges' stacked strips showed a faint grey seam at each boundary (round 1 review,
  /// light, next to text). UIKit's own backdrop blurs set it the same way.
  @discardableResult
  static func install(on layer: CALayer, normalizeEdges: Bool = false) -> Bool {
    if hasBlur(layer) { return true }
    guard let filter = make() else { return false }
    filter.setValue(0, forKey: "inputRadius")
    if normalizeEdges { filter.setValue(true, forKey: "inputNormalizeEdges") }
    layer.filters = [filter]
    return true
  }

  /// A blur whose radius varies across the layer by a mask image's alpha (1 = `radius`, 0 = sharp): Core Animation's
  /// `variableBlur`, the filter UIKit's progressive blurs use. One continuous ramp, so there is no strip boundary to
  /// show as a line. Nil where the filter is missing.
  static func makeVariable(radius: Double, mask: CGImage) -> NSObject? {
    guard let type = filterClass, variableSupported else { return nil }
    let selector = NSSelectorFromString("filterWithType:")
    guard let filter = type.perform(selector, with: "variableBlur")?.takeUnretainedValue() as? NSObject else { return nil }
    filter.setValue("variableBlur", forKey: "name")
    filter.setValue(radius, forKey: "inputRadius")
    filter.setValue(mask, forKey: "inputMaskImage")
    filter.setValue(true, forKey: "inputNormalizeEdges")
    return filter
  }

  /// `CAFilter` lists the types it knows; an unknown type would still construct, and draw nothing.
  static var variableSupported: Bool {
    guard let type = filterClass else { return false }
    let selector = NSSelectorFromString("filterTypes")
    guard type.responds(to: selector), let types = type.perform(selector)?.takeUnretainedValue() as? [String] else {
      return false
    }
    return types.contains("variableBlur")
  }

  /// A 1-pixel-wide mask, `rows` tall, whose alpha is (1 − t)² with t = 0 at the blurred edge and 1 at the far side:
  /// the radius falls to zero with zero slope, so where the blur ends is not visible either. Row 0 is the layer's top.
  static func edgeRamp(fromTop: Bool, rows: Int = 256) -> CGImage? {
    var bytes = [UInt8](repeating: 0, count: rows * 4)
    for row in 0..<rows {
      let t = Double(fromTop ? row : rows - 1 - row) / Double(rows - 1)
      let alpha = (1 - t) * (1 - t)
      bytes[row * 4 + 3] = UInt8((alpha * 255).rounded())
    }
    guard let provider = CGDataProvider(data: Data(bytes) as CFData) else { return nil }
    return CGImage(
      width: 1, height: rows, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: 4,
      space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
      provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
  }

  static func remove(from layer: CALayer) {
    guard hasBlur(layer) else { return }
    layer.removeAnimation(forKey: "motion.blur")
    layer.filters = nil
  }

  static func hasBlur(_ layer: CALayer) -> Bool {
    guard let filters = layer.filters, !filters.isEmpty else { return false }
    return true
  }

  static func radius(of layer: CALayer) -> Double {
    guard hasBlur(layer) else { return 0 }
    return (layer.value(forKeyPath: keyPath) as? NSNumber)?.doubleValue ?? 0
  }
}

extension MotionTiming {
  var timingFunction: CAMediaTimingFunction {
    guard curve.count == 4 else { return CAMediaTimingFunction(name: .easeOut) }
    return CAMediaTimingFunction(
      controlPoints: Float(curve[0]), Float(curve[1]), Float(curve[2]), Float(curve[3]))
  }
}
