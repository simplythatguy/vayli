// English in a chunk or a card (14.2): one native TextKit line on iOS (MotionText), measured in the layout pass, so it
// is never drawn at a stale size. On Live its words resolve into focus one at a time at the times the stager chose
// (docs/MOTION.md, "How text arrives"): the whole known text is laid out in its final place first, hidden, so a wrap
// never moves a word that shows. Elsewhere (saved lines, History, cards) it is simply there, with a still-revising
// tail drawn in `inkQuiet`.
//
// Android: a wrapping row of one `Text` per word (each carrying its following space); words keyed by position and
// memoised. No word reveal there: a flowing line shows the words that have a time.

import { memo, useContext, useMemo } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../Text'
import { Platform } from 'nitro-ui-core'
import { en, type TypeStyle } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { MotionTextHost } from '../motion/native'
import { useWordReveal } from '../motion/flow'
import { joinEnglish, splitWords } from './words'
import { scaled, TranscriptScope, useUiTextScale } from '../textSize'

export { joinEnglish, splitWords }

const EnWord = memo(function EnWord({ text, ink, type }: { readonly text: string; readonly ink: number; readonly type: TypeStyle }) {
  return (
    <Text fontSize={type.size} lineHeight={type.lineHeight} fontWeight={type.weight} color={ink} numberOfLines={1} iosRenderer="core-text">
      {text}
    </Text>
  )
})

export interface EnglishLineProps {
  readonly text: string
  readonly partial?: string
  readonly ink?: number
  readonly partialInk?: number
  readonly type?: TypeStyle
  /**
   * On Live: when each word starts to resolve (`performance.now()` ms; src/app/stage.ts). Words past the end are laid
   * out but hidden. Absent: the line is simply there.
   */
  readonly reveal?: readonly number[]
  /** How long each revealed word takes to resolve (ms). Default: a lead word's (`transcript.cadence.wordMs`). */
  readonly revealMs?: number
}

export const EnglishLine = memo(function EnglishLine({ text, partial, ink: inkProp, partialInk: partialInkProp, type: given = en.translation, reveal, revealMs }: EnglishLineProps) {
  const c = useColors()
  // Outside a transcript turn (a sheet, a card, the suggestion) the line follows the label scale. Android's words are the
  // kit's Text, which scales them; iOS draws the line natively (MotionText), so its size is scaled here.
  const labelScale = useUiTextScale()
  const inTranscript = useContext(TranscriptScope)
  const type = given
  const native = inTranscript || labelScale === 1 ? given : { ...given, size: Math.round(given.size * labelScale * 2) / 2, lineHeight: scaled(given.lineHeight, labelScale) }
  const ink = inkProp ?? c.inkTranslation
  const partialInk = partialInkProp ?? c.inkQuiet
  const whole = joinEnglish(text, partial)
  const flowing = reveal !== undefined
  const ref = useWordReveal(reveal, undefined, revealMs)
  const words = useMemo(() => (Platform.OS === 'ios' ? [] : splitWords(whole)), [whole])
  if (Platform.OS === 'ios') {
    const quiet = !flowing && partial !== undefined && partial.length > 0 ? whole.length - partial.length : undefined
    return (
      <MotionTextHost
        ref={ref as never}
        text={whole}
        flow={flowing}
        fontSize={native.size}
        fontWeight={native.weight}
        lineHeight={native.lineHeight}
        color={ink}
        {...(quiet === undefined ? {} : { quietFrom: quiet, quietColor: partialInk })}
      />
    )
  }
  const tailFrom = !flowing && partial !== undefined && partial.length > 0 ? splitWords(text).length : Number.POSITIVE_INFINITY
  const shown = flowing ? words.slice(0, reveal.length) : words
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {shown.map((w, i) => (
        <EnWord key={i} text={w} ink={i >= tailFrom ? partialInk : ink} type={type} />
      ))}
    </View>
  )
})
