// History (history-01 by day, history-03 search, history-04 empty).
//
// Major thing: the conversations, newest day first. The list is a native `List`; days are read from the
// log one at a time as the owner scrolls (DAYS_PAGE rows ahead), so a year of history costs the same to
// open as a week. Search replaces the header with a field and pages its scan one frame at a time.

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
} from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { a11yProps, HeaderRow, Icon, SoftEdges, TextButton, useSoftEdges } from '../../ui'
import { en, size, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { ConfirmSheet } from './ConfirmSheet'
import { useDeps, type DataDeps } from './deps'
import { devStateOf, withDevState, type ScreenProps } from './devState'
import { dayAndClock, dayRows, type ConversationRowData, type HistoryListRow } from './model'
import { useStack } from './nav'
import { CenteredHeader, CentredStatement, ConversationRow, DayHeader, SearchHitRow } from './rows'
import { emphasisSegments, searchHistory, wordStarts, type SearchHit, type Segment } from './search'

/** Rows loaded ahead of what is on screen. */
const PAGE_ROWS = 24
const DAY_ROW_ESTIMATE = 48
const CONVERSATION_ROW_ESTIMATE = size.rowTwo + space.s16
/** Load the next page when the owner is this close to the end of what is loaded. */
const LOAD_AHEAD = 1200
const SEARCH_DEBOUNCE_MS = 150
/** Budget for one frame of the search scan. */
const SCAN_BUDGET_MS = 6
/** The live screen logs a line when it is final; History catches up this long after the last one. */
const LIVE_REFRESH_MS = 1500

type ListTypes = {
  day: { readonly label: string; readonly first: boolean }
  conversation: ConversationRowData
}

function sameRow(a: ConversationRowData, b: ConversationRowData): boolean {
  return a.time === b.time && a.title === b.title && a.subtitle === b.subtitle && a.titleIsChinese === b.titleIsChinese
}

/** Loads days into list rows on demand. */
function useHistoryRows(deps: DataDeps) {
  const { history, settings, now } = deps
  const version = useSyncExternalStore(history.subscribe, () => history.version)
  const names = useSyncExternalStore(settings.subscribe, () => settings.get().speakerNames)
  const [source] = useState(() =>
    createListDataSource<ListTypes>({
      isContentEqualByType: {
        day: (a, b) => a.data.label === b.data.label && a.data.first === b.data.first,
        conversation: (a, b) => sameRow(a.data, b.data),
      },
    }),
  )
  const state = useRef({ days: [] as string[], next: 0, rows: [] as HistoryListRow[], estimate: 0 })
  const [status, setStatus] = useState<'loading' | 'empty' | 'ready'>('loading')

  const loadMore = useCallback(
    (target: number) => {
      const s = state.current
      const titles = history.titles()
      let added = false
      while (s.rows.length < target && s.next < s.days.length) {
        // Read, then advance, as two statements: the bundle's compiler read `s.days[s.next++]` after the
        // increment on the simulator, which skipped the newest day (seen 2026-12-07).
        const day = s.days[s.next]!
        s.next += 1
        const rows = dayRows(day, history.conversationsOn(day), names, titles, now(), s.rows.length === 0)
        for (const row of rows) {
          s.rows.push(row)
          s.estimate += row.type === 'day' ? DAY_ROW_ESTIMATE : CONVERSATION_ROW_ESTIMATE
        }
        added = added || rows.length > 0
      }
      if (added) source.replaceData(s.rows)
      const empty = s.rows.length === 0 && s.next >= s.days.length
      setStatus(empty ? 'empty' : s.rows.length > 0 ? 'ready' : 'loading')
    },
    [history, names, now, source],
  )

  // Rebuild from the top when anything visible changes (rename, delete, new lines, a speaker renamed),
  // keeping as many rows as were loaded.
  useEffect(() => {
    const s = state.current
    const keep = Math.max(PAGE_ROWS, s.rows.length)
    s.days = history.days()
    s.next = 0
    s.rows = []
    s.estimate = 0
    loadMore(keep)
    if (s.rows.length === 0) source.replaceData([])
  }, [version, names, history, loadMore, source])

  const onScroll = useCallback(
    (offsetY: number) => {
      const s = state.current
      if (s.next < s.days.length && offsetY + LOAD_AHEAD > s.estimate - LOAD_AHEAD) loadMore(s.rows.length + PAGE_ROWS)
    },
    [loadMore],
  )
  return { source, status, onScroll }
}

/** Keeps History in step with the live screen: when a line is final, re-read today after a pause. */
function useLiveRefresh(deps: DataDeps) {
  const { engine, history } = deps
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = engine.subscribe((event) => {
      if (event.type !== 'transcript' || !event.event.isFinal) return
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => history.refresh(), LIVE_REFRESH_MS)
    })
    return () => {
      stop()
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [engine, history])
}

