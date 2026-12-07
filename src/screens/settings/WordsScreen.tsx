// Words you know (settings-04): None (the default), then HSK 1–6 with how many words each covers.
// Choosing a level marks those words Known through the learning core, at once; choosing a lower level
// un-marks the seeded words of the levels dropped (hsk.ts says how seeded words are told apart).

import { useMemo } from 'react'
import { ListRow } from '../../ui'
import { useDeps } from '../history/deps'
import { withDevState, type ScreenProps } from '../history/devState'
import { Group, Page, useSetting } from './common'
import { applyHskLevel, hskCounts } from './hsk'
import { HSK_LEVELS, count, hskLabel } from './model'

function WordsScreen(_: ScreenProps) {
  const { core, settings } = useDeps()
  const level = useSetting(settings, 'hskSeedLevel')
  const counts = useMemo(() => hskCounts(core), [core])

  const choose = (next: number) => {
    const from = settings.get().hskSeedLevel
    if (next === from) return
    settings.set({ hskSeedLevel: next })
    // Thousands of word records change; let the check move first.
    setTimeout(() => applyHskLevel(core, from, next), 0)
  }

  return (
    <Page title="Words you know">
      <Group first>
        <ListRow title={hskLabel(0)} selected={level === 0} onPress={() => choose(0)} />
        {HSK_LEVELS.map((n, i) => (
          <ListRow key={n} title={hskLabel(n)} value={count(counts[i]!)} selected={level === n} onPress={() => choose(n)} />
        ))}
      </Group>
    </Page>
  )
}

export default withDevState(WordsScreen)
