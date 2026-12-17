// Hands the kit, Settings and History their native capabilities. Call once at startup, after
// services exist (src/App.tsx module scope). Not part of the barrel: it imports app modules with side
// effects (history/deps reads services), which unit tests must not load.

import { Platform } from 'nitro-ui-core'
import { setDeviceIsIPhone } from '../app/device'
import { setClipFiles } from '../screens/history/deps'
import { setToneRecorder } from '../screens/learn/tone'
import { setVoiceInstaller } from '../screens/live/SoundPair'
import { setClipboardReader } from '../screens/settings/clipboard'
import { setHapticDriver } from '../ui/haptics'
import { createClipboardReader } from './clipboard'
import { createPlatformClipFiles } from './clipFiles'
import { createHapticDriver } from './haptics'
import { createPlatformToneRecorder, type PlatformToneRecorder, type PlatformToneRecorderOptions } from './toneRecorder'
import { createVoiceInstaller } from './voiceData'

export function installPlatform(): void {
  setDeviceIsIPhone(Platform.OS === 'ios')
  setHapticDriver(createHapticDriver())
  setClipboardReader(createClipboardReader())
  setClipFiles(createPlatformClipFiles())
  setVoiceInstaller(createVoiceInstaller())
}

/**
 * Registers the native tone recorder for the speaking card (iOS; Android has none yet, so its card
 * stays listen-and-self-grade). Pass `pauseLive` so an attempt can pause live listening, which holds
 * the microphone, for its length. Returns the recorder (for `onAutoStop`), or undefined.
 */
export function installToneRecorder(options: Pick<PlatformToneRecorderOptions, 'pauseLive'> = {}): PlatformToneRecorder | undefined {
  if (Platform.OS !== 'ios') return undefined
  const recorder = createPlatformToneRecorder(options)
  setToneRecorder(recorder)
  return recorder
}
