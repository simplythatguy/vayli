// The word sheet (design system 14.3): the word, how it sounds (sound pair, respelling with pitch lines,
// quiet pinyin), what it means in this sentence, where it was heard, and Save as the one primary action.
// Opens over any screen from a transcript word, a Search result, a phrase row or a word in its own
// sentence. Other areas use it through `useWordSheet()`:
//
//   const sheet = useWordSheet()
//   ...sheet.open({ text: '饺子' })   // or { text, word, source: { line, speaker } } from a transcript
//   return <View layout={{ flex: 1 }}>{screen}{sheet.element}</View>   // last, inside a full-screen container
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { core, useSetting } from '../../app/services'
import { formatClock } from '../../core/time'
import { color, en, readingAid, size, space, zh, type TypeStyle } from '../../theme/tokens'
import { EnglishLine, haptic, Pill, RespelledSyllables, Sheet, TextButton, TranscriptLine, type LineWord } from '../../ui'
import { SoundPair } from './SoundPair'
import { wordSheetModel, type WordSheetTarget } from './wordSheetModel'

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
  const model = useMemo(() => wordSheetModel(core, target), [target])
  const mode = useSetting('readingAid')
  const state = useWordState(model.text)
  // The core has no "is this phrase saved" read yet, so a phrase's saved state lives here while the sheet is open.
  const [phraseSaved, setPhraseSaved] = useState(false)
  useEffect(() => setPhraseSaved(false), [model.text])
  const isWord = model.kind === 'word'
  const saved = forceSaved || (isWord ? state === 'practising' : phraseSaved)

  const toggleSave = useCallback(() => {
    if (isWord) {
      if (saved) core.stopPractising(model.text)
      else core.practise(model.text)
    } else {
      if (saved) core.unsavePhrase(model.text)
      else core.savePhrase(model.text)
      setPhraseSaved(!saved)
    }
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

  return (
    <View layout={{ paddingHorizontal: size.sheetPadding }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
        <View layout={{ flex: 1 }}>
          <Label text={model.text} type={isWord ? zh.word : zh.live} ink={color.ink} wrap={!isWord} />
        </View>
        <SoundPair target={{ text: model.text }} align="end" />
      </View>

      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: space.s12, marginTop: space.s4 }}>
        {pinyinFirst || model.syllables.length === 0 ? (
          <Label text={model.pinyin} type={readingAid.inline} ink={color.inkSecondary} />
        ) : (
          <RespelledSyllables
            syllables={model.syllables.map((syllable) => ({ text: syllable.respelling, tone: syllable.tone }))}
            ink={color.inkSecondary}
            size="large"
            type={readingAid.inline}
          />
        )}
        {quiet !== '' ? <Label text={quiet} type={readingAid.inlineSecond} ink={color.inkTertiary} /> : null}
      </View>

      {model.meaning !== '' ? <Label text={model.meaning} type={en.meaning} ink={color.ink} wrap layout={{ marginTop: space.s16 }} /> : null}
      {model.literal !== undefined ? <Label text={`literally “${model.literal}”`} type={en.secondary} ink={color.inkTertiary} wrap /> : null}

      {source !== undefined ? (
        <View layout={{ marginTop: 28 }}>
          <Label text={`${source.speaker}, ${formatClock(source.line.startedAt)}`} type={en.meta} ink={color.inkTertiary} />
          <TranscriptLine words={source.line.words} mode="none" variant="sentence" highlightId={target.word?.id} onWordPress={retarget} />
          {english !== '' ? <EnglishLine text={english} ink={color.inkTranslation} type={en.secondary} /> : null}
        </View>
      ) : null}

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
      {shown !== null ? <WordSheetBody target={shown} onRetarget={setShown} onClose={onClose} forceSaved={__DEV__ && forceSaved} /> : null}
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
