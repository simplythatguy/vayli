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
