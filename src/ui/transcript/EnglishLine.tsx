// English under (or above) a Chinese line: `en.translation` in `inkTranslation`, with the still-revising
// tail in `inkQuiet` (14.2). NitroUI `Text` takes one colour, so the line is a wrapping row of one `Text`
// per word (each carrying its following space). Words are keyed by position and memoised, so when the
// tail is revised only the changed words re-render; finished words never do.

import { memo } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { color, en, type TypeStyle } from '../../theme/tokens'

const EnWord = memo(function EnWord({ text, ink, type }: { readonly text: string; readonly ink: number; readonly type: TypeStyle }) {
  return (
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
  )
})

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
}

export const EnglishLine = memo(function EnglishLine({
  text,
  partial,
  ink = color.inkTranslation,
  partialInk = color.inkQuiet,
  type = en.translation,
}: EnglishLineProps) {
  const finalWords = splitWords(partial !== undefined && partial.length > 0 && !/\s$/.test(text) && text.length > 0 ? `${text} ` : text)
  const tailWords = partial !== undefined ? splitWords(partial) : []
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {finalWords.map((w, i) => (
        <EnWord key={i} text={w} ink={ink} type={type} />
      ))}
      {tailWords.map((w, i) => (
        <EnWord key={finalWords.length + i} text={w} ink={partialInk} type={type} />
      ))}
    </View>
  )
})
