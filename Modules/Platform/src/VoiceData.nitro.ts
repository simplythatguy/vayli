import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/VoiceData'

/**
 * The system's own way to add a speech voice, where there is a public one. Android: the TTS engine's "install voice
 * data" screen (`TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA`). iOS has no public route to its voice downloads
 * (Settings › Accessibility › Read & Speak › Voices), so there `canInstall` is false and `install` does nothing.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridVoiceData' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridVoiceData' } })
export declare class VoiceData extends HybridObject {
  /** Whether this phone has a screen to install voices that `install` can open. */
  static canInstall(): boolean
  /** Opens that screen. Returns false when it could not be opened (or there is none). */
  static install(): boolean
}
