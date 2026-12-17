// The system's own screen for adding a speech voice (Modules/Platform `VoiceData`). Android only: iOS has no public
// route to its voice downloads, so there is nothing to offer there (docs/platform.md, "No voice").

import { Platform } from 'nitro-ui-core'
import { VoiceData } from 'app-platform'

export interface VoiceInstaller {
  /** Whether the screen can be opened now (the TTS engine offers one). */
  available(): boolean
  /** Opens it. False when it could not be opened. */
  install(): boolean
}

export function createVoiceInstaller(native: Pick<typeof VoiceData, 'canInstall' | 'install'> = VoiceData): VoiceInstaller | undefined {
  if (Platform.OS !== 'android') return undefined
  return {
    available: () => {
      try {
        return native.canInstall()
      } catch {
        return false
      }
    },
    install: () => {
      try {
        return native.install()
      } catch {
        return false
      }
    },
  }
}
