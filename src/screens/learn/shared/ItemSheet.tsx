// The word sheet layout (DESIGN-SYSTEM 14.3) for a word or phrase opened from Learn, Phrases or Search.
//
// Learn, Phrases and Search open sheets only through `ItemSheet`. A plain Save sheet on the owner's
// data is the Live builder's shared `WordSheet` (src/screens/live/WordSheet.tsx), so the sheet is one
// sheet everywhere. This file draws the same layout itself only where that sheet cannot: the Phrases
// variant ("Practise" in place of Save), a sentence Gemini translated (its meaning comes from the
// translation, not the dictionary), and development fixtures (an in-memory core the shared sheet does
// not read).
//
// Content: the word (zh.word; a phrase zh.live, wrapping) with the sound pair at the end; the
// respelling large with pitch lines and quiet pinyin; the meaning; `literally "…"` when it differs; the
// source line when it was heard at home (each word tappable, retargets the sheet); then the actions.

import { memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../../ui/Text'
import { toLineWords } from '../../../app/lineWords'
import type { LearningCore } from '../../../core'
import { OWNER_SPEAKER } from '../../../core/replies'
import { en, readingAid, space, zh, type ReadingAid } from '../../../theme/tokens'
import { useColors } from '../../../theme/scheme'
import { haptic, Pill, Sheet, TextButton, TranscriptLine, type LineWord } from '../../../ui'
import { WordSheet, type WordSheetTarget } from '../../live/WordSheet'
import { findHeardContext, meaningOf } from './context'
import { appDeps, useDeps, type ScreenDeps } from './deps'
import { ReadingAidText } from './ReadingAidText'
import { readingOf } from './reading'
import { SoundPair } from '../../live/SoundPair'
import { heardDay } from './when'

export interface SheetItem {
  readonly text: string
  readonly kind: 'word' | 'phrase'
  /** English the owner typed, for a sentence Gemini translated (shown as its meaning). */
  readonly meaning?: string
  readonly literal?: string
}

/** 'save' everywhere; 'practise' on Phrases (adds the phrase to the speaking deck). */
export type SheetPrimary = 'save' | 'practise'

export interface ItemSheetProps {
  readonly item: SheetItem | null
  readonly onClose: () => void
  readonly primary?: SheetPrimary
  readonly mode: ReadingAid
  /** Called after Save, Practise or Mark known changed what the owner has. */
  readonly onChanged?: () => void
}

export function ItemSheet({ item, onClose, primary = 'save', mode, onChanged }: ItemSheetProps) {
  const deps = useDeps()
  // Keep showing the last item while the sheet slides away.
  const [shown, setShown] = useState<SheetItem | null>(item)
  useEffect(() => {
    if (item !== null) setShown(item)
  }, [item])
  const shared = deps.core === appDeps.core && primary === 'save' && shown?.meaning === undefined
  const liveTarget = useMemo(() => (item === null || !shared ? null : sharedTarget(deps, item)), [deps, item, shared])
  // The shared sheet changes the core itself; tell the screen when it closes so marks refresh.
  const close = useCallback(() => {
    onChanged?.()
    onClose()
  }, [onChanged, onClose])
  if (shared) return <WordSheet target={liveTarget} onClose={close} />
  return (
    <Sheet visible={item !== null} onClose={onClose} label={shown?.text}>
      {shown !== null ? (
        <SheetContent key={shown.text} item={shown} primary={primary} mode={mode} onClose={onClose} onChanged={onChanged} onRetarget={setShown} />
      ) : null}
    </Sheet>
  )
}

/** The shared sheet's target: the word, and the logged line it was heard in as a transcript line. */
function sharedTarget(deps: ScreenDeps, item: SheetItem): WordSheetTarget {
  const { source } = findHeardContext(deps.core, item.text)
  if (source === undefined) return { text: item.text }
  const words = toLineWords(source.id, deps.core.view(source.text), Infinity)
  return {
    text: item.text,
    word: item.kind === 'word' ? words.find((w) => w.text === item.text) : undefined,
    source: {
      line: {
        id: source.id,
        source: source.speaker === OWNER_SPEAKER ? 'owner' : 'roommate',
        words,
        english: source.translation,
        startedAt: source.time,
      },
      speaker: deps.speakerName(source.speaker),
      clip: source.audioPath,
    },
  }
}

/**
 * Saves a phrase with the meaning the screen already has (a translated sentence), so no second Gemini
 * request is made; otherwise Gemini is asked for its literal and real meaning (offline: nothing changes).
 */
function savePhrase(core: LearningCore, item: SheetItem): void {
  if (item.meaning !== undefined) {
    core.savePhrase(item.text, { literal: item.literal ?? item.meaning, meaning: item.meaning })
    return
  }
  core.savePhrase(item.text)
  void core.enrichPhrases([item.text])
}

const SheetContent = memo(function SheetContent(props: {
  readonly item: SheetItem
  readonly primary: SheetPrimary
  readonly mode: ReadingAid
  readonly onClose: () => void
  readonly onChanged?: () => void
  readonly onRetarget: (item: SheetItem) => void
}) {
  const c = useColors()
  const { item, primary, mode, onClose, onChanged, onRetarget } = props
  const { core, now, speakerName } = useDeps()
  const words = useMemo(() => core.view(item.text), [core, item.text])
  const reading = useMemo(() => readingOf(words), [words])
  const meaning = useMemo(
    () => (item.meaning !== undefined ? { meaning: item.meaning, literal: item.literal } : meaningOf(core, item.text, item.kind)),
    [core, item],
  )
  const context = useMemo(() => findHeardContext(core, item.text), [core, item.text])
  const source = context.source
  const sentence = useMemo<readonly LineWord[]>(() => (source === undefined ? [] : toLineWords(source.id, core.view(source.text), Infinity)), [core, source])
  const highlightId = item.kind === 'word' ? sentence.find((w) => w.text === item.text)?.id : undefined

  // Saved state is the core's (`isSaved`: in the review deck or the phrase bank). Word saves change the
  // word's state, which the subscription sees; a phrase save bumps `changes`.
  const subscribe = useCallback((fn: () => void) => core.onWordStateChange(fn), [core])
  const wordState = useSyncExternalStore(subscribe, () => (item.kind === 'word' ? core.getState(item.text) : null))
  const [changes, setChanges] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const saved = useMemo(() => core.isSaved(item.text), [core, item.text, wordState, changes])

  const toggleSave = () => {
    if (item.kind === 'word') {
      if (saved) core.stopPractising(item.text)
      else core.practise(item.text)
    } else if (saved) core.unsavePhrase(item.text)
    else savePhrase(core, item)
    setChanges((n) => n + 1)
    haptic(saved ? 'selection' : 'success')
    onChanged?.()
  }
  const markKnown = () => {
    core.markKnown(item.text)
    haptic('selection')
    onChanged?.()
    onClose()
  }
  const retarget = useCallback((word: LineWord) => onRetarget({ text: word.text, kind: 'word' }), [onRetarget])

  const clip = source !== undefined && source.text === item.text ? source.audioPath : undefined
  const target = useMemo(() => ({ text: item.text, audioPath: clip }), [item.text, clip])
  const isWord = item.kind === 'word'
  const big = isWord && [...item.text].length <= 4 ? zh.word : zh.live
  const label = primary === 'practise' ? (saved ? 'Practising' : 'Practise') : saved ? 'Saved' : 'Save'
  const canMarkKnown = isWord && wordState !== null && wordState !== 'known'

  return (
    <View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.s12 }}>
        <Text layout={{ flex: 1 }} fontSize={big.size} lineHeight={big.lineHeight} color={c.ink} iosRenderer="label">
          {item.text}
        </Text>
        <SoundPair target={target} align="end" label={item.text} />
      </View>
      <View layout={{ marginTop: space.s4, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: space.s12 }}>
        <ReadingAidText
          reading={reading}
          mode={mode === 'pinyin' ? 'pinyin' : 'soundItOut'}
          ink={c.inkSecondary}
          type={readingAid.inline}
          pitch="large"
        />
        <ReadingAidText
          reading={reading}
          mode={mode === 'pinyin' ? 'soundItOut' : 'pinyin'}
          ink={c.inkTertiary}
          type={readingAid.inlineSecond}
        />
      </View>
      <Text layout={{ marginTop: space.s16 }} fontSize={en.meaning.size} lineHeight={en.meaning.lineHeight} color={c.ink} iosRenderer="label">
        {meaning.meaning}
      </Text>
      {meaning.literal !== undefined ? (
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} iosRenderer="label">
          {`literally “${meaning.literal}”`}
        </Text>
      ) : null}
      {source !== undefined ? (
        <View layout={{ marginTop: 28, gap: space.s4 }}>
          <Text fontSize={en.meta.size} lineHeight={en.meta.lineHeight} fontWeight={en.meta.weight} color={c.inkTertiary} numberOfLines={1} iosRenderer="core-text">
            {`${speakerName(source.speaker)}, ${heardDay(source.time, now())}`}
          </Text>
          <TranscriptLine words={sentence} mode="none" variant="sentence" highlightId={highlightId} onWordPress={retarget} />
          {source.translation !== '' ? (
            <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTranslation} iosRenderer="label">
              {source.translation}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View layout={{ marginTop: space.s32, flexDirection: 'row', alignItems: 'center', gap: space.s16 }}>
        {canMarkKnown ? <TextButton label="Mark known" tone="escape" onPress={markKnown} /> : null}
        <Pill label={label} toggled={saved} onPress={toggleSave} />
      </View>
    </View>
  )
})
