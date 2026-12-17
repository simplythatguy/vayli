// Settings main list (settings-01). Groups 24 apart with no group titles; every row shows its current
// value and opens its page, except the ear choice, which is chosen in place. Every setting takes effect
// at once and persists; there is no Save.
// Audio (where each language plays, which microphone listens) is always there: a language can be silenced with no
// AirPods at all. Your ear shows once two AirPods have been in use, or while the owner has picked places by hand (14.8).

import { useSyncExternalStore } from 'react'
import { ListRow, Segmented } from '../../ui'
import { useDeps } from '../history/deps'
import { devStateOf, withDevState, type ScreenProps } from '../history/devState'
import { useStack } from '../history/nav'
import { Group, Page, useDeferred, useLatency, useSetting, useStorage } from './common'
import { earSettingsShown } from './budsSeen'
import { bytes, hskLabel, keyHint, listSpeakers, readingAidLabel } from './model'
import { audioValue } from '../../app/audioRoute'

const EARS = [
  { value: 'left' as const, label: 'Left' },
  { value: 'right' as const, label: 'Right' },
]

function SettingsScreen({ route }: ScreenProps) {
  const { core, settings, engine, history, clipFiles, buds, now } = useDeps()
  const devState = devStateOf(route)
  const navigation = useStack()
  const go = (name: string) => () => navigation.push(name, { devState })

  const apiKey = useSetting(settings, 'apiKey')
  const ownerEar = useSetting(settings, 'ownerEar')
  const outputMode = useSetting(settings, 'outputMode')
  const englishPlace = useSetting(settings, 'englishPlace')
  const chinesePlace = useSetting(settings, 'chinesePlace')
  const inputSource = useSetting(settings, 'inputSource')
  const audio = { english: englishPlace, chinese: chinesePlace, input: inputSource }
  const hsk = useSetting(settings, 'hskSeedLevel')
  const aid = useSetting(settings, 'readingAid')
  const names = useSetting(settings, 'speakerNames')
  const version = useSyncExternalStore(history.subscribe, () => history.version)
  const latency = useLatency(engine)

  const speakers = useDeferred(() => listSpeakers(core.log, names, now(), history.forgotten()).length, [version, names])
  const storage = useStorage(history, clipFiles, version)
  // Nothing kept shows no value, never "0 B".
  const kept = storage === undefined ? 0 : storage.stats.transcriptBytes + (storage.clipBytes ?? 0)
  const storageValue = kept === 0 ? undefined : bytes(kept)

  return (
    <Page title="Settings">
      <Group first>
        <ListRow title="Gemini key" value={keyHint(apiKey)} chevron onPress={go('SettingsKey')} />
        <ListRow title="Speakers" value={speakers === undefined || speakers === 0 ? undefined : String(speakers)} chevron onPress={go('SettingsSpeakers')} />
      </Group>
      <Group>
        <ListRow title="Audio" value={audioValue(audio)} chevron onPress={go('SettingsOutput')} />
        {earSettingsShown(buds.twoSeen(), outputMode) ? (
          <ListRow
            title="Your ear"
            trailing={<Segmented options={EARS} value={ownerEar} onChange={(ear) => settings.set({ ownerEar: ear })} />}
          />
        ) : null}
      </Group>
      <Group>
        <ListRow title="Words you know" value={hskLabel(hsk)} chevron onPress={go('SettingsWords')} />
        <ListRow title="Spelling" value={readingAidLabel(aid)} chevron onPress={go('SettingsReadingAid')} />
      </Group>
      <Group>
        <ListRow title="Data and privacy" value={storageValue} chevron onPress={go('SettingsData')} />
        <ListRow title="Latency" value={latency.measured ? `${latency.lag} behind` : undefined} chevron onPress={go('SettingsLatency')} />
        <ListRow title="About" chevron onPress={go('SettingsAbout')} />
      </Group>
    </Page>
  )
}

export default withDevState(SettingsScreen)
