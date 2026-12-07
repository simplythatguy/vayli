internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridMotionView: HybridMotionViewSpec {
  typealias AllowedChildrenType = any View

  let view = MotionLayerView(frame: .zero)
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  var entrance: MotionEntrance? {
    get { view.entrance }
    set { view.entrance = newValue }
  }

  func setLook(look: MotionLook) throws {
    view.setLook(Look(look))
  }

  func animateLook(to: MotionLook, timing: MotionTiming, from: MotionLook?) throws {
    view.animate(to: Look(to), from: from.map(Look.init), timing: timing)
  }

  func crossfade(duration: Double, delay: Double) throws {
    view.crossfade(duration: duration, delay: delay)
  }

  func setWave(wave: MotionWave?) throws {
    view.setWave(wave)
  }

  private var touchObserver: TouchObserver?

  func setTouchObserver(listener: (any Callback<(Bool), Void>)?) throws {
    if let observer = touchObserver {
      view.removeGestureRecognizer(observer)
      touchObserver = nil
    }
    guard let listener else { return }
    let observer = TouchObserver { down in listener.callAndForget(down) }
    view.addGestureRecognizer(observer)
    touchObserver = observer
  }
}
