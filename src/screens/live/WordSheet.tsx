// The word sheet (design system 14.3): the word, how it sounds (sound pair, respelling with pitch lines,
// quiet pinyin), what it means in this sentence, where it was heard, and Save as the one primary action.
// Opens over any screen from a transcript word, a Search result, a phrase row or a word in its own
// sentence. Other areas use it through `useWordSheet()`:
//
//   const sheet = useWordSheet()
//   ...sheet.open({ text: '饺子' })   // or { text, word, source: { line, speaker } } from a transcript
//   return <View layout={{ flex: 1 }}>{screen}{sheet.element}</View>   // last, inside a full-screen container
//
// History registers `HistoryWordSheet` (its `{ visible, word, line, onClose }` shape), so the app has one sheet.
// When the content is taller than the sheet's maximum (90% of the screen), the body scrolls and the actions
// row stays pinned at the bottom (14.3).
import { useCallback, useMemo, useReducer, useState, useSyncExternalStore, type ReactElement } from 'react'
import { ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { core, speakerName, useSetting, type SpeechTarget } from '../../app/services'
import { ROOMMATE_SPEAKER } from '../../app/liveFeed'
import { formatClock } from '../../core/time'
import { en, readingAid, space, zh, type TypeStyle } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { EnglishLine, haptic, Pill, RespelledSyllables, Sheet, Swap, TextButton, TranscriptLine, type LineWord, type TranscriptLineData } from '../../ui'
import { SoundPair } from './SoundPair'
import { lineText, wordSheetModel, type WordSheetTarget } from './wordSheetModel'

export type { WordSheetTarget } from './wordSheetModel'

function Label({ text, type, ink, wrap = false, layout }: { text: string; type: TypeStyle; ink: number; wrap?: boolean; layout?: object }) {
  return wrap ? (
    <Text fontSize={type.size} lineHeight={type.lineHeight} fontWeight={type.weight} color={ink} iosRenderer="label" layout={layout}>
      {text}
    </Text>
  ) : (
    <Text fontSize={type.size} lineHeight={type.lineHeight} fontWeight={type.weight} color={ink} numberOfLines={1} iosRenderer="core-text" layout={layout}>
      {text}
    </Text>
  )
}

/** Re-reads one word's state whenever the core reports a state change. */
function useWordState(word: string) {
  const subscribe = useCallback((listener: () => void) => core.onWordStateChange(listener), [])
  return useSyncExternalStore(subscribe, () => core.getState(word))
}

function WordSheetBody({
  target,
  onRetarget,
  onClose,
  forceSaved,
}: {
  target: WordSheetTarget
  onRetarget: (next: WordSheetTarget) => void
  onClose: () => void
  forceSaved: boolean
}) {
  const c = useColors()
  const model = useMemo(() => wordSheetModel(core, target), [target])
  const mode = useSetting('readingAid')
  const state = useWordState(model.text)
  // Saved = it has review cards or is a saved phrase (durable, from the core). A word's save also changes
  // its state, which re-renders through `useWordState`; a phrase's does not, so a save bumps `version`.
  const [version, bump] = useReducer((n: number) => n + 1, 0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stored = useMemo(() => core.isSaved(model.text), [model.text, state, version])
  const isWord = model.kind === 'word'
  const saved = forceSaved || stored

  const toggleSave = useCallback(() => {
    if (isWord) {
      if (saved) core.stopPractising(model.text)
      else core.practise(model.text)
    } else {
      if (saved) core.unsavePhrase(model.text)
      else core.savePhrase(model.text)
    }
    bump()
    haptic(saved ? 'selection' : 'success')
  }, [isWord, saved, model.text])

  const markKnown = useCallback(() => {
    core.markKnown(model.text)
    haptic('selection')
    onClose()
  }, [model.text, onClose])

  const retarget = useCallback(
    (word: LineWord) => {
      if (target.source === undefined) return
      onRetarget({ text: word.text, word, source: target.source })
    },
    [onRetarget, target.source],
  )

  const pinyinFirst = mode === 'pinyin'
  const quiet = pinyinFirst ? model.respelling : model.pinyin
  const source = target.source
  const english = source === undefined ? '' : source.line.english + (source.line.englishPartial ?? '')
  // The whole line (the sentence sheet) plays its own recording when it has one; a word, or a line without one,
  // plays the usual voice. A recording that is gone from the phone falls back to the device voice (appSpeech.ts).
  const clip = source?.clip !== undefined && model.text === lineText(source.line) ? source.clip : undefined
  const sound = useMemo<SpeechTarget>(() => (clip === undefined ? { text: model.text } : { text: model.text, audioPath: clip }), [model.text, clip])

  return (
    <View layout={{ flexShrink: 1 }}>
      {/* Hugs its content (flex 0); when that is taller than the sheet allows it shrinks and scrolls. */}
      <ScrollView layout={{ flex: 0, flexShrink: 1 }} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent>
          <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
            <View layout={{ flex: 1 }}>
              <Label text={model.text} type={isWord ? zh.word : zh.live} ink={c.ink} wrap={!isWord} />
            </View>
            <SoundPair target={sound} align="end" />
          </View>

          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: space.s12, marginTop: space.s4 }}>
            {pinyinFirst || model.syllables.length === 0 ? (
              <Label text={model.pinyin} type={readingAid.inline} ink={c.inkSecondary} />
            ) : (
              <RespelledSyllables
                syllables={model.syllables.map((syllable) => ({ text: syllable.respelling, tone: syllable.tone }))}
                ink={c.inkSecondary}
                size="large"
                type={readingAid.inline}
              />
            )}
            {quiet !== '' ? <Label text={quiet} type={readingAid.inlineSecond} ink={c.inkTertiary} /> : null}
          </View>

          {model.meaning !== '' ? <Label text={model.meaning} type={en.meaning} ink={c.ink} wrap layout={{ marginTop: space.s16 }} /> : null}
          {model.literal !== undefined ? <Label text={`literally “${model.literal}”`} type={en.secondary} ink={c.inkTertiary} wrap /> : null}
          {model.said !== undefined ? <Label text={model.said} type={en.secondary} ink={c.inkTertiary} layout={{ marginTop: space.s8 }} /> : null}

          {source !== undefined ? (
            <View layout={{ marginTop: 28 }}>
              <Label text={`${source.speaker}, ${formatClock(source.line.startedAt)}`} type={en.meta} ink={c.inkTertiary} />
              <TranscriptLine words={source.line.words} mode="none" variant="sentence" highlightId={target.word?.id} onWordPress={retarget} />
              {english !== '' ? <EnglishLine text={english} ink={c.inkTranslation} type={en.secondary} /> : null}
            </View>
          ) : null}
        </ScrollViewContent>
      </ScrollView>

      <View layout={{ flexDirection: 'row', alignItems: 'center', marginTop: space.s32, gap: space.s16 }}>
        {isWord && state !== 'known' ? <TextButton label="Mark known" tone="escape" onPress={markKnown} /> : null}
        <Pill label={saved ? 'Saved' : 'Save'} toggled={saved} onPress={toggleSave} />
      </View>
    </View>
  )
}

