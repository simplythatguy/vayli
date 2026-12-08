import NitroUIRuntime
import UIKit

final class SceneDelegate: NitroUISceneDelegate {
  private var windowObserver: NSObjectProtocol?
  private weak var appWindow: UIWindow?
  /// Never shown. NitroUI's `Appearance.getColorScheme()` reads the scene's first window, and this one,
  /// created before NitroUI's, carries the scene's appearance (see `scene(_:willConnectTo:options:)`).
  private var appearanceWindow: UIWindow?

  /// The first frame must match the launch screen in both appearances.
  /// - NitroUI's app window (`SplashScreenWindow`) reads its appearance as light until it is visible, but
  ///   JavaScript reads the appearance for its first render before that (and rendering later makes new
  ///   native views flash white in dark appearance). The scene's own traits are right from the start, so a
  ///   hidden window that mirrors the scene's appearance is the scene's first window: the one NitroUI reads.
  /// - The app window also takes its appearance from the scene, and its background is the launch screen's
  ///   `Page` colour resolved for the scene (it had none: whatever was not drawn yet was black).
  /// Both follow every appearance change. Overlay windows are left alone.
  override func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
    if let windowScene = scene as? UIWindowScene {
      let mirror = UIWindow(windowScene: windowScene)
      mirror.isHidden = true
      mirror.isUserInteractionEnabled = false
      mirror.overrideUserInterfaceStyle = windowScene.traitCollection.userInterfaceStyle
      appearanceWindow = mirror
    }
    windowObserver = NotificationCenter.default.addObserver(forName: UIWindow.didBecomeVisibleNotification, object: nil, queue: nil) { [weak self] note in
      guard let window = note.object as? UIWindow, String(describing: type(of: window)) == "SplashScreenWindow", let scene = window.windowScene else { return }
      self?.appWindow = window
      self?.follow(scene)
    }
    if #available(iOS 17.0, *), let windowScene = scene as? UIWindowScene {
      windowScene.registerForTraitChanges([UITraitUserInterfaceStyle.self]) { [weak self] (changed: UIWindowScene, _: UITraitCollection) in
        self?.follow(changed)
      }
    }
    super.scene(scene, willConnectTo: session, options: connectionOptions)
  }

  /// iOS 16: the scene reports trait changes here.
  func windowScene(
    _ windowScene: UIWindowScene,
    didUpdate previousCoordinateSpace: UICoordinateSpace,
    interfaceOrientation previousInterfaceOrientation: UIInterfaceOrientation,
    traitCollection previousTraitCollection: UITraitCollection
  ) {
    if #available(iOS 17.0, *) { return }
    follow(windowScene)
  }

  private func follow(_ scene: UIWindowScene) {
    let style = scene.traitCollection.userInterfaceStyle
    appearanceWindow?.overrideUserInterfaceStyle = style
    guard let window = appWindow else { return }
    window.overrideUserInterfaceStyle = style
    window.backgroundColor = UIColor(named: "Page")?.resolvedColor(with: scene.traitCollection)
  }
}
