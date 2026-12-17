// The Audio sheet on Live (design B): opened from the ear row and from the ⋯ menu's route row. The title row carries
// "Audio" and Automatic; the rows are the same panel as Settings › Audio (`AudioPanel`).
import { useSyncExternalStore } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { Sheet } from '../../ui'
import { a11yProps } from '../../ui/a11y'
import { audioSheet, en } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import type { LiveSession } from '../../app/liveSession'
import type { SettingsStore } from '../../app/settings'
import { AudioPanel, AutomaticControl, useAudio } from './AudioPanel'

export function AudioSheet({ visible, onClose, session, settings }: { readonly visible: boolean; readonly onClose: () => void; readonly session: LiveSession; readonly settings: SettingsStore }) {
  const c = useColors()
  const route = useSyncExternalStore(session.snapshot.subscribe, () => session.snapshot.get().route)
  const playing = useSyncExternalStore(session.ears.subscribe, session.ears.get)
  const audio = useAudio({ settings, route, correctBuds: session.correctBuds })
  return (
    <Sheet visible={visible} onClose={onClose} label="Audio">
      <View layout={{ minHeight: audioSheet.titleRow, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink} iosRenderer="label" {...a11yProps({ label: 'Audio', role: 'header' })}>
          Audio
        </Text>
        <View layout={{ marginLeft: 'auto' }}>
          <AutomaticControl automatic={audio.model.automatic} onPress={audio.onAutomatic} />
        </View>
      </View>
      <AudioPanel model={audio.model} ownerEar={audio.ownerEar} playing={playing} onSpot={audio.onSpot} onInput={audio.onInput} />
    </Sheet>
  )
}
