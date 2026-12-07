// English under (or above) a Chinese line: `en.translation` in `inkTranslation`, with the still-revising
// tail in `inkQuiet` (14.2). NitroUI `Text` takes one colour, so the line is a wrapping row of one `Text`
// per word (each carrying its following space). Words are keyed by position and memoised, so when the
// tail is revised only the changed words re-render; finished words never do.
//
// Motion (docs/MOTION.md, "Live caption"): in a live turn each word resolves into focus as it arrives
// (legible in about 40 ms), a revised word refocuses in place, and the quiet tail settles to its final ink
// with a cross-fade. Words never move.

import { memo, useMemo, useRef } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { color, en, type TypeStyle } from '../../theme/tokens'
import { crossfade, stepIn } from '../motion/animate'
import { useChange } from '../motion/hooks'
import { MotionViewHost, type MotionView } from '../motion/native'
import { entranceOf } from '../motion/timing'
import { isReducedMotion } from '../settings'

interface EnWordProps {
  readonly text: string
  readonly ink: number
  readonly type: TypeStyle
  /** Arriving in a live turn. Read once, at mount. */
  readonly arrive: boolean
}

const EnWord = memo(
  function EnWord({ text, ink, type, arrive }: EnWordProps) {
    const ref = useRef<MotionView | null>(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const entrance = useMemo(() => (arrive ? entranceOf('translation', 0, 0, isReducedMotion()) : undefined), [])
    // A revised word refocuses in place; its ink cross-fades only when the word itself is unchanged, so two
    // words are never drawn over each other.
    const textBefore = useRef(text)
    const rewritten = textBefore.current !== text
    textBefore.current = text
    useChange(text, () => stepIn(ref.current, 'revise'))
    useChange(ink, () => {
      if (!rewritten) crossfade(ref.current, 'final')
    })
    return (
      <MotionViewHost ref={ref} entrance={entrance}>
        <Text
          fontSize={type.size}
          lineHeight={type.lineHeight}
          fontWeight={type.weight}
          color={ink}
          numberOfLines={1}
          iosRenderer="core-text"
        >
          {text}
        </Text>
      </MotionViewHost>
    )
  },
  // `arrive` only matters at mount; a turn ending must not re-render its words.
  (a, b) => a.text === b.text && a.ink === b.ink && a.type === b.type,
)

/** Splits into words that keep their trailing space, so adjacent Texts sit at normal word spacing. */
export function splitWords(text: string): string[] {
  const out: string[] = []
  const re = /\S+\s*/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.push(m[0])
  return out
}

export interface EnglishLineProps {
  readonly text: string
  readonly partial?: string
  readonly ink?: number
  readonly partialInk?: number
  readonly type?: TypeStyle
  /** The line is arriving now: words that mount resolve into focus. Off for saved and scrolled-back lines. */
  readonly live?: boolean
}

export const EnglishLine = memo(function EnglishLine({
  text,
  partial,
  ink = color.inkTranslation,
  partialInk = color.inkQuiet,
  type = en.translation,
  live = false,
}: EnglishLineProps) {
  const finalWords = splitWords(partial !== undefined && partial.length > 0 && !/\s$/.test(text) && text.length > 0 ? `${text} ` : text)
  const tailWords = partial !== undefined ? splitWords(partial) : []
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {finalWords.map((w, i) => (
        <EnWord key={i} text={w} ink={ink} type={type} arrive={live} />
      ))}
      {tailWords.map((w, i) => (
        <EnWord key={finalWords.length + i} text={w} ink={partialInk} type={type} arrive={live} />
      ))}
    </View>
  )
})
