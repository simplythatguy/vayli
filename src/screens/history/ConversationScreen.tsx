// One conversation's transcript (history-02): the same calm transcript as Live (the kit's TranscriptTurn),
// final text only, read from the top. Plain Chinese, each roommate turn's spotlight with its gloss, practising
// words dotted on first appearance, names only where the rule puts them, all from the learning core
// (calmMarks.ts). Tap a word for the
// word sheet; hold one for its peek (the kit draws it); tap the English for the sentence in the sheet's
// phrase layout, which plays the line's own recording (normal or slow) and has Save phrase. Header
// "Today, 9:40 PM" (or the owner's title) with ⋯: Rename, Delete.
//
// Rows are utterances in a native List; a row builds its turn when the List binds it, cached by utterance
// id. New lines rebuild the marks; the reading aid, quick view or a speaker's name redraw every row; a word
// changing state redraws only the rows whose marks it changes (`ConversationMarks.apply`).

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  List,
  TextInput,
  View,
  createListDataSource,
  useKeyboardInset,
  useSafeAreaInsets,
  type ListRenderers,
  type TextInputRef,
  type ViewRef,
} from 'nitro-ui-renderer'
import type { Utterance } from '../../core/log'
import { HeaderRow, Menu, QuickViewRow, SoftEdges, TranscriptTurn, transcriptView, useSoftEdges, type MenuItem } from '../../ui'
import type { LineWord, TranscriptLineData } from '../../ui/transcript/types'
import { DEFAULT_QUICK_VIEW } from '../../app/settings'
import { quickView, size, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { WordSheet, type WordSheetTarget } from '../live/WordSheet'
import { lineText } from '../live/wordSheetModel'
import { createConversationMarks, type ConversationMarks } from './calmMarks'
import { ConfirmSheet } from './ConfirmSheet'
import { useDeps } from './deps'
import { withDevState, type ScreenProps } from './devState'
import { dayAndClock, speakerName } from './model'
import { useStack, type ConversationParams } from './nav'
import { CentredStatement } from './rows'
import { contentBelow, toTurn } from './transcript'

const MENU: readonly MenuItem[] = [
  { key: 'rename', label: 'Rename' },
  { key: 'delete', label: 'Delete' },
]
/** The quick view row (calm transcript 14: the same three toggles as Live, above Rename and Delete), then two rows. */
const MENU_HEIGHT = quickView.row + 2 * size.menuRow + 2 * size.menuInset

type Types = {
  turn: { readonly u: Utterance; readonly v: number; readonly last: boolean }
}

function ConversationScreen({ route }: ScreenProps<ConversationParams>) {
  const c = useColors()
  const { core, history, settings, clipFiles, now } = useDeps()
  const navigation = useStack()
  const insets = useSafeAreaInsets()
  const params = route?.params
  const id = params?.conversationId ?? ''
  const version = useSyncExternalStore(history.subscribe, () => history.version)
  const mode = useSyncExternalStore(settings.subscribe, () => settings.get().readingAid)
  const names = useSyncExternalStore(settings.subscribe, () => settings.get().speakerNames)
  // Quick view (14): the same choice as on Live (one stored setting), toggled from this screen's ⋯ menu.
  const view = transcriptView(useSyncExternalStore(settings.subscribe, () => settings.get().view) ?? DEFAULT_QUICK_VIEW)
  const toggleQuick = useCallback(
    (key: string) => {
      const current = settings.get().view ?? DEFAULT_QUICK_VIEW
      const name = key as keyof typeof current
      settings.set({ view: { ...current, [name]: !current[name] } })
    },
    [settings],
  )
  const quickRow = useMemo(
    () => (
      <QuickViewRow
        toggles={[
          { key: 'sound', label: 'Spelling', word: 'Spelling', icon: 'quickSound', on: view.sound },
          { key: 'marks', label: 'Word marks', word: 'Marks', icon: 'quickMarks', on: view.marks },
          { key: 'said', label: 'What was said', word: 'Said', icon: 'quickSaid', on: view.said },
        ]}
        onToggle={toggleQuick}
      />
    ),
    [view, toggleQuick],
  )
  const detail = useMemo(() => history.conversation(id), [history, id, version])
  // The English step is decided when a conversation is opened, never while reading it.
  const [stage] = useState(() => core.understanding().stage)
  // Lines past either edge fade into the page (the kit's soft edges). The List reports no content height, so the
  // bottom edge asks where the last turn is: content is below while the last turn is not bound yet, or ends past the
  // List's bottom (`contentBelow`).
  const edges = useSoftEdges()
  const area = useRef<ViewRef | null>(null)
  const lastRow = useRef<ViewRef | null>(null)
  const measureBottom = useCallback(() => {
    const list = area.current?.getFrameInWindow()
    if (list === undefined) return
    edges.setBottom(contentBelow(lastRow.current?.getFrameInWindow(), list))
  }, [edges])
  const onScroll = useCallback(
    (event: Parameters<typeof edges.onScroll>[0]) => {
      edges.onScroll(event)
      measureBottom()
    },
    [edges, measureBottom],
  )
  const lastRowRef = useCallback(
    (view: ViewRef | null) => {
      lastRow.current = view
      // Laid out on the next frame.
      requestAnimationFrame(measureBottom)
    },
    [measureBottom],
  )

  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [sheet, setSheet] = useState<WordSheetTarget | null>(null)
  const root = useRef<ViewRef | null>(null)
  const [menuBottom, setMenuBottom] = useState(0)

  // Marks for the whole conversation, and each turn built on bind from them. Each row carries its own version:
  // the List rebinds a row only when its version moves.
  const marks = useRef<ConversationMarks | null>(null)
  const cache = useRef(new Map<string, { turn: TranscriptLineData; v: number }>())
  const versions = useRef(new Map<string, number>())
  const generation = useRef(0)
  const [source] = useState(() =>
    createListDataSource<Types>({
      // A row's version moves whenever what it draws changes; a re-read of the same line (today's conversation is
      // read again after a rename) is not a change.
      isContentEqualByType: { turn: (a, b) => a.data.v === b.data.v && a.data.last === b.data.last },
    }),
  )
  const detailRef = useRef(detail)
  detailRef.current = detail

  const publish = useCallback(() => {
    const current = detailRef.current
    if (current === undefined) return
    const lastId = current.utterances[current.utterances.length - 1]?.id
    source.replaceData(current.utterances.map((u) => ({ type: 'turn' as const, key: u.id, data: { u, v: versions.current.get(u.id) ?? 0, last: u.id === lastId } })))
    requestAnimationFrame(measureBottom)
  }, [source, measureBottom])

  /** Every row draws again: new marks for new lines, or the same marks in a new reading aid, view or name. */
  const redrawAll = useCallback(
    (remark: boolean) => {
      const current = detailRef.current
      if (current === undefined) return
      if (remark || marks.current === null) marks.current = createConversationMarks(core, current.utterances)
      cache.current.clear()
      const v = ++generation.current
      for (const u of current.utterances) versions.current.set(u.id, v)
      publish()
    },
    [core, publish],
  )

  // New lines change the marks; the reading-aid mode, the quick view or a speaker's name change how every turn
  // draws. A title rename changes only the header.
  const lines = detail?.conversation.utteranceIds.join('\n') ?? ''
  useEffect(() => redrawAll(true), [lines, redrawAll])
  const drawn = useRef(false)
  useEffect(() => {
    if (drawn.current) redrawAll(false)
    drawn.current = true
  }, [mode, names, view, redrawAll])
  // A word changing state: only the rows that show it (its colour there, the dots of its first appearance).
  useEffect(
    () =>
      core.onWordStateChange((changes) => {
        const changed = marks.current?.apply(changes) ?? []
        if (changed.length === 0) return
        const v = ++generation.current
        for (const id of changed) {
          versions.current.set(id, v)
          cache.current.delete(id)
        }
        publish()
      }),
    [core, publish],
  )

  // A line's recording, when it holds the Chinese the sheet shows: a line spoken in Chinese, the owner's too.
  // The owner's English line shows its Chinese translation, which the English recording does not say.
  const clipOf = useCallback(
    (line: TranscriptLineData) => {
      const u = core.log.get(line.id)
      if (u?.language !== 'zh') return undefined
      return u.audioPath !== undefined && u.audioPath !== '' ? u.audioPath : undefined
    },
    [core],
  )
  const sourceOf = useCallback(
    (line: TranscriptLineData) => {
      const u = core.log.get(line.id)
      const speaker = line.source === 'owner' ? 'You' : speakerName(u?.speaker ?? '', settings.get().speakerNames)
      const clip = clipOf(line)
      return { line, speaker, ...(clip === undefined ? {} : { clip }) }
    },
    [core, settings, clipOf],
  )
  const onWordPress = useCallback((word: LineWord, line: TranscriptLineData) => setSheet({ text: word.text, word, source: sourceOf(line) }), [sourceOf])
  // The English of a turn: the whole sentence in the sheet's phrase layout, with its clip and Save phrase.
  const onSentencePress = useCallback(
    (line: TranscriptLineData) => {
      const sentence = lineText(line)
      if (sentence !== '') setSheet({ text: sentence, source: sourceOf(line) })
    },
    [sourceOf],
  )
  const latest = useRef({ mode, names, stage, view, onWordPress, onSentencePress })
  latest.current = { mode, names, stage, view, onWordPress, onSentencePress }

  const renderers = useMemo<ListRenderers<Types>>(
    () => ({
      turn: ({ item }) => {
        const { u, v } = item.data
        const l = latest.current
        let entry = cache.current.get(u.id)
        if (entry === undefined || entry.v !== v) {
          const m = marks.current?.line(u.id) ?? { words: [], showName: false }
          entry = { turn: toTurn(u, m, l.names, l.stage), v }
          cache.current.set(u.id, entry)
        }
        return (
          <View ref={item.data.last ? lastRowRef : undefined} layout={{ paddingHorizontal: space.margin }}>
            <TranscriptTurn line={entry.turn} mode={l.mode} view={l.view} onWordPress={l.onWordPress} onSentencePress={l.onSentencePress} />
          </View>
        )
      },
    }),
    [core, lastRowRef],
  )

  const defaultTitle = detail !== undefined ? dayAndClock(detail.conversation.day, detail.conversation.start, now()) : ''
  const title = history.title(id) ?? defaultTitle

  // Renaming edits the title in place; it is saved as typed and ends when the keyboard goes away.
  const keyboard = useKeyboardInset()
  const keyboardWasUp = useRef(false)
  const field = useRef<TextInputRef | null>(null)
  useEffect(() => {
    if (!renaming) return
    if (keyboard > 0) keyboardWasUp.current = true
    else if (keyboardWasUp.current) {
      keyboardWasUp.current = false
      setRenaming(false)
    }
  }, [keyboard, renaming])
  useEffect(() => {
    if (renaming) field.current?.focus()
  }, [renaming])

  if (detail === undefined) {
    return (
      <View layout={{ flex: 1, paddingBottom: insets.bottom }} style={{ background: c.page }}>
        <HeaderRow title="" onBack={() => navigation.goBack()} />
        <CentredStatement text="This conversation was deleted" />
      </View>
    )
  }

  const focus = params?.focusUtteranceId
  return (
    <View ref={root} layout={{ flex: 1 }} style={{ background: c.page }}>
      <HeaderRow
        title={title}
        onBack={() => navigation.goBack()}
        trailing={
          renaming
            ? undefined
            : {
                icon: 'more',
                label: 'More',
                onPress: () => {
                  const height = root.current?.getFrame().height ?? 0
                  setMenuBottom(Math.max(0, height - (insets.top + size.headerHeight + space.s8) - MENU_HEIGHT))
                  setMenuOpen(true)
                },
              }
        }
      >
        {renaming ? (
          <View layout={{ marginRight: space.margin - 6 }}>
            <TextInput
              ref={field}
              defaultValue={history.title(id) ?? ''}
              placeholder={defaultTitle}
              layout={{ height: size.field.height - size.field.focusedHairline }}
              onTextChanged={(change) => history.rename(id, change.text)}
            />
            <View layout={{ height: size.field.focusedHairline }} style={{ background: c.ink }} />
          </View>
        ) : undefined}
      </HeaderRow>
      <SoftEdges edges={edges} layout={{ flex: 1 }}>
      <View ref={area} layout={{ flex: 1 }}>
      <List
        dataSource={source}
        renderers={renderers}
        onScroll={onScroll}
        anchorItem={focus !== undefined ? { type: 'turn', key: focus, alignment: 0 } : undefined}
        estimatedItemSize={160}
        contentPadding={{ top: space.s8, bottom: insets.bottom + space.s16 }}
        layout={{ flex: 1 }}
      />
      </View>
      </SoftEdges>
      <Menu
        visible={menuOpen}
        top={quickRow}
        items={MENU}
        right={space.s8}
        bottom={menuBottom}
        onClose={() => setMenuOpen(false)}
        onChoose={(key) => {
          if (key === 'rename') setRenaming(true)
          if (key === 'delete') setConfirming(true)
        }}
      />
      <ConfirmSheet
        visible={confirming}
        title="Delete this conversation?"
        message="Its lines and clips will be deleted. This can't be undone."
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          void clipFiles.remove(history.remove(id))
          navigation.goBack()
        }}
      />
      <WordSheet target={sheet} onClose={() => setSheet(null)} />
    </View>
  )
}

export default withDevState(ConversationScreen)