export interface WordSheetProps {
  /** What to show; null closes the sheet. */
  readonly target: WordSheetTarget | null
  readonly onClose: () => void
  /** Development only: draw the saved state without saving (sheet-02 fixture). */
  readonly forceSaved?: boolean
}

/** The sheet itself. Render it last inside a full-screen container. */
export function WordSheet({ target, onClose, forceSaved = false }: WordSheetProps) {
  // Keep showing the last target while the sheet slides away, and follow retargets inside it.
  const [shown, setShown] = useState(target)
  const [opened, setOpened] = useState(target)
  if (target !== opened) {
    setOpened(target)
    if (target !== null) setShown(target)
  }
  return (
    <Sheet visible={target !== null} onClose={onClose} label={shown?.text}>
      {shown !== null ? (
        // Retargeting (a word tapped in the sheet's own sentence) is strictly out, then in: never two words at once.
        <Swap contentKey={shown.text} layout={{ flexShrink: 1 }}>
          <WordSheetBody target={shown} onRetarget={setShown} onClose={onClose} forceSaved={__DEV__ && forceSaved} />
        </Swap>
      ) : null}
    </Sheet>
  )
}

/** `open(target)` shows the sheet; put `element` last inside the screen's full-screen container. */
export function useWordSheet(): { open: (target: WordSheetTarget) => void; close: () => void; element: ReactElement } {
  const [target, setTarget] = useState<WordSheetTarget | null>(null)
  const open = useCallback((next: WordSheetTarget) => setTarget(next), [])
  const close = useCallback(() => setTarget(null), [])
  return { open, close, element: <WordSheet target={target} onClose={close} /> }
}

/** History's word sheet interface (`src/screens/history/wordSheet.tsx`), served by this sheet. */
export interface HistoryWordSheetProps {
  readonly visible: boolean
  readonly word: LineWord | null
  readonly line: TranscriptLineData | null
  readonly onClose: () => void
}

/** Who said a line, as the sheet's source names it. */
function lineSpeaker(line: TranscriptLineData): string {
  return line.source === 'owner' ? 'You' : (line.speaker ?? speakerName(ROOMMATE_SPEAKER))
}

/** The word sheet for History: registered at startup with `registerWordSheet(HistoryWordSheet)`. */
export function HistoryWordSheet({ visible, word, line, onClose }: HistoryWordSheetProps) {
  const target = useMemo<WordSheetTarget | null>(() => {
    if (!visible || word === null) return null
    return line === null ? { text: word.text, word } : { text: word.text, word, source: { line, speaker: lineSpeaker(line) } }
  }, [visible, word, line])
  return <WordSheet target={target} onClose={onClose} />
}
