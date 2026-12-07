// One turn of the conversation (14.2): the speaker name on a change of speaker, then the Chinese line
// and the English, in the order the language decides. Roommate: Chinese, then English. Owner ("You"):
// the owner's English first, then its Chinese translation.
//
// speaker → 4 → line box → 6 → English → 28 → next turn.
//
// For a List feed, give each turn its own row (type 'turn', key = line id) and pass `turnContentEqual`
// in `isContentEqualByType` so unchanged turns keep their binding. Pass stable callbacks (useCallback):
// a new callback identity re-renders every turn (their words still bail out).

import { memo, useMemo } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { color, en, size, space, type ReadingAid } from '../../theme/tokens'
import { EnglishLine } from './EnglishLine'
import { TranscriptLine } from './TranscriptLine'
import type { LineWord, TranscriptLineData } from './types'
import { sameWord } from './Word'

export interface TranscriptTurnProps {
  readonly line: TranscriptLineData
  readonly mode: ReadingAid
  readonly onWordPress?: (word: LineWord, line: TranscriptLineData) => void
  readonly onWordLongPress?: (word: LineWord, line: TranscriptLineData) => void
  /** Space after the turn. Defaults to the 28 pt turn gap; pass 0 for the last turn. */
  readonly spacing?: number
  /**
   * Words and English arriving in this turn resolve into focus as they mount. Defaults to true while the
   * turn is still being spoken (`line.endedAt` unset), so lines scrolled back into view or opened from
   * History never replay. Pass false to switch it off, true to force it.
   */
  readonly animateArrivals?: boolean
}

/** True when two snapshots of a turn draw the same thing. Cheap: identity first, then fields. */
export function turnContentEqual(a: TranscriptLineData, b: TranscriptLineData): boolean {
  if (a === b) return true
  if (
    a.id !== b.id ||
    a.source !== b.source ||
    a.speaker !== b.speaker ||
    a.english !== b.english ||
    a.englishPartial !== b.englishPartial ||
    a.words.length !== b.words.length
  ) {
    return false
  }
  if (a.words === b.words) return true
  for (let i = 0; i < a.words.length; i++) if (!sameWord(a.words[i]!, b.words[i]!)) return false
  return true
}

function SpeakerName({ name }: { readonly name: string }) {
  return (
    <Text
      fontSize={en.meta.size}
      lineHeight={en.meta.lineHeight}
      fontWeight={en.meta.weight}
      color={color.inkTertiary}
      numberOfLines={1}
      iosRenderer="core-text"
      layout={{ marginBottom: space.s4 }}
    >
      {name}
    </Text>
  )
}

export const TranscriptTurn = memo(
  function TranscriptTurn({ line, mode, onWordPress, onWordLongPress, spacing = size.turnGap, animateArrivals }: TranscriptTurnProps) {
    const live = animateArrivals ?? line.endedAt === undefined
    const press = useMemo(
      () => (onWordPress === undefined ? undefined : (word: LineWord) => onWordPress(word, line)),
      [onWordPress, line],
    )
    const longPress = useMemo(
      () => (onWordLongPress === undefined ? undefined : (word: LineWord) => onWordLongPress(word, line)),
      [onWordLongPress, line],
    )
    const chinese = (
      <TranscriptLine words={line.words} mode={mode} onWordPress={press} onWordLongPress={longPress} live={live} />
    )
    const english =
      line.english.length > 0 || (line.englishPartial ?? '').length > 0 ? (
        <EnglishLine text={line.english} partial={line.englishPartial} live={live} />
      ) : null
    const gap = <View layout={{ height: size.translationGap }} />

    return (
      <View layout={{ paddingBottom: spacing }}>
        {line.speaker !== undefined ? <SpeakerName name={line.speaker} /> : null}
        {line.source === 'owner' ? (
          <>
            {english}
            {english !== null && line.words.length > 0 ? gap : null}
            {line.words.length > 0 ? chinese : null}
          </>
        ) : (
          <>
            {chinese}
            {english !== null ? gap : null}
            {english}
          </>
        )}
      </View>
    )
  },
  (a, b) =>
    turnContentEqual(a.line, b.line) &&
    a.mode === b.mode &&
    a.spacing === b.spacing &&
    a.onWordPress === b.onWordPress &&
    a.onWordLongPress === b.onWordLongPress,
)
