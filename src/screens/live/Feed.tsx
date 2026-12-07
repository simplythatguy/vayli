// The live transcript: a native List with one row per turn and the reply suggestion last.
// Feed changes are applied to the List's data source one row at a time, so a caption update rebinds
// only the row being spoken; this component itself does not re-render for captions.
//
// Calm transcript, sections 10 and 12:
// - Placement (12.4): while following, the newest chunk's top rests 272 above the bottom of the area and its said
//   line never moves. NitroUI's List anchors whole rows, so the newest row is bottom-anchored and the room under it
//   is computed from the newest chunk (its said lines, sound line, gloss): a lead line filling in moves only what is
//   above, and the said line wrapping grows down into the room.
// - The advance (12.5): when a chunk opens, the column steps up once, 280 ms (`chunkAdvance`).
// - The focus transcript: chunks before the focus take the "said" tone (one ink step down). The focus is the
//   newest chunk while someone speaks, the last roommate turn onward at a pause, and everything while scrolling.
// - Following stops when the owner drags back ("Latest" shows, live-12); the view returns to live by itself 3 s
//   after the scrolling stops if the newest turn is still on screen.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createListDataSource, List, View, type ListRenderers, type ScrollEvent, type ViewRef } from 'nitro-ui-renderer'
import type { FeedChange } from '../../app/liveFeed'
import type { LiveSession, SuggestionData } from '../../app/liveSession'
import { chunkLine, gloss, size, soundLine, space, transcript, type ReadingAid } from '../../theme/tokens'
import {
  chunkAdvance,
  closePeek,
  DEFAULT_VIEW,
  MotionViewHost,
  onPeekChange,
  scaledType,
  SoftEdges,
  TranscriptTurn,
  useSoftEdges,
  turnContentEqual,
  type LineWord,
  type MotionView,
  type TranscriptAck,
  type TranscriptLineData,
  type TranscriptView,
} from '../../ui'
import { restRoomFor } from './placement'
import { SuggestionRow } from './SuggestionRow'

interface Rows {
  turn: {
    readonly line: TranscriptLineData
    readonly mode: ReadingAid
    readonly said: number
    readonly last: boolean
    readonly renaming: boolean
    readonly view: TranscriptView
    readonly pressedWordId: string | undefined
  }
  suggestion: { readonly suggestion: SuggestionData; readonly mode: ReadingAid }
}

type Item = { type: 'turn'; key: string; data: Rows['turn'] } | { type: 'suggestion'; key: string; data: Rows['suggestion'] }

export interface FeedProps {
  readonly session: LiveSession
  readonly mode: ReadingAid
  /** Where the focus is (10.8): the newest chunk while someone speaks, the last roommate turn at a pause, all while scrolling. */
  readonly focus: Focus
  readonly following: boolean
  readonly onWordPress: (word: LineWord, line: TranscriptLineData) => void
  /** Tapping a turn's English opens the whole sentence. */
  readonly onSentencePress: (line: TranscriptLineData) => void
  /** While set, this turn is kept in view near the top (the word sheet is up over the feed). */
  readonly focusTurnId?: string
  /** Development (fixtures): hold this word. */
  readonly holdWord?: string
  readonly onSuggestionWordPress: (word: LineWord, suggestion: SuggestionData) => void
  /** The owner dragged back through the transcript. */
  readonly onScrolledBack: () => void
  /** 3 s after the owner stopped scrolling with the newest turn still on screen: follow again (10.8). */
  readonly onReturnToLive?: () => void
  /** Whether the feed has any row (the "Listening" placeholder shows when it has none). */
  readonly onEmptyChange: (empty: boolean) => void
  /** Tapping a roommate's speaker name starts renaming them (14.2). */
  readonly onSpeakerPress?: (line: TranscriptLineData) => void
  /** The turn whose speaker name is being edited, and the field drawn in its place. */
  readonly renaming?: { readonly lineId: string; readonly editor: ReactNode }
  /** Quick view (14): which layers show. A shared object (`transcriptView`). */
  readonly view?: TranscriptView
  /** The word whose sheet is open: its underline stays while the sheet is up (13.3). */
  readonly pressedWordId?: string
  /** Tapping an acknowledgement (11.11). */
  readonly onAckPress?: (ack: TranscriptAck, line: TranscriptLineData) => void
  /** Chunks opened since the owner scrolled back ("Latest" reads "4 new", 12.7). */
  readonly onNewChunks?: (count: number) => void
}

