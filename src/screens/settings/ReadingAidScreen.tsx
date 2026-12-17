// Spelling (settings-07; was Reading aid): Sound it out (default), Pinyin, Both. It chooses the spelling wherever an
// aid appears (peek, gloss, suggestion, sheet, rows, cards), not when aids appear: the app decides that.
// Each option shows how 谢谢 reads at its trailing edge. A stored "none" (an older choice) reads as Sound
// it out.

import { useMemo } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { ListRow, RespelledSyllables, useUiTextScale } from '../../ui'
import { readingAid } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { useDeps } from '../history/deps'
import { withDevState, type ScreenProps } from '../history/devState'
import { Group, Page, useSetting } from './common'
import { READING_AIDS } from './model'

const EXAMPLE = '谢谢'
/** The largest standard text size (iOS Extra Extra Extra Large); above it "Both" stacks its two spellings. */
const STACK_ABOVE = 1.35

function Pinyin({ text }: { readonly text: string }) {
  const c = useColors()
  return (
    <Text fontSize={readingAid.row.size} lineHeight={readingAid.row.lineHeight} color={c.inkQuiet} numberOfLines={1} iosRenderer="core-text">
      {text}
    </Text>
  )
}

function ReadingAidScreen(_: ScreenProps) {
  const c = useColors()
  const { core, settings } = useDeps()
  const stored = useSetting(settings, 'readingAid')
  const mode = stored === 'none' ? 'soundItOut' : stored
  const stacked = useUiTextScale() > STACK_ABOVE

  const example = useMemo(() => {
    const words = core.view(EXAMPLE)
    return {
      syllables: words.flatMap((w) => w.readings.map((r) => ({ text: r.respelling, tone: r.tone }))),
      pinyin: words.map((w) => w.pinyin).join(''),
    }
  }, [core])

  const respelled = <RespelledSyllables syllables={example.syllables} ink={c.inkQuiet} type={readingAid.row} />
  const trailing = {
    soundItOut: respelled,
    pinyin: <Pinyin text={example.pinyin} />,
    both: (
      // Past the standard text sizes the pinyin goes under the respelling, so the row's label keeps its words whole.
      stacked ? (
        <View layout={{ alignItems: 'flex-end' }}>
          {respelled}
          <Pinyin text={example.pinyin} />
        </View>
      ) : (
      <View layout={{ flexDirection: 'row', alignItems: 'flex-end' }}>
        {respelled}
        <Pinyin text={` / ${example.pinyin}`} />
      </View>
      )
    ),
  } as const

  return (
    <Page title="Spelling">
      <Group first>
        {READING_AIDS.map((option) => (
          <ListRow
            key={option.value}
            title={option.label}
            selected={option.value === mode}
            trailing={trailing[option.value]}
            onPress={() => settings.set({ readingAid: option.value })}
          />
        ))}
      </Group>
    </Page>
  )
}

export default withDevState(ReadingAidScreen)
