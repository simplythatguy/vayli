// Reply suggestion (design system 14.4) as a feed row: the kit's `Suggestion` (lightbulb alone, no label;
// owner, 2026-12-06) with its sound pair playing the reply through the speech service, after the turn gap.
import { memo, useCallback, useMemo } from 'react'
import { View } from 'nitro-ui-renderer'
import type { SuggestionData } from '../../app/liveSession'
import { size, type ReadingAid } from '../../theme/tokens'
import { Suggestion, type LineWord } from '../../ui'
import { useSpeechPair } from './SoundPair'

export interface SuggestionRowProps {
  readonly suggestion: SuggestionData
  readonly mode: ReadingAid
  readonly onWordPress: (word: LineWord, suggestion: SuggestionData) => void
}

export const SuggestionRow = memo(function SuggestionRow({ suggestion, mode, onWordPress }: SuggestionRowProps) {
  const press = useCallback((word: LineWord) => onWordPress(word, suggestion), [onWordPress, suggestion])
  const target = useMemo(() => ({ text: suggestion.reply.zh }), [suggestion.reply.zh])
  const { playing, onPlay, notice } = useSpeechPair(target)
  return (
    <View layout={{ paddingTop: size.turnGap }}>
      {/* Keyed by the suggestion: a recycled cell showing a new suggestion mounts a new one, so it resolves in again. */}
      <Suggestion
        key={suggestion.id}
        words={suggestion.words}
        english={suggestion.reply.en}
        mode={mode}
        onWordPress={press}
        onPlay={onPlay}
        {...(playing === undefined ? {} : { playing })}
        {...(notice === undefined ? {} : { notice })}
      />
    </View>
  )
})
