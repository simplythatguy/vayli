// Reply suggestion (14.4): a lightbulb alone marks it (no label text; owner, 2026-12-06), then the Chinese
// at `zh.suggestion` in `inkSecondary` with a quiet reading aid over every word, the English in
// `en.secondary` `inkTertiary`, and a trailing play button. Quieter than every transcript line.
// It arrives on its own after a silence, so it comes into focus slowly (`choreo.suggestion`).

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { color, en, space, type ReadingAid } from '../../theme/tokens'
import { Icon } from '../Icon'
import { Reveal } from '../motion/Reveal'
import { IconButton } from '../IconButton'
import { EnglishLine } from './EnglishLine'
import { TranscriptLine } from './TranscriptLine'
import type { LineWord } from './types'

export interface SuggestionProps {
  readonly words: readonly LineWord[]
  readonly english: string
  readonly mode: ReadingAid
  readonly onPlay?: () => void
  readonly onWordPress?: (word: LineWord) => void
}

const LIGHTBULB = 15

export const Suggestion = memo(function Suggestion({ words, english, mode, onPlay, onWordPress }: SuggestionProps) {
  // The owner is about to say it, so a reading aid always shows; "None" falls back to sound-it-out here.
  const aidMode: ReadingAid = mode === 'none' ? 'soundItOut' : mode
  return (
    <Reveal step="suggestion" layout={{ flexDirection: 'row', alignItems: 'center' }} a11y={{ label: 'Suggested reply' }}>
      <View layout={{ flex: 1 }}>
        <View layout={{ marginBottom: space.s4 }}>
          <Icon name="suggestion" size={LIGHTBULB} color={color.inkTertiary} />
        </View>
        <TranscriptLine words={words} mode={aidMode} variant="suggestion" onWordPress={onWordPress} />
        <EnglishLine text={english} ink={color.inkTertiary} type={en.secondary} />
      </View>
      <IconButton icon="play" label="Play suggested reply" color={color.inkSecondary} onPress={onPlay} />
    </Reveal>
  )
})
