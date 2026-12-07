// The live transcript: a native List with one row per turn and the reply suggestion last.
// Feed changes are applied to the List's data source one row at a time, so a caption update rebinds
// only the row being spoken; this component itself does not re-render for captions.
//
// Following: the list keeps the newest row aligned to its bottom edge (anchorItem) until the owner
// drags back; then following stops and the "Latest" control shows until tapped (live-12).
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createListDataSource, List, View, type ListRenderers, type ScrollEvent, type ViewRef } from 'nitro-ui-renderer'
import type { FeedChange } from '../../app/liveFeed'
import type { LiveSession, SuggestionData } from '../../app/liveSession'
import { size, space, transcript, type ReadingAid } from '../../theme/tokens'
import { closePeek, SoftEdges, TranscriptTurn, useSoftEdges, turnContentEqual, type LineWord, type TranscriptLineData, type TranscriptScale } from '../../ui'
import { SuggestionRow } from './SuggestionRow'

interface Rows {
  turn: { readonly line: TranscriptLineData; readonly mode: ReadingAid; readonly scale: TranscriptScale; readonly last: boolean; readonly renaming: boolean }
  suggestion: { readonly suggestion: SuggestionData; readonly mode: ReadingAid; readonly scale: TranscriptScale }
}

type Item = { type: 'turn'; key: string; data: Rows['turn'] } | { type: 'suggestion'; key: string; data: Rows['suggestion'] }

