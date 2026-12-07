import NitroModules
import UIKit

/// UIApplication lifecycle notifications and Dynamic Type changes, delivered on the main thread
/// (NitroUI's JS thread). Lifecycle listeners run synchronously inside the notification handler,
/// so a flush they do completes before UIKit lets the app be suspended.
final class HybridAppEvents: HybridAppEventsSpec {
  private let lifecycle = ListenerSet<LifecycleEvent>()
  private let textScale = ListenerSet<Double>()
  private var observers: [NSObjectProtocol] = []

  override init() throws {
    try super.init()
    let center = NotificationCenter.default
    let events: [(Notification.Name, LifecycleEvent)] = [
      (UIApplication.willResignActiveNotification, .willresignactive),
      (UIApplication.didEnterBackgroundNotification, .didenterbackground),
      (UIApplication.willTerminateNotification, .willterminate),
      (UIApplication.willEnterForegroundNotification, .willenterforeground),
      (UIApplication.didBecomeActiveNotification, .didbecomeactive),
    ]
    for (name, event) in events {
      observers.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        self?.deliver(event)
      })
    }
    observers.append(center.addObserver(forName: UIContentSizeCategory.didChangeNotification, object: nil, queue: .main) { [weak self] _ in
      self?.textScale.emit(TextScale.current())
    })
  }

  deinit {
    for observer in observers { NotificationCenter.default.removeObserver(observer) }
  }

  var isActive: Bool {
    onMain { UIApplication.shared.applicationState == .active }
  }

  func addOnLifecycleListener(listener: any Callback<(LifecycleEvent), Void>) throws -> PlatformSubscription {
    lifecycle.add(listener)
  }

  func getTextScale() throws -> Double {
    onMain { TextScale.current() }
  }

  func addOnTextScaleListener(listener: any Callback<(Double), Void>) throws -> PlatformSubscription {
    textScale.add(listener)
  }

  /// Going to the background: hold a background task while the listeners run, in case one of
  /// them is slow, so the app is not suspended halfway through a write.
  private func deliver(_ event: LifecycleEvent) {
    guard event == .willresignactive || event == .didenterbackground || event == .willterminate else {
      lifecycle.emitSync(event)
      return
    }
    let task = UIApplication.shared.beginBackgroundTask(withName: "ting.flush", expirationHandler: nil)
    lifecycle.emitSync(event)
    if task != .invalid { UIApplication.shared.endBackgroundTask(task) }
  }

  private func onMain<T>(_ read: () -> T) -> T {
    Thread.isMainThread ? read() : DispatchQueue.main.sync(execute: read)
  }
}
