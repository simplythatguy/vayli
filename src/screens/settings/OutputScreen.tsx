// Output: where the two translations play. Three options, each with its real availability on the
// current audio route as the engine reports it. A mode the phone can't do now stays choosable (the
// AirPods may connect later), and its row says why instead of what it does. The third mode is only
// known once tried; when the engine falls back, its reason shows on that row.

import { ListRow } from '../../ui'
import { useDeps } from '../history/deps'
import { withDevState, type ScreenProps } from '../history/devState'
import { Group, Page, useAudioRoute, useSetting } from './common'
import { outputModeAvailability } from './model'

function OutputScreen(_: ScreenProps) {
  const { settings, engine } = useDeps()
  const mode = useSetting(settings, 'outputMode')
  const ear = useSetting(settings, 'ownerEar')
  const route = useAudioRoute(engine)
  const options = outputModeAvailability(route, mode, ear)
  return (
    <Page title="Output">
      <Group>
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
    </Page>
  )
}

export default withDevState(OutputScreen)
