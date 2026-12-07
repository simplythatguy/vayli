// A line of Chinese laid out as word runs (13.7): a wrapping row of word boxes. Boxes are as tall as the
// line box (band + glyph line) and carry half the word gap as padding on each side, so they touch: the
// whole line is covered by hit areas, wrapped lines touch, and the visible gap between glyphs is 6 pt.
//
// Words are keyed by their stable id and memoised (Word.tsx), so appending or revising the last words
// re-renders only those words. The line itself is memoised on its words array.

import { memo, useMemo, useRef } from 'react'
import { View } from 'nitro-ui-renderer'
import type { ReadingAid } from '../../theme/tokens'
import { lineMetrics } from './layout'
import type { LineVariant, LineWord } from './types'
import { sameWord, Word, type WordEvents } from './Word'

export interface TranscriptLineProps {
  readonly words: readonly LineWord[]
  readonly mode: ReadingAid
  readonly variant?: LineVariant
  /** Sentence variant: the word drawn in `ink` with a solid underline. */
  readonly highlightId?: string
  readonly onWordPress?: (word: LineWord) => void
  /** Live variant: long press marks a learnable word known (a selection haptic plays). */
  readonly onWordLongPress?: (word: LineWord) => void
  /**
   * The line is being spoken now: words that mount resolve into focus (docs/MOTION.md, "Live caption").
   * Off for scrolled-back and saved lines, which simply are there. Read by each word when it mounts.
   */
  readonly live?: boolean
}

function wordsEqual(a: readonly LineWord[], b: readonly LineWord[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!sameWord(a[i]!, b[i]!)) return false
  return true
}

function propsEqual(a: TranscriptLineProps, b: TranscriptLineProps): boolean {
  // A new callback identity re-renders the line (cheap: its words bail out, their events object is stable).
  // `live` is not compared: it only matters to words mounting, and a turn ending must not re-render.
  return (
    wordsEqual(a.words, b.words) &&
    a.mode === b.mode &&
    a.variant === b.variant &&
    a.highlightId === b.highlightId &&
    a.onWordPress === b.onWordPress &&
    a.onWordLongPress === b.onWordLongPress
  )
}

export const TranscriptLine = memo(function TranscriptLine(props: TranscriptLineProps) {
  const { words, mode, variant = 'live', highlightId } = props
  const latest = useRef(props)
  latest.current = props

  // One stable events object per line: words never re-render because a parent passed new lambdas.
  const events = useMemo<WordEvents>(
    () => ({
      press: (word) => latest.current.onWordPress?.(word),
      longPress: (word) => latest.current.onWordLongPress?.(word),
    }),
    [],
  )
  const metrics = useMemo(() => lineMetrics(mode, variant), [mode, variant])

  return (
    <View
      layout={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
        marginHorizontal: -metrics.hitPad,
      }}
    >
      {words.map((word) => (
        <Word
          key={word.id}
          word={word}
          mode={mode}
          variant={variant}
          metrics={metrics}
          events={events}
          highlighted={word.id === highlightId}
          arrive={props.live === true}
        />
      ))}
    </View>
  )
}, propsEqual)
