// Listening card (DESIGN-SYSTEM 14.5, learn-03 and learn-04).
// Front: one centred block, the large sound pair with "Lin, Tuesday" under it; the roommate's own clip
// plays once when the card appears. Primary "Show".
// Revealed: speaker and day, the sentence with live word marks (words open the sheet), the English, the
// sound pair, and the grade bar.

import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { toLineWords } from '../../app/lineWords'
import { color, en, space, type ReadingAid } from '../../theme/tokens'
import { Pill, TranscriptLine, type LineWord } from '../../ui'
import type { SessionItem } from './session'
import { BottomBar } from './shared/BottomBar'
import { findHeardContext, meaningOf } from './shared/context'
import { useDeps } from './shared/deps'
import { SoundPair } from './shared/SoundPair'
import { heardDay } from './shared/when'

/** "Lin, Tuesday" sits 14 under the large pair's glyphs; their 72 hit areas hang 20 below the 32 glyphs. */
const LABEL_UNDER_GLYPHS = 14 - (72 - 32) / 2

export interface ListenCardProps {
  readonly item: SessionItem
  readonly mode: ReadingAid
  readonly onOpenWord: (word: LineWord) => void
  readonly revealed?: boolean
  /** The grade bar, shown once revealed. */
  readonly grades: ReactNode
}

export const ListenCard = memo(function ListenCard({ item, mode, onOpenWord, revealed: forced = false, grades }: ListenCardProps) {
  const { core, speech, now, speakerName } = useDeps()
  const [revealed, setRevealed] = useState(forced)
  const content = useMemo(() => {
    const { source } = findHeardContext(core, item.text)
    const text = source?.text ?? item.text
    return {
      label: source === undefined ? undefined : `${speakerName(source.speaker)}, ${heardDay(source.time, now())}`,
      words: toLineWords(source?.id ?? `card:${item.text}`, core.view(text), Infinity),
      english: source !== undefined && source.translation !== '' ? source.translation : meaningOf(core, item.text, item.kind).meaning,
      target: { text, audioPath: source?.audioPath },
    }
  }, [core, item, now, speakerName])

  // The clip plays once when the card appears, and stops when the card goes.
  useEffect(() => {
    if (!forced) void speech.play(content.target)
    return () => speech.stop()
  }, [speech, content.target, forced])

  if (!revealed) {
    return (
      <View layout={{ flex: 1 }}>
        <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.margin }}>
          <SoundPair target={content.target} size="large" label={content.label ?? item.text} />
          {content.label !== undefined ? (
            <Text layout={{ marginTop: LABEL_UNDER_GLYPHS }} fontSize={en.meta.size} lineHeight={en.meta.lineHeight} fontWeight={en.meta.weight} color={color.inkTertiary} textAlign="center" numberOfLines={1} iosRenderer="core-text">
              {content.label}
            </Text>
          ) : null}
        </View>
        <BottomBar>
          <Pill label="Show" onPress={() => setRevealed(true)} />
        </BottomBar>
      </View>
    )
  }

  return (
    <View layout={{ flex: 1 }}>
      <View layout={{ flex: 1, justifyContent: 'center', paddingHorizontal: space.margin }}>
        {content.label !== undefined ? (
          <Text layout={{ marginBottom: space.s4 }} fontSize={en.meta.size} lineHeight={en.meta.lineHeight} fontWeight={en.meta.weight} color={color.inkTertiary} numberOfLines={1} iosRenderer="core-text">
            {content.label}
          </Text>
        ) : null}
        <TranscriptLine words={content.words} mode={mode} onWordPress={onOpenWord} />
        <Text layout={{ marginTop: space.s4 + 2 }} fontSize={en.translation.size} lineHeight={en.translation.lineHeight} color={color.inkTranslation} iosRenderer="label">
          {content.english}
        </Text>
        <View layout={{ marginTop: space.s20 }}>
          <SoundPair target={content.target} align="start" label={content.label ?? item.text} />
        </View>
      </View>
      <BottomBar>{grades}</BottomBar>
    </View>
  )
})