export interface FeedProps {
  readonly session: LiveSession
  readonly mode: ReadingAid
  /** Hand-held or table size (the phone lying flat), switched by Live at a pause. */
  readonly scale: TranscriptScale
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
  /** Whether the feed has any row (the "Listening" placeholder shows when it has none). */
  readonly onEmptyChange: (empty: boolean) => void
  /** Tapping a roommate's speaker name starts renaming them (14.2). */
  readonly onSpeakerPress?: (line: TranscriptLineData) => void
  /** The turn whose speaker name is being edited, and the field drawn in its place. */
  readonly renaming?: { readonly lineId: string; readonly editor: ReactNode }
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
          a.data.scale === b.data.scale &&
          a.data.last === b.data.last &&
          a.data.renaming === b.data.renaming &&
          turnContentEqual(a.data.line, b.data.line),
        suggestion: (a, b) => a.data.suggestion === b.data.suggestion && a.data.mode === b.data.mode && a.data.scale === b.data.scale,
      },
    }),
  )
  const modeRef = useRef(mode)
  const scaleRef = useRef(props.scale)
  /** When a row last changed (performance.now()), for telling the List's own offset corrections from drags. */
  const lastChange = useRef(0)
  const renamingId = useRef<string | undefined>(props.renaming?.lineId)
  renamingId.current = props.renaming?.lineId
  const turnItem = useCallback(
    (line: TranscriptLineData, mode: ReadingAid, last: boolean): Item => ({
      type: 'turn',
      key: line.id,
      data: { line, mode, scale: scaleRef.current, last, renaming: renamingId.current === line.id },
    }),
    [],
  )
  const [anchorKey, setAnchorKey] = useState<{ type: 'turn' | 'suggestion'; key: string } | undefined>(undefined)

  // Load what the session already holds, then follow its changes.
  useEffect(() => {
    const items = (): Item[] => {
      const lines = session.feed.getLines()
      const out: Item[] = lines.map((line, i) => turnItem(line, modeRef.current, i === lines.length - 1))
      const suggestion = session.suggestion.get()
      if (suggestion !== undefined) out.push({ type: 'suggestion', key: suggestion.id, data: { suggestion, mode: modeRef.current, scale: scaleRef.current } })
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
      reportEmpty()
    }
    const stopFeed = session.feed.subscribe(apply)

    const stopSuggestion = session.suggestion.subscribe(() => {
      lastChange.current = performance.now()
      const count = source.itemCount
      const tail = count > 0 ? source.getItem(count - 1) : undefined
      if (tail?.type === 'suggestion') source.removeItem(count - 1)
      const suggestion = session.suggestion.get()
      if (suggestion !== undefined) source.insertItem(source.itemCount, { type: 'suggestion', key: suggestion.id, data: { suggestion, mode: modeRef.current, scale: scaleRef.current } })
      anchorLast()
      reportEmpty()
    })
    return () => {
      stopFeed()
      stopSuggestion()
    }
  }, [session, source, turnItem])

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

  // A new spelling (it shows in peeks and glosses) or the table size re-lays out every row once.
  const scale = props.scale
  useEffect(() => {
    if (modeRef.current === mode && scaleRef.current === scale) return
    modeRef.current = mode
    scaleRef.current = scale
    lastChange.current = performance.now()
    const items: Item[] = []
    for (let i = 0; i < source.itemCount; i++) {
      const item = source.getItem(i)
      items.push(item.type === 'turn' ? { ...item, data: { ...item.data, mode, scale } } : { ...item, data: { ...item.data, mode, scale } })
    }
    source.replaceData(items)
  }, [mode, scale, source])

  const onWordPress = useCallback((word: LineWord, line: TranscriptLineData) => latest.current.onWordPress(word, line), [])
  const onSentencePress = useCallback((line: TranscriptLineData) => latest.current.onSentencePress(line), [])
  const onSuggestionWord = useCallback((word: LineWord, suggestion: SuggestionData) => latest.current.onSuggestionWordPress(word, suggestion), [])
  const onSpeakerPress = useCallback((line: TranscriptLineData) => latest.current.onSpeakerPress?.(line), [])

  const renderers = useMemo<ListRenderers<Rows>>(
    () => ({
      turn: ({ item }) => (
        <TranscriptTurn
          line={item.data.line}
          mode={item.data.mode}
          onWordPress={onWordPress}
          onSentencePress={onSentencePress}
          scale={item.data.scale}
          {...(latest.current.holdWord === undefined ? {} : { holdWord: latest.current.holdWord })}
          spacing={item.data.last ? 0 : item.data.scale === 'table' ? size.turnGapTable : size.turnGap}
          {...(item.data.line.source === 'roommate' ? { onSpeakerPress } : {})}
          {...(item.data.renaming ? { speakerEditor: latest.current.renaming?.editor } : {})}
        />
      ),
      suggestion: ({ item }) => <SuggestionRow suggestion={item.data.suggestion} mode={item.data.mode} onWordPress={onSuggestionWord} />,
    }),
    [onWordPress, onSentencePress, onSuggestionWord, onSpeakerPress],
  )

  // A drag back (the offset falls) stops following. Growth while following only raises the offset, but the
  // List also corrects the offset by itself while it measures new rows (an estimated height replaced by the
  // real one), which can lower it. So a fall counts only when no row changed in the last moment and it is
  // larger than such a correction.
  const lastY = useRef(0)
  const edges = useSoftEdges()
  const onScroll = useCallback((event: ScrollEvent) => {
    const y = event.contentOffset.y
    const settling = performance.now() - lastChange.current < SETTLE_MS
    if (!settling && y < lastY.current - DRAG_BACK && latest.current.following) latest.current.onScrolledBack()
    // A scroll closes a held word's peek (not the List's own corrections while rows settle).
    if (!settling && Math.abs(y - lastY.current) > DRAG_BACK) closePeek()
    lastY.current = y
    edges.onScroll(event)
  }, [edges])

  // Content below the viewport exactly when the owner has scrolled back: the bottom edge softens then.
  useEffect(() => edges.setBottom(!following), [edges, following])

  // Where the newest chunk rests (`transcript.restAt`): below it the List keeps room so it can sit above the bottom.
  const box = useRef<ViewRef | null>(null)
  const [restRoom, setRestRoom] = useState(0)
  useLayoutEffect(() => {
    if (transcript.restAt >= 1) return
    const height = box.current?.getFrame().height ?? 0
    setRestRoom(Math.round(height * (1 - transcript.restAt)))
  }, [])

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
        <List
          dataSource={source}
          renderers={renderers}
          layout={{ flex: 1 }}
          estimatedItemSize={120}
          showsVerticalScrollIndicator={false}
          contentPadding={{ top: space.s8, bottom: space.s16 + restRoom, left: space.margin, right: space.margin }}
          onScroll={onScroll}
          {...(anchorItem === undefined ? {} : { anchorItem })}
        />
      </SoftEdges>
    </View>
  )
})
