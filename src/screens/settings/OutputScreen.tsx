// Output: where the two translations play. Automatic (the default) first, then the manual modes, each with
// its real availability on the current audio route as the engine reports it, in one line. A mode the phone
// can't do now stays choosable (the AirPods may connect later). Under the list, the engine's own sentence
// in full: why Automatic picked what it did (and when the AirPod count is a guess), or why AirPods and
// phone speaker was refused or plays one output at a time.

import { ListRow } from '../../ui'
import { useDeps } from '../history/deps'
import { withDevState, type ScreenProps } from '../history/devState'
import { Group, Note, Page, useAudioRoute, useSetting } from './common'
import { outputModeAvailability, outputReason } from './model'

function OutputScreen(_: ScreenProps) {
  const { settings, engine } = useDeps()
  const mode = useSetting(settings, 'outputMode')
  const ear = useSetting(settings, 'ownerEar')
  const route = useAudioRoute(engine)
  const options = outputModeAvailability(route, mode, ear)
  const reason = outputReason(route, mode)
  return (
    <Page title="Output">
      <Group first>
        {options.map((option) => (
          <ListRow
            key={option.mode}
            title={option.label}
            subtitle={option.detail}
            selected={option.mode === mode}
            onPress={() => settings.set({ outputMode: option.mode })}
            a11y={{
              label: option.label,
              value: option.detail,
              role: 'button',
              state: { selected: option.mode === mode, disabled: !option.available },
            }}
          />
        ))}
      </Group>
      {reason !== undefined ? <Note text={reason} /> : null}
    </Page>
  )
}

export default withDevState(OutputScreen)
