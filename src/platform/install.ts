// Hands the kit, Settings and History their native capabilities. Call once at startup, after
// services exist (src/App.tsx module scope). Not part of the barrel: it imports app modules with side
// effects (history/deps reads services), which unit tests must not load.

import { setClipFiles } from '../screens/history/deps'
import { setClipboardReader } from '../screens/settings/clipboard'
import { setHapticDriver } from '../ui/haptics'
import { createClipboardReader } from './clipboard'
import { createPlatformClipFiles } from './clipFiles'
import { createHapticDriver } from './haptics'

export function installPlatform(): void {
  setHapticDriver(createHapticDriver())
  setClipboardReader(createClipboardReader())
  setClipFiles(createPlatformClipFiles())
}