function HistoryScreen({ route }: ScreenProps) {
  const c = useColors()
  const deps = useDeps()
  const devState = devStateOf(route)
  const navigation = useStack()
  const insets = useSafeAreaInsets()
  const [searching, setSearching] = useState(devState === 'search' || devState === 'searchNoResults')
  const [deleting, setDeleting] = useState<string | null>(null)
  const { source, status, onScroll } = useHistoryRows(deps)
  // Rows scrolled past the top fade into the page (the kit's soft edges). NitroUI's List reports no content
  // height, so the bottom edge cannot know when rows lie below; it stays off.
  const edges = useSoftEdges()
  useLiveRefresh(deps)

  const open = useCallback(
    (conversationId: string, focusUtteranceId?: string) =>
      navigation.push('Conversation', { conversationId, focusUtteranceId, devState }),
    [navigation, devState],
  )
  const openRef = useRef(open)
  openRef.current = open

  const renderers = useMemo<ListRenderers<ListTypes>>(
    () => ({
      day: ({ item }) => <DayHeader label={item.data.label} first={item.data.first} />,
      conversation: ({ item }) => (
        <ConversationRow row={item.data} onOpen={(id) => openRef.current(id)} onLongPress={(id) => setDeleting(id)} />
      ),
    }),
    [],
  )

  const goBack = useCallback(() => navigation.goBack(), [navigation])

  if (searching) {
    return (
      <View layout={{ flex: 1 }} style={{ background: c.page }}>
        <HistorySearch
          deps={deps}
          initialQuery={devState === 'search' ? '牛奶' : devState === 'searchNoResults' ? '饺子' : ''}
          onCancel={() => setSearching(false)}
          onOpen={open}
        />
      </View>
    )
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: c.page }}>
      {status === 'empty' ? (
        <>
          <CenteredHeader title="History" onBack={goBack} />
          <View layout={{ flex: 1, paddingBottom: insets.bottom }}>
            <CentredStatement text="No conversations yet" />
          </View>
        </>
      ) : (
        <>
          <HeaderRow
            title="History"
            onBack={goBack}
            trailing={{ icon: 'search', label: 'Search', onPress: () => setSearching(true) }}
          />
          <SoftEdges edges={edges} layout={{ flex: 1 }}>
          <View layout={{ flex: 1 }}>
            <List
              dataSource={source}
              renderers={renderers}
              estimatedItemSize={CONVERSATION_ROW_ESTIMATE}
              contentPadding={{ bottom: insets.bottom + space.s16 }}
              onScroll={(event) => {
                edges.onScroll(event)
                onScroll(event.contentOffset.y)
              }}
              layout={{ flex: 1 }}
            />
          </View>
          </SoftEdges>
        </>
      )}
      <ConfirmSheet
        visible={deleting !== null}
        title="Delete this conversation?"
        message="Its lines and clips will be deleted. This can't be undone."
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting === null) return
          void deps.clipFiles.remove(deps.history.remove(deleting))
        }}
      />
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// Search (history-03)

/** Results only: no count above them, the lines show it (calm-transcript.md section 6). */
type SearchTypes = {
  hit: { readonly hit: SearchHit; readonly label: string }
}

function segmentsFor(hit: SearchHit, split: DataDeps['core']['split']): { chinese: Segment[]; english: Segment[] } {
  const zhRanges = hit.matchIn === 'zh' ? hit.ranges : []
  const enRanges = hit.matchIn === 'en' ? hit.ranges : []
  return {
    chinese: emphasisSegments(hit.chinese, zhRanges, split(hit.chinese).map((t) => t.start)),
    english: emphasisSegments(hit.english, enRanges, wordStarts(hit.english)),
  }
}

