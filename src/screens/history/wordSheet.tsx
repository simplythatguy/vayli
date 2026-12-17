// The word sheet a tapped transcript word opens. The real sheet is the Live builder's
// `src/screens/live/WordSheet.tsx`, which did not exist when History was built. History calls it
// through this small interface: the app registers the real component once at startup with
// `registerWordSheet(WordSheet)` (or this file switches to a static import when its props settle).
// Until then a minimal stand-in shows the word, its reading and meaning, and Save, so a tap does
// something real on the simulator.

import { useState, type ComponentType } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { Pill, RespelledSyllables, Sheet } from '../../ui'
import type { LineWord, TranscriptLineData } from '../../ui/transcript/types'
import { en, readingAid, space, zh } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { useDeps } from './deps'

export interface WordSheetProps {
  readonly visible: boolean
  readonly word: LineWord | null
  readonly line: TranscriptLineData | null
  readonly onClose: () => void
}

let registered: ComponentType<WordSheetProps> | null = null

export function registerWordSheet(component: ComponentType<WordSheetProps>): void {
  registered = component
}

export function WordSheetHost(props: WordSheetProps) {
  const Component = registered ?? StandInWordSheet
  return <Component {...props} />
}

function StandInWordSheet({ visible, word, onClose }: WordSheetProps) {
  const c = useColors()
  const { core } = useDeps()
  const [, bump] = useState(0)
  const text = word?.text ?? ''
  const details = text.length > 0 ? core.describeWord(text) : undefined
  const saved = details?.state === 'practising'
  return (
    <Sheet visible={visible} onClose={onClose} label={text}>
      {word !== null && details !== undefined ? (
        <View layout={{ gap: space.s8 }}>
          <Text fontSize={zh.word.size} lineHeight={zh.word.lineHeight} color={c.ink} numberOfLines={1} iosRenderer="core-text">
            {word.text}
          </Text>
          {word.aid !== undefined ? (
            <RespelledSyllables
              syllables={word.aid.map((s) => ({ text: s.respelling, tone: s.tone }))}
              ink={c.inkSecondary}
              size="large"
              type={readingAid.inline}
            />
          ) : null}
          <Text fontSize={en.meaning.size} lineHeight={en.meaning.lineHeight} color={c.ink} layout={{ marginTop: space.s8 }}>
            {details.gloss}
          </Text>
          <View layout={{ marginTop: space.s32, flexDirection: 'row' }}>
            <Pill
              label={saved ? 'Saved' : 'Save'}
              toggled={saved}
              onPress={() => {
                if (saved) core.stopPractising(text)
                else core.practise(text)
                bump((n) => n + 1)
              }}
            />
          </View>
        </View>
      ) : null}
    </Sheet>
  )
}
