// One conversation's transcript (history-02): the same turn layout and word marks as Live, final text
// only, read from the top. Header "Today, 9:40 PM" (or the owner's title) with ⋯: Rename, Delete.
//
// Rows are utterances in a native List. A row builds its word runs when the List binds it (cached by
// utterance id), never all at once. A word-state change (long press, Save in the word sheet) rebuilds
// only the rows that show that word.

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
import { HeaderRow, Menu, TranscriptTurn, type MenuItem } from '../../ui'
import type { LineWord, TranscriptLineData } from '../../ui/transcript/types'
import { color, size, space } from '../../theme/tokens'
import { ConfirmSheet } from './ConfirmSheet'
import { useDeps } from './deps'
import { withDevState, type ScreenProps } from './devState'
import { dayAndClock, isOwnerUtterance } from './model'
import { useStack, type ConversationParams } from './nav'
import { CentredStatement } from './rows'
import { toTurn, turnWords } from './transcript'
import { WordSheetHost } from './wordSheet'

const MENU: readonly MenuItem[] = [
  { key: 'rename', label: 'Rename' },
  { key: 'delete', label: 'Delete' },
]
const MENU_HEIGHT = 2 * size.menuRow + 2 * size.menuInset

type Types = {
  turn: { readonly u: Utterance; readonly prev: string | undefined; readonly v: number }
}

function speakerKey(u: Utterance): string {
  return isOwnerUtterance(u) ? 'owner' : u.speaker
}

function ConversationScreen({ route }: ScreenProps<ConversationParams>) {
  const { core, history, settings, clipFiles, now } = useDeps()
  const navigation = useStack()
  const insets = useSafeAreaInsets()
  const params = route?.params
  const id = params?.conversationId ?? ''
  const version = useSyncExternalStore(history.subscribe, () => history.version)
  const mode = useSyncExternalStore(settings.subscribe, () => settings.get().readingAid)
  const names = useSyncExternalStore(settings.subscribe, () => settings.get().speakerNames)
  const detail = useMemo(() => history.conversation(id), [history, id, version])

  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [sheet, setSheet] = useState<{ word: LineWord; line: TranscriptLineData } | null>(null)
  const root = useRef<ViewRef | null>(null)
  const [menuBottom, setMenuBottom] = useState(0)

  // Turns are built on bind and cached; the cache knows which words each turn shows.
  const cache = useRef(new Map<string, { turn: TranscriptLineData; words: Set<string>; v: number }>())
  /** Per-utterance bumps (word-state changes) plus a generation for changes that touch every turn. */
  const versions = useRef(new Map<string, number>())
  const generation = useRef(0)
  const [source] = useState(() =>
    createListDataSource<Types>({
      isContentEqualByType: { turn: (a, b) => a.data.u === b.data.u && a.data.v === b.data.v && a.data.prev === b.data.prev },
    }),
  )

  const items = useCallback(
    (utterances: readonly Utterance[]) =>
      utterances.map((u, i) => ({
        type: 'turn' as const,
        key: u.id,
        data: { u, prev: i === 0 ? undefined : speakerKey(utterances[i - 1]!), v: generation.current * 1_000_000 + (versions.current.get(u.id) ?? 0) },
      })),
    [],
  )

  // New lines, the reading-aid mode or a speaker's name change how every turn draws: drop the cache and
  // rebind. A rename changes only the title and leaves the rows alone.
  const lines = detail?.conversation.utteranceIds.join('\n') ?? ''
  const detailRef = useRef(detail)
  detailRef.current = detail
  useEffect(() => {
    cache.current.clear()
    generation.current++
    const current = detailRef.current
    if (current !== undefined) source.replaceData(items(current.utterances))
  }, [lines, mode, names, items, source])

  // A word changed state: rebuild only the turns that show it.
  useEffect(
    () =>
      core.onWordStateChange((changes) => {
        const current = detailRef.current
        if (current === undefined) return
        const changed = new Set(changes.map((c) => c.word))
        let touched = false
        for (const [uid, entry] of cache.current) {
          if (![...changed].some((w) => entry.words.has(w))) continue
          cache.current.delete(uid)
          versions.current.set(uid, (versions.current.get(uid) ?? 0) + 1)
          touched = true
        }
        if (touched) source.replaceData(items(current.utterances))
      }),
    [core, items, source],
  )

  const onWordPress = useCallback((word: LineWord, line: TranscriptLineData) => setSheet({ word, line }), [])
  const onWordLongPress = useCallback(
    (word: LineWord) => {
      if (word.state !== null && word.state !== 'known') core.markKnown(word.text)
    },
    [core],
  )
  const latest = useRef({ mode, names, onWordPress, onWordLongPress })
  latest.current = { mode, names, onWordPress, onWordLongPress }

  const renderers = useMemo<ListRenderers<Types>>(
    () => ({
      turn: ({ item }) => {
        const { u, prev, v } = item.data
        const l = latest.current
        let entry = cache.current.get(u.id)
        if (entry === undefined || entry.v !== v) {
          const turn = toTurn(u, prev, core.view, l.names)
          entry = { turn, words: turnWords(turn), v }
          cache.current.set(u.id, entry)
        }
        return (
          <View layout={{ paddingHorizontal: space.margin }}>
            <TranscriptTurn line={entry.turn} mode={l.mode} onWordPress={l.onWordPress} onWordLongPress={l.onWordLongPress} />
          </View>
        )
      },
    }),
    [core],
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
      <View layout={{ flex: 1, paddingBottom: insets.bottom }} style={{ background: color.page }}>
        <HeaderRow title="" onBack={() => navigation.goBack()} />
        <CentredStatement text="This conversation was deleted" />
      </View>
    )
  }

  const focus = params?.focusUtteranceId
  return (
    <View ref={root} layout={{ flex: 1 }} style={{ background: color.page }}>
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
            <View layout={{ height: size.field.focusedHairline }} style={{ background: color.ink }} />
          </View>
        ) : undefined}
      </HeaderRow>
      <List
        dataSource={source}
        renderers={renderers}
        anchorItem={focus !== undefined ? { type: 'turn', key: focus, alignment: 0 } : undefined}
        estimatedItemSize={160}
        contentPadding={{ top: space.s8, bottom: insets.bottom + space.s16 }}
        layout={{ flex: 1 }}
      />
      <Menu
        visible={menuOpen}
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
          const clips = detail.utterances.flatMap((u) => (u.audioPath ? [u.audioPath] : []))
          history.remove(id)
          void clipFiles.remove(clips)
          navigation.goBack()
        }}
      />
      <WordSheetHost visible={sheet !== null} word={sheet?.word ?? null} line={sheet?.line ?? null} onClose={() => setSheet(null)} />
    </View>
  )
}

export default withDevState(ConversationScreen)
