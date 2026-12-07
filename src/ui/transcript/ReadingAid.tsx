// The reading aid drawn above a word: the respelled syllables, each with its pitch line, and/or pinyin.
// Respellings are shown exactly as the learning core spells them (plain a–z and hyphens); the kit never
// adds a tone accent. Pinyin keeps its own tone marks and has no pitch line.

import { memo } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { readingAid, type TypeStyle } from '../../theme/tokens'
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
}

/** Syllables joined with "-", a pitch line centred over each. Reused by the word sheet and speaking cards. */
export const RespelledSyllables = memo(function RespelledSyllables({ syllables, ink, size = 'ruby', type }: RespelledSyllablesProps) {
  const style = type ?? (size === 'ruby' ? readingAid.ruby : readingAid.inline)
  const gap = pitchLine[size].gap
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'flex-end' }}>
      {syllables.map((s, i) => (
        <View key={i} layout={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          {i > 0 ? <Line text={readingAid.joiner} style={style} ink={ink} /> : null}
          <View layout={{ alignItems: 'center', gap }}>
            <PitchLine tone={s.tone} size={size} color={ink} />
            <Line text={s.text} style={style} ink={ink} />
          </View>
        </View>
      ))}
    </View>
  )
})

export interface AidStackProps {
  readonly content: AidContent
  readonly ink: number
  readonly secondInk: number
  readonly visible: boolean
}

/** The ruby band content over a transcript word: respelling (with pitch lines) and/or pinyin. */
export const AidStack = memo(function AidStack({ content, ink, secondInk, visible }: AidStackProps) {
  const { syllables, pinyin } = content
  return (
    <View layout={{ alignItems: 'center' }} style={{ opacity: visible ? 1 : 0 }} isUserInteractionEnabled={false}>
      {syllables !== null ? <RespelledSyllables syllables={syllables} ink={ink} /> : null}
      {pinyin !== null ? (
        <Line
          text={pinyin}
          style={syllables !== null ? readingAid.rubySecond : readingAid.ruby}
          ink={syllables !== null ? secondInk : ink}
        />
      ) : null}
    </View>
  )
})
