// Reading aid (settings-07): Sound it out (default), Pinyin, Both, None. Each option shows how 谢谢
// reads in that mode at its trailing edge (the respelling with its pitch lines, pinyin, both). Above
// the options, a live sample line drawn by the same transcript component as Live re-lays out as the
// choice changes, so the owner sees exactly what the transcript will look like.

import { useMemo } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { ListRow, RespelledSyllables, TranscriptLine } from '../../ui'
import type { LineWord } from '../../ui/transcript/types'
import { color, readingAid, space } from '../../theme/tokens'
import { useDeps } from '../history/deps'
import { withDevState, type ScreenProps } from '../history/devState'
import { toLineWords } from '../history/transcript'
import { Group, Page, useSetting } from './common'
import { READING_AIDS } from './model'

const EXAMPLE = '谢谢'
const SAMPLE_LINE = '谢谢你做的饺子'

function Pinyin({ text }: { readonly text: string }) {
  return (
    <Text fontSize={readingAid.row.size} lineHeight={readingAid.row.lineHeight} color={color.inkQuiet} numberOfLines={1} iosRenderer="core-text">
      {text}
    </Text>
  )
}

function ReadingAidScreen(_: ScreenProps) {
  const { core, settings } = useDeps()
  const mode = useSetting(settings, 'readingAid')

  const example = useMemo(() => {
    const words = core.view(EXAMPLE)
    return {
      syllables: words.flatMap((w) => w.readings.map((r) => ({ text: r.respelling, tone: r.tone }))),
      pinyin: words.map((w) => w.pinyin).join(''),
    }
  }, [core])

  // The sample shows every learnable word as New, the state that carries the reading aid.
  const sample = useMemo<LineWord[]>(
    () => toLineWords('sample', core.view(SAMPLE_LINE)).map((w) => (w.state === null ? w : { ...w, state: 'new' })),
    [core],
  )

  const respelled = <RespelledSyllables syllables={example.syllables} ink={color.inkQuiet} type={readingAid.row} />
  const trailing = {
    soundItOut: respelled,
    pinyin: <Pinyin text={example.pinyin} />,
    both: (
      <View layout={{ flexDirection: 'row', alignItems: 'flex-end' }}>
        {respelled}
        <Pinyin text={` / ${example.pinyin}`} />
      </View>
    ),
    none: undefined,
  } as const

  return (
    <Page title="Reading aid">
      <View layout={{ paddingHorizontal: space.margin, paddingTop: space.s24 }} isUserInteractionEnabled={false}>
        <TranscriptLine words={sample} mode={mode} />
      </View>
      <Group>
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
