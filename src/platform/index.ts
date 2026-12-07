// Phone capabilities from the Platform native module, as typed adapters for the app's existing
// interfaces. Wiring: docs/platform.md.
export { createPlatformAppEvents, LEAVING_EVENTS, useTextScale, type NativeAppEvents, type PlatformAppEvents } from './appEvents'
export { createPlatformSpeech, type PlatformSpeechOptions } from './appSpeech'
export { createPlatformAudioCache, toArrayBuffer, type NativeFiles, type PlatformAudioCache } from './audioCache'
export { createClipboardReader, type NativePasteboard } from './clipboard'
export { createPlatformClipFiles, type PlatformClipFiles } from './clipFiles'
export { createHapticDriver, type NativeHaptics } from './haptics'
export { createPlatformSecureStore, isSecureStorageAvailable, migrateLegacySecrets, type LegacySecretStore, type Migration, type NativeSecrets, type PlatformSecureStoreOptions } from './secureStore'
export { createPlatformSpeechPlayer, type NativeSoundPlayer, type PlatformSpeechPlayer, type PlatformSpeechPlayerOptions } from './speechPlayer'
export { createPlatformToneRecorder, toAttemptResult, type NativeTonePractice, type PlatformAttemptResult, type PlatformRecordingAttempt, type PlatformSyllableResult, type PlatformToneRecorder, type PlatformToneRecorderOptions } from './toneRecorder'
