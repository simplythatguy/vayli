// Reading aids: the respelled syllables, each with its pitch line, and/or pinyin. Respellings are shown
// exactly as the learning core spells them (plain a–z and hyphens); the kit never adds a tone accent. Pinyin
// keeps its own tone marks and has no pitch line. The calm transcript shows an aid only where it is asked for
// or due: a held word's peek, the spotlight's gloss at a pause, the suggestion's sound line, the sheet, cards.
//
// Motion (docs/MOTION.md): an aid comes into focus, then each pitch line draws itself left to right, syllable
// after syllable, the way the voice moved.

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../Text'
import { a11yProps } from '../a11y'
import { en, peek, readingAid, type TypeStyle } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { MotionViewHost, type MotionView } from '../motion/native'
import { entranceOf, stepOf } from '../motion/timing'
import { isReducedMotion } from '../settings'
import { pitchLine, type AidContent, type PitchSize } from './layout'
import { PitchLine } from './PitchLine'

type Syllables = NonNullable<AidContent['syllables']>

function Line({ text, style, ink }: { readonly text: string; readonly style: TypeStyle; readonly ink: number }) {
  return (
    <Text
      fontSize={style.size}
      lineHeight={style.lineHeight}
      fontWeight={style.weight}
      color={ink}
      numberOfLines={1}
      iosRenderer="core-text"
    >
      {text}
    </Text>
  )
}

export interface RespelledSyllablesProps {
  readonly syllables: Syllables
  readonly ink: number
  /** 'ruby' over transcript words (14 pt, 10 × 5 lines); 'large' in the word sheet (22 pt, 16 × 8). */
  readonly size?: PitchSize
  /** Type style override; defaults to `readingAid.ruby` / `readingAid.inline` by size. */
  readonly type?: TypeStyle
  /** Draw each pitch line in when it mounts, one syllable after another (word sheet, speaking card). */
  readonly drawIn?: boolean
  /** Extra delay before the first pitch line draws, seconds. */
  readonly drawDelay?: number
  /** Receives each pitch line's motion view, for a caller that draws them in later (the transcript aid). */
  readonly pitchRef?: (index: number, view: MotionView | null) => void
}

/** Syllables joined with "-", a pitch line centred over each. Reused by the word sheet and speaking cards. */
export const RespelledSyllables = memo(function RespelledSyllables({
  syllables,
  ink,
  size = 'ruby',
  type,
  drawIn = false,
  drawDelay = 0,
  pitchRef,
}: RespelledSyllablesProps) {
  const style = type ?? (size === 'ruby' ? readingAid.ruby : readingAid.inline)
  const gap = pitchLine[size].gap
  const reduced = isReducedMotion()
  return (
    // The respelling is for eyes (DESIGN-SYSTEM.md 12): the screen reader reads the word's pinyin, never the syllables
    // and joiners one by one.
    <View layout={{ flexDirection: 'row', alignItems: 'flex-end' }} {...a11yProps({ hidden: true })}>
      {syllables.map((s, i) => (
        <View key={i} layout={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          {i > 0 ? <Line text={readingAid.joiner} style={style} ink={ink} /> : null}
          <View layout={{ alignItems: 'center', gap }}>
            <MotionViewHost
              ref={pitchRef === undefined ? undefined : (view: MotionView | null) => pitchRef(i, view)}
              entrance={drawIn ? entranceOf('pitch', i, drawDelay, reduced) : undefined}
              isUserInteractionEnabled={false}
            >
              <PitchLine tone={s.tone} size={size} color={ink} />
            </MotionViewHost>
            <Line text={s.text} style={style} ink={ink} />
          </View>
        </View>
      ))}
    </View>
  )
})

export interface RespelledLineProps {
  /** One entry per word: its respelled syllables (words are separated by a space, syllables by "-"). */
  readonly words: readonly Syllables[]
  readonly ink: number
  readonly type?: TypeStyle
  /** Pitch lines draw in, word after word (the gloss at a pause). */
  readonly drawIn?: boolean
  readonly drawDelay?: number
}

/**
 * How a phrase sounds, as one respelled line with a pitch line over each syllable: the gloss under a turn and
 * the suggestion's sound line. On its own line it never spreads the Chinese.
 */
export const RespelledLine = memo(function RespelledLine({ words, ink, type, drawIn = false, drawDelay = 0 }: RespelledLineProps) {
  const style = type ?? readingAid.row
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 6 }}>
      {words.map((syllables, i) => (
        <RespelledSyllables key={i} syllables={syllables} ink={ink} type={style} drawIn={drawIn} drawDelay={drawDelay + i * 0.07} />
      ))}
    </View>
  )
})

export interface PeekContentProps {
  readonly content: AidContent
  /** `accent` for a New or Heard word, `ink` otherwise. */
  readonly ink: number
  /** The meaning in this sentence; omitted when the dictionary has none. */
  readonly meaning?: string
  readonly meaningInk: number
  /** Pitch lines draw in when it mounts. */
  readonly drawIn?: boolean
}

/**
 * The held word's peek (13.1): the respelling with pitch lines at 20/25 (or the pinyin in Pinyin mode), the pinyin
 * beside it in Both mode at 17/25, 12, and the meaning in this sentence at 20/25. One row in the band.
 */
export const PeekContent = memo(function PeekContent({ content, ink, meaning, meaningInk, drawIn = false }: PeekContentProps) {
  const c = useColors()
  const { syllables, pinyin } = content
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'flex-end', columnGap: peek.gap }}>
      {syllables !== null ? (
        <RespelledSyllables syllables={syllables} ink={ink} type={peek.text} drawIn={drawIn} drawDelay={stepOf('aid').delay ?? 0} />
      ) : null}
      {pinyin !== null ? <Line text={pinyin} style={syllables !== null ? peek.pinyin : peek.text} ink={syllables !== null ? c.inkTertiary : ink} /> : null}
      {meaning !== undefined && meaning !== '' ? <Line text={meaning} style={peek.text} ink={meaningInk} /> : null}
    </View>
  )
})
