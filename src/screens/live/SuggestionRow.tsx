// Reply suggestion (design system 14.4): a lightbulb alone in the speaker slot (no label; owner,
// 2026-12-06), the Chinese at `zh.suggestion` with a reading aid over every word, the English, and the
// sound pair 4 under it. Composed from kit parts because the kit's `Suggestion` still has the earlier
// single play button at the side.
import { memo, useCallback } from 'react'
import { View } from 'nitro-ui-renderer'
import type { SuggestionData } from '../../app/liveSession'
import { color, en, size, space, type ReadingAid } from '../../theme/tokens'
import { a11yProps, EnglishLine, Icon, TranscriptLine, type LineWord } from '../../ui'
import { SoundPair } from './SoundPair'

const LIGHTBULB = 15

export interface SuggestionRowProps {
  readonly suggestion: SuggestionData
  readonly mode: ReadingAid
  readonly onWordPress: (word: LineWord, suggestion: SuggestionData) => void
}

export const SuggestionRow = memo(function SuggestionRow({ suggestion, mode, onWordPress }: SuggestionRowProps) {
  // The owner is about to say it, so a reading aid always shows; "None" falls back to sound-it-out here.
  const aid: ReadingAid = mode === 'none' ? 'soundItOut' : mode
  const press = useCallback((word: LineWord) => onWordPress(word, suggestion), [onWordPress, suggestion])
  return (
    <View layout={{ paddingTop: size.turnGap }} {...a11yProps({ label: 'Suggested reply' })}>
      <View layout={{ marginBottom: space.s4 }}>
        <Icon name="suggestion" size={LIGHTBULB} color={color.inkTertiary} />
      </View>
      <TranscriptLine words={suggestion.words} mode={aid} variant="suggestion" onWordPress={press} />
      <EnglishLine text={suggestion.reply.en} ink={color.inkTertiary} type={en.secondary} />
      <View layout={{ marginTop: space.s4 }}>
        <SoundPair target={{ text: suggestion.reply.zh }} ink={color.inkSecondary} align="start" label="suggested reply" />
      </View>
    </View>
  )
})
