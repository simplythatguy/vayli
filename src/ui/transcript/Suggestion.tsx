// Reply suggestion (14.4, calm transcript). First row, 48 tall: a lightbulb alone marks it (no label text;
// owner, 2026-12-06) and the sound pair (13.19) sits at the end in `inkSecondary`, pulled to the edge. Then the
// Chinese at `zh.suggestion`, plain and evenly set; under it how to say it as one respelled line with pitch
// lines (`gloss.aid`, `inkTertiary`); then the English. Quieter than every transcript line.
// It arrives on its own after a silence, so it comes into focus slowly (`choreo.suggestion`).

import { memo, useMemo } from 'react'
import { View } from 'nitro-ui-renderer'
import { en, gloss, space, type ReadingAid } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { Icon } from '../Icon'
import { Reveal } from '../motion/Reveal'
import { SoundPair, type SoundPairPlaying, type SoundPairProps } from '../SoundPair'
import { EnglishLine } from './EnglishLine'
import { aidContent } from './layout'
import { RespelledLine } from './ReadingAid'
import { TranscriptLine } from './TranscriptLine'
import type { LineWord } from './types'

export interface SuggestionProps {
  readonly words: readonly LineWord[]
  readonly english: string
  /** The spelling of the sound line (Sound it out, Pinyin, Both). */
  readonly mode: ReadingAid
  /** Plays the suggested reply; `slow` true for the tortoise. Without it the sound pair is not drawn. */
  readonly onPlay?: (slow: boolean) => void
  /** What the sound pair is playing now, if anything. */
  readonly playing?: SoundPairPlaying
  /** In the pair's place while its play could make no sound. */
  readonly notice?: SoundPairProps['notice']
  readonly onWordPress?: (word: LineWord) => void
}

const LIGHTBULB = 15
const FIRST_ROW = 48

export const Suggestion = memo(function Suggestion({ words, english, mode, onPlay, playing, notice, onWordPress }: SuggestionProps) {
  // The owner is about to say it, so how to say it shows, on its own line under the Chinese.
  const c = useColors()
  const sound = useMemo(() => {
    const spelling: ReadingAid = mode === 'pinyin' ? 'pinyin' : 'soundItOut'
    const out: { text: string; tone: number }[][] = []
    for (const word of words) {
      const aid = aidContent(word.aid, spelling)
      if (aid.syllables !== null) out.push([...aid.syllables])
      else if (aid.pinyin !== null) out.push([{ text: aid.pinyin, tone: 0 }])
    }
    return out
  }, [words, mode])
  return (
    <Reveal step="suggestion" a11y={{ label: 'Suggested reply' }}>
      <View layout={{ height: FIRST_ROW, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Icon name="suggestion" size={LIGHTBULB} color={c.inkTertiary} />
        {onPlay !== undefined ? (
          <SoundPair onPlay={onPlay} ink={c.inkSecondary} align="end" label="suggested reply" {...(playing === undefined ? {} : { playing })} {...(notice === undefined ? {} : { notice })} />
        ) : null}
      </View>
      <TranscriptLine words={words} mode={mode} variant="suggestion" {...(onWordPress === undefined ? {} : { onWordPress })} />
      {sound.length > 0 ? (
        <View layout={{ marginTop: space.s4 }}>
          <RespelledLine words={sound} ink={c.inkTertiary} type={gloss.aid} />
        </View>
      ) : null}
      <EnglishLine text={english} ink={c.inkTertiary} type={en.secondary} />
    </Reveal>
  )
})
