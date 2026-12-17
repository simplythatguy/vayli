import NitroModules

/// iOS has no public way to open its voice downloads (Settings › Accessibility › Read & Speak › Voices): the app's
/// own Settings page (`openSettingsURLString`) does not list voices, and the deeper `App-prefs:` routes are private.
/// So nothing is offered here (docs/platform.md, "No voice").
final class HybridVoiceData: HybridVoiceDataSpec {
  static func canInstall() throws -> Bool { false }
  static func install() throws -> Bool { false }
}
