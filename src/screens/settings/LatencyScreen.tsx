// Latency (settings-06): how far the translation runs behind the speaker, from the engine's rolling
// summary of recent lines, updated while Ting listens. Plain numbers with units: the median lag as the
// one big figure, the slowest 5 %, where the time goes, and how often the translated audio has a gap.
// Then what decides the delivery: the mode playing and why (a guess or not), the phone speaker's tier and
// how often the output switched (`routeRows`). Last, only while it cannot answer, why the reaction check is off
// (`meaningWords`: no key, quota used up, offline): short lines are then shown and voiced as turns unless their own
// form makes them reactions.

import { View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { ListRow } from '../../ui'
import { en, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { useDeps } from '../history/deps'
import { withDevState, type ScreenProps } from '../history/devState'
import { CentredStatement } from '../history/rows'
import { Group, Page, useAudioRoute, useLatency, useMeaningState } from './common'
import { meaningWords, routeRows } from './model'

/** Measured values sit in a fixed end-aligned width, so a new number never moves its row; the gap rate is wider. */
const VALUE = 96
const GAPS = 112

function LatencyScreen(_: ScreenProps) {
  const c = useColors()
  const { engine, core } = useDeps()
  const view = useLatency(engine)
  const route = useAudioRoute(engine)
  const rows = routeRows(route, view.playback)
  const meaning = meaningWords(useMeaningState(core.acks))

  if (!view.measured) {
    return (
      <Page title="Latency" centred>
        <CentredStatement text="Nothing measured yet" />
      </Page>
    )
  }

  return (
    <Page title="Latency">
      <View layout={{ paddingHorizontal: space.margin, paddingTop: space.s24 }}>
        <Text fontSize={en.display.size} lineHeight={en.display.lineHeight} color={c.ink} numberOfLines={1} iosRenderer="core-text">
          {view.lag}
        </Text>
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary}>
          {`behind the speaker, last ${view.samples} ${view.samples === 1 ? 'line' : 'lines'}`}
        </Text>
      </View>
      <Group>
        <ListRow title="Slowest 5%" value={view.lagWorst} valueWidth={VALUE} />
      </Group>
      <Group>
        {view.stages.map((stage) => (
          <ListRow key={stage.label} title={stage.label} value={stage.typical} valueWidth={VALUE} />
        ))}
      </Group>
      <Group>
        <ListRow title="Gaps in the audio" value={view.gapsPerMinute} valueWidth={GAPS} />
      </Group>
      {rows.length > 0 ? (
        <Group>
          {rows.map((row) => (
            <ListRow key={row.title} title={row.title} value={row.value} {...(row.subtitle === undefined ? {} : { subtitle: row.subtitle })} />
          ))}
        </Group>
      ) : null}
      {meaning === undefined ? null : (
        <Group>
          <ListRow title="Reaction check" value={meaning} />
        </Group>
      )}
    </Page>
  )
}

export default withDevState(LatencyScreen)