function HistorySearch({
  deps,
  initialQuery,
  onCancel,
  onOpen,
}: {
  readonly deps: DataDeps
  readonly initialQuery: string
  readonly onCancel: () => void
  readonly onOpen: (conversationId: string, focusUtteranceId: string) => void
}) {
  const c = useColors()
  const { core, history, now } = deps
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  const edges = useSoftEdges()
  const input = useRef<TextInputRef | null>(null)
  const [query, setQuery] = useState(initialQuery)
  const [result, setResult] = useState<{ query: string; count: number; done: boolean }>({ query: '', count: 0, done: true })
  const [source] = useState(() =>
    createListDataSource<SearchTypes>({
      isContentEqualByType: {
        hit: (a, b) => a.data.hit === b.data.hit && a.data.label === b.data.label,
      },
    }),
  )

  useEffect(() => {
    input.current?.focus()
  }, [])

  // Run the search: debounce typing, then pull the generator within a small budget per frame.
  useEffect(() => {
    const q = query.trim()
    if (q.length === 0) {
      source.replaceData([])
      setResult({ query: '', count: 0, done: true })
      return
    }
    let cancelled = false
    let frame: number | undefined
    const hits: SearchHit[] = []
    const steps = searchHistory(q, { log: core.log, split: core.split, heardWordsBySound: core.heardWordsBySound })
    const publish = (done: boolean) => {
      const time = now()
      source.replaceData(hits.map((hit) => ({ type: 'hit' as const, key: hit.utteranceId, data: { hit, label: dayAndClock(hit.day, hit.time, time) } })))
      setResult({ query: q, count: hits.length, done })
    }
    const pump = () => {
      if (cancelled) return
      const started = performance.now()
      let done = false
      let grew = false
      while (performance.now() - started < SCAN_BUDGET_MS) {
        const step = steps.next()
        if (step.done === true) {
          done = true
          break
        }
        if (step.value.length > 0) {
          hits.push(...step.value)
          grew = true
        }
      }
      if (grew || done) publish(done)
      if (!done) frame = requestAnimationFrame(pump)
    }
    const timer = setTimeout(pump, SEARCH_DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [query, core, history, now, source])

  const openRef = useRef(onOpen)
  openRef.current = onOpen
  const renderers = useMemo<ListRenderers<SearchTypes>>(
    () => ({
      hit: ({ item }) => {
        const { hit } = item.data
        const { chinese, english } = segmentsFor(hit, core.split)
        return (
          <SearchHitRow
            id={hit.utteranceId}
            label={item.data.label}
            chinese={chinese}
            english={english}
            onOpen={() => {
              const conversation = history.conversationOf({ id: hit.utteranceId, time: hit.time }, hit.day)
              if (conversation !== undefined) openRef.current(conversation.id, hit.utteranceId)
            }}
          />
        )
      },
    }),
    [core, history],
  )

  const noResults = result.done && result.query.length > 0 && result.count === 0
  return (
    <View layout={{ flex: 1 }}>
      <View
        layout={{
          paddingTop: insets.top,
          height: size.headerHeight + insets.top,
          paddingLeft: space.margin,
          paddingRight: space.s8,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s16,
        }}
      >
        <View layout={{ flex: 1 }}>
          <View layout={{ height: size.field.height - size.field.focusedHairline, flexDirection: 'row', alignItems: 'center', gap: space.s12 }}>
            <Icon name="search" size={size.iconSmall} color={c.ink} />
            <TextInput
              ref={input}
              defaultValue={initialQuery}
              placeholder="Search"
              layout={{ flex: 1, height: size.field.height - size.field.focusedHairline }}
              onTextChanged={(change) => setQuery(change.text)}
              {...a11yProps({ label: 'Search history', role: 'search' })}
            />
          </View>
          <View layout={{ height: size.field.focusedHairline }} style={{ background: c.ink }} />
        </View>
        <TextButton label="Cancel" onPress={onCancel} />
      </View>
      {noResults ? (
        // Centred between the field row and the keyboard (the inset is what it covers of the safe area).
        <View layout={{ flex: 1, paddingBottom: insets.bottom + keyboard }}>
          <CentredStatement text={`No lines with ${result.query}`} type={en.translation} />
        </View>
      ) : (
        <SoftEdges edges={edges} layout={{ flex: 1 }}>
        <List
          dataSource={source}
          renderers={renderers}
          onScroll={edges.onScroll}
          estimatedItemSize={96}
          contentPadding={{ bottom: insets.bottom + keyboard + space.s16 }}
          layout={{ flex: 1 }}
        />
        </SoftEdges>
      )}
    </View>
  )
}

export default withDevState(HistoryScreen)