export type Focus = 'speaking' | 'pause' | 'all'

/** How many of turn `index`'s first chunks are said (one ink step down) for `focus`. */
export function saidChunks(lines: readonly TranscriptLineData[], index: number, focus: Focus): number {
  if (focus === 'all' || (transcript.said.step as number) === 0) return 0
  const last = lines.length - 1
  if (focus === 'speaking') {
    if (index < last) return Number.POSITIVE_INFINITY
    return Math.max(0, (lines[index]!.chunks?.length ?? 1) - 1)
  }
  // At a pause: the last roommate turn and everything after it are in focus.
  let from = last
  while (from > 0 && lines[from]!.source !== 'roommate') from--
  return index < from ? Number.POSITIVE_INFINITY : 0
}

/** How long after a row changes the List may still correct its offset (ms), and the smallest real drag (pt). */
const SETTLE_MS = 400
const DRAG_BACK = 8

export const Feed = memo(function Feed(props: FeedProps) {
  const { session, mode, following } = props
  const latest = useRef(props)
  latest.current = props

  const [source] = useState(() =>
    createListDataSource<Rows>({
      isContentEqualByType: {
        turn: (a, b) =>
          a.data.mode === b.data.mode &&
          a.data.said === b.data.said &&
          a.data.last === b.data.last &&
          a.data.renaming === b.data.renaming &&
          a.data.view === b.data.view &&
          a.data.pressedWordId === b.data.pressedWordId &&
          turnContentEqual(a.data.line, b.data.line),
        suggestion: (a, b) => a.data.suggestion === b.data.suggestion && a.data.mode === b.data.mode,
      },
    }),
  )
  const modeRef = useRef(mode)
  const focusRef = useRef(props.focus)
  /** When a row last changed (performance.now()), for telling the List's own offset corrections from drags. */
  const lastChange = useRef(0)
  const viewRef = useRef(props.view ?? DEFAULT_VIEW)
  const pressedRef = useRef(props.pressedWordId)
  const renamingId = useRef<string | undefined>(props.renaming?.lineId)
  renamingId.current = props.renaming?.lineId
  const turnItem = useCallback(
    (line: TranscriptLineData, mode: ReadingAid, last: boolean): Item => {
      const lines = session.feed.getLines()
      const index = lines.findIndex((l) => l.id === line.id)
      return {
        type: 'turn',
        key: line.id,
        data: {
          line,
          mode,
          said: index < 0 ? 0 : saidChunks(lines, index, focusRef.current),
          last,
          renaming: renamingId.current === line.id,
          view: viewRef.current,
          pressedWordId: pressedRef.current !== undefined && line.words.some((w) => w.id === pressedRef.current) ? pressedRef.current : undefined,
        },
      }
    },
    [],
  )
  /** Rebind the turns whose said count changed (a new chunk, a new turn, a new focus): only those rows. */
  const refreshSaid = useCallback(() => {
    const lines = session.feed.getLines()
    for (let i = 0; i < source.itemCount && i < lines.length; i++) {
      const item = source.getItem(i)
      if (item.type !== 'turn') continue
      const said = saidChunks(lines, i, focusRef.current)
      if (item.data.said !== said) source.updateItem(i, { ...item, data: { ...item.data, said } })
    }
  }, [session, source])

  // Placement (12.4) and the advance (12.5). The room under the newest row follows the newest chunk; a chunk opening
  // while following arms the one glide, which the scroll event carrying the jump plays.
  const box = useRef<ViewRef | null>(null)
  const column = useRef<MotionView | null>(null)
  const [restRoom, setRestRoom] = useState<number>(space.s16)
  const newestKey = useRef<string | undefined>(undefined)
  const advanceArmed = useRef(0)
  const newCount = useRef(0)
  const place = useCallback(() => {
    const lines = session.feed.getLines()
    const tail = lines[lines.length - 1]
    const count = source.itemCount
    const suggestionLast = count > 0 && source.getItem(count - 1).type === 'suggestion'
    const width = (box.current?.getFrame().width ?? 390) - 2 * space.margin
    // Something after the newest chunk (the reply suggestion) is shown whole: the column moves up just enough.
    const room = suggestionLast ? space.s16 : restRoomFor(tail, viewRef.current, width)
    setRestRoom((current) => (current === room ? current : room))
    const key = tail === undefined ? undefined : `${tail.id}#${tail.chunks?.[tail.chunks.length - 1]?.id ?? ''}`
    if (key !== newestKey.current) {
      if (newestKey.current !== undefined && key !== undefined) {
        if (latest.current.following) advanceArmed.current = performance.now()
        else {
          newCount.current += 1
          latest.current.onNewChunks?.(newCount.current)
        }
      }
      newestKey.current = key
    }
  }, [session, source])

  const [anchorKey, setAnchorKey] = useState<{ type: 'turn' | 'suggestion'; key: string } | undefined>(undefined)

  // Load what the session already holds, then follow its changes.
  useEffect(() => {
    const items = (): Item[] => {
      const lines = session.feed.getLines()
      const out: Item[] = lines.map((line, i) => turnItem(line, modeRef.current, i === lines.length - 1))
      const suggestion = session.suggestion.get()
      if (suggestion !== undefined) out.push({ type: 'suggestion', key: suggestion.id, data: { suggestion, mode: modeRef.current } })
      return out
    }
    const anchorLast = () => {
      const count = source.itemCount
      if (count === 0) {
        setAnchorKey(undefined)
        return
      }
      const last = source.getItem(count - 1)
      setAnchorKey((current) => (current?.key === last.key ? current : { type: last.type, key: last.key }))
    }
    const reportEmpty = () => latest.current.onEmptyChange(source.itemCount === 0)

    lastChange.current = performance.now()
    source.replaceData(items())
    anchorLast()
    reportEmpty()
    place()

    const apply = (changes: readonly FeedChange[]) => {
      lastChange.current = performance.now()
      for (const change of changes) {
        if (change.kind === 'update') {
          const lastTurn = change.index === session.feed.size - 1
          source.updateItem(change.index, turnItem(change.line, modeRef.current, lastTurn))
        } else if (change.kind === 'insert') {
          // The previous last turn now has a turn after it.
          if (change.index > 0) {
            const before = source.getItem(change.index - 1)
            if (before.type === 'turn' && before.data.last) source.updateItem(change.index - 1, turnItem(before.data.line, modeRef.current, false))
          }
          source.insertItem(change.index, turnItem(change.line, modeRef.current, true))
          anchorLast()
        } else {
          source.removeItem(change.index)
        }
      }
      // A new chunk or turn moves the focus: earlier chunks take the said tone.
      const lines = session.feed.getLines()
      const tail = lines[lines.length - 1]
      const shape = `${lines.length}|${tail?.chunks?.length ?? 0}`
      if (shape !== lastShape) {
        lastShape = shape
        refreshSaid()
      }
      reportEmpty()
      place()
    }
    let lastShape = ''
    const stopFeed = session.feed.subscribe(apply)

    const stopSuggestion = session.suggestion.subscribe(() => {
      lastChange.current = performance.now()
      const count = source.itemCount
      const tail = count > 0 ? source.getItem(count - 1) : undefined
      if (tail?.type === 'suggestion') source.removeItem(count - 1)
      const suggestion = session.suggestion.get()
      if (suggestion !== undefined) source.insertItem(source.itemCount, { type: 'suggestion', key: suggestion.id, data: { suggestion, mode: modeRef.current } })
      anchorLast()
      reportEmpty()
      place()
    })
    return () => {
      stopFeed()
      stopSuggestion()
    }
  }, [session, source, turnItem, refreshSaid, place])

  // The focus moved (speaking, a pause, scrolling): rebind the rows whose tone changes.
  useEffect(() => {
    if (focusRef.current === props.focus) return
    focusRef.current = props.focus
    refreshSaid()
  }, [props.focus, refreshSaid])

  // Starting or ending a rename rebinds only the turns it touches.
  const renamingLine = props.renaming?.lineId
  useEffect(() => {
    for (let i = 0; i < source.itemCount; i++) {
      const item = source.getItem(i)
      if (item.type !== 'turn') continue
      const renaming = item.data.line.id === renamingLine
      if (item.data.renaming !== renaming) source.updateItem(i, { ...item, data: { ...item.data, renaming } })
    }
  }, [renamingLine, source])

  // A new spelling (it shows in peeks and glosses) rebinds every row once.
  useEffect(() => {
    if (modeRef.current === mode) return
    modeRef.current = mode
    lastChange.current = performance.now()
    const items: Item[] = []
    for (let i = 0; i < source.itemCount; i++) {
      const item = source.getItem(i)
      items.push(item.type === 'turn' ? { ...item, data: { ...item.data, mode } } : { ...item, data: { ...item.data, mode } })
    }
    source.replaceData(items)
  }, [mode, source])

  const onWordPress = useCallback((word: LineWord, line: TranscriptLineData) => latest.current.onWordPress(word, line), [])
  const onSentencePress = useCallback((line: TranscriptLineData) => latest.current.onSentencePress(line), [])
  const onSuggestionWord = useCallback((word: LineWord, suggestion: SuggestionData) => latest.current.onSuggestionWordPress(word, suggestion), [])
  const onSpeakerPress = useCallback((line: TranscriptLineData) => latest.current.onSpeakerPress?.(line), [])
  const onAckPress = useCallback((ack: TranscriptAck, line: TranscriptLineData) => latest.current.onAckPress?.(ack, line), [])

  const renderers = useMemo<ListRenderers<Rows>>(
    () => ({
      turn: ({ item }) => (
        <TranscriptTurn
          line={item.data.line}
          mode={item.data.mode}
          onWordPress={onWordPress}
          onSentencePress={onSentencePress}
          saidChunks={item.data.said}
          view={item.data.view}
          {...(item.data.pressedWordId === undefined ? {} : { pressedWordId: item.data.pressedWordId })}
          onAckPress={onAckPress}
          {...(latest.current.holdWord === undefined ? {} : { holdWord: latest.current.holdWord })}
          spacing={item.data.last ? 0 : size.turnGap}
          {...(item.data.line.source === 'roommate' ? { onSpeakerPress } : {})}
          {...(item.data.renaming ? { speakerEditor: latest.current.renaming?.editor } : {})}
        />
      ),
      suggestion: ({ item }) => <SuggestionRow suggestion={item.data.suggestion} mode={item.data.mode} onWordPress={onSuggestionWord} />,
    }),
    [onWordPress, onSentencePress, onSuggestionWord, onSpeakerPress, onAckPress],
  )

  // A drag back (the offset falls) stops following. Growth while following only raises the offset, but the
  // List also corrects the offset by itself while it measures new rows (an estimated height replaced by the
  // real one), which can lower it. So a fall counts only when no row changed in the last moment and it is
  // larger than such a correction.
  const lastY = useRef(0)
  const followY = useRef(0)
  const returnTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => {
    if (returnTimer.current !== undefined) clearTimeout(returnTimer.current)
  }, [])
  const edges = useSoftEdges()
  // A peek opening or closing grows or shrinks its row by the band, and the List moves the offset by as much:
  // that is layout, not the owner scrolling, so it neither closes the peek nor stops following.
  useEffect(() => onPeekChange(() => {
    lastChange.current = performance.now()
  }), [])
  const onScroll = useCallback((event: ScrollEvent) => {
    const y = event.contentOffset.y
    // A chunk just opened: this scroll is the List's jump to the new placement. Play it as one calm step.
    if (advanceArmed.current > 0) {
      if (performance.now() - advanceArmed.current > 400) advanceArmed.current = 0
      else if (y > lastY.current + 0.5 && latest.current.following) {
        advanceArmed.current = 0
        chunkAdvance(column.current, y - lastY.current)
      }
    }
    const settling = performance.now() - lastChange.current < SETTLE_MS
    if (!settling && y < lastY.current - DRAG_BACK && latest.current.following) latest.current.onScrolledBack()
    // Where the view sits while following: the newest turn is on screen while the offset is within about half a
    // viewport of it. 3 s after the last scroll there, the view goes back to live by itself.
    if (latest.current.following) followY.current = y
    if (returnTimer.current !== undefined) clearTimeout(returnTimer.current)
    returnTimer.current = undefined
    if (!latest.current.following) {
      const viewport = box.current?.getFrame().height ?? 600
      if (y >= followY.current - viewport * 0.5) {
        returnTimer.current = setTimeout(() => {
          returnTimer.current = undefined
          if (!latest.current.following) latest.current.onReturnToLive?.()
        }, transcript.returnAfter * 1000)
      }
    }
    // A scroll closes a held word's peek (not the List's own corrections while rows settle).
    if (!settling && Math.abs(y - lastY.current) > DRAG_BACK) closePeek()
    lastY.current = y
    edges.onScroll(event)
  }, [edges])

  // Content below the viewport exactly when the owner has scrolled back: the bottom edge softens then.
  useEffect(() => edges.setBottom(!following), [edges, following])

  // Following again: the count of new chunks starts over.
  useEffect(() => {
    if (!following) return
    newCount.current = 0
    latest.current.onNewChunks?.(0)
  }, [following])

  // Quick view or the pressed word changed: rebind the rows whose data differ (each closed chunk re-renders once).
  const view = props.view ?? DEFAULT_VIEW
  const pressedWordId = props.pressedWordId
  useEffect(() => {
    if (viewRef.current === view && pressedRef.current === pressedWordId) return
    viewRef.current = view
    pressedRef.current = pressedWordId
    lastChange.current = performance.now()
    for (let i = 0; i < source.itemCount; i++) {
      const item = source.getItem(i)
      if (item.type !== 'turn') continue
      const pressed = pressedWordId !== undefined && item.data.line.words.some((w) => w.id === pressedWordId) ? pressedWordId : undefined
      if (item.data.view !== view || item.data.pressedWordId !== pressed) source.updateItem(i, { ...item, data: { ...item.data, view, pressedWordId: pressed } })
    }
    place()
  }, [view, pressedWordId, source, place])

  // A word sheet over the feed keeps the tapped turn near the top, above the sheet (14.3); otherwise the newest
  // row stays at the bottom while following.
  const focus = props.focusTurnId
  const anchorItem =
    focus !== undefined
      ? { type: 'turn' as const, key: focus, alignment: 0 }
      : following && anchorKey !== undefined
        ? { type: anchorKey.type, key: anchorKey.key, alignment: 1 }
        : undefined

  return (
    <View ref={box} layout={{ flex: 1 }}>
      <SoftEdges edges={edges} layout={{ flex: 1 }}>
        <MotionViewHost ref={column} layout={{ flex: 1 }}>
          <List
            dataSource={source}
            renderers={renderers}
            layout={{ flex: 1 }}
            estimatedItemSize={120}
            showsVerticalScrollIndicator={false}
            contentPadding={{ top: space.s8, bottom: restRoom, left: space.margin, right: space.margin }}
            onScroll={onScroll}
            {...(anchorItem === undefined ? {} : { anchorItem })}
          />
        </MotionViewHost>
      </SoftEdges>
    </View>
  )
})
