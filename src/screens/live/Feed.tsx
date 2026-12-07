// The live transcript: a native List with one row per turn and the reply suggestion last.
// Feed changes are applied to the List's data source one row at a time, so a caption update rebinds
// only the row being spoken; this component itself does not re-render for captions.
//
// Following: the list keeps the newest row aligned to its bottom edge (anchorItem) until the owner
// drags back; then following stops and the "Latest" control shows until tapped (live-12).
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createListDataSource, List, type ListRenderers, type ScrollEvent } from 'nitro-ui-renderer'
import type { FeedChange } from '../../app/liveFeed'
import type { LiveSession, SuggestionData } from '../../app/liveSession'
import { size, space, type ReadingAid } from '../../theme/tokens'
import { TranscriptTurn, turnContentEqual, type LineWord, type TranscriptLineData } from '../../ui'
import { SuggestionRow } from './SuggestionRow'

interface Rows {
  turn: { readonly line: TranscriptLineData; readonly mode: ReadingAid; readonly last: boolean }
  suggestion: { readonly suggestion: SuggestionData; readonly mode: ReadingAid }
}

type Item = { type: 'turn'; key: string; data: Rows['turn'] } | { type: 'suggestion'; key: string; data: Rows['suggestion'] }

export interface FeedProps {
  readonly session: LiveSession
  readonly mode: ReadingAid
  readonly following: boolean
  readonly onWordPress: (word: LineWord, line: TranscriptLineData) => void
  readonly onWordLongPress: (word: LineWord, line: TranscriptLineData) => void
  readonly onSuggestionWordPress: (word: LineWord, suggestion: SuggestionData) => void
  /** The owner dragged back through the transcript. */
  readonly onScrolledBack: () => void
  /** Whether the feed has any row (the "Listening" placeholder shows when it has none). */
  readonly onEmptyChange: (empty: boolean) => void
}

const turnItem = (line: TranscriptLineData, mode: ReadingAid, last: boolean): Item => ({ type: 'turn', key: line.id, data: { line, mode, last } })

export const Feed = memo(function Feed(props: FeedProps) {
  const { session, mode, following } = props
  const latest = useRef(props)
  latest.current = props

  const [source] = useState(() =>
    createListDataSource<Rows>({
      isContentEqualByType: {
        turn: (a, b) => a.data.mode === b.data.mode && a.data.last === b.data.last && turnContentEqual(a.data.line, b.data.line),
        suggestion: (a, b) => a.data.suggestion === b.data.suggestion && a.data.mode === b.data.mode,
      },
    }),
  )
  const modeRef = useRef(mode)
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

    source.replaceData(items())
    anchorLast()
    reportEmpty()

    const apply = (changes: readonly FeedChange[]) => {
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
      const count = source.itemCount
      const tail = count > 0 ? source.getItem(count - 1) : undefined
      if (tail?.type === 'suggestion') source.removeItem(count - 1)
      const suggestion = session.suggestion.get()
      if (suggestion !== undefined) source.insertItem(source.itemCount, { type: 'suggestion', key: suggestion.id, data: { suggestion, mode: modeRef.current } })
      anchorLast()
      reportEmpty()
    })
    return () => {
      stopFeed()
      stopSuggestion()
    }
  }, [session, source])

  // The reading-aid setting re-lays out every line once (the owner asked for that).
  useEffect(() => {
    if (modeRef.current === mode) return
    modeRef.current = mode
    const items: Item[] = []
    for (let i = 0; i < source.itemCount; i++) {
      const item = source.getItem(i)
      items.push(item.type === 'turn' ? { ...item, data: { ...item.data, mode } } : { ...item, data: { ...item.data, mode } })
    }
    source.replaceData(items)
  }, [mode, source])

  const onWordPress = useCallback((word: LineWord, line: TranscriptLineData) => latest.current.onWordPress(word, line), [])
  const onWordLongPress = useCallback((word: LineWord, line: TranscriptLineData) => latest.current.onWordLongPress(word, line), [])
  const onSuggestionWord = useCallback((word: LineWord, suggestion: SuggestionData) => latest.current.onSuggestionWordPress(word, suggestion), [])

  const renderers = useMemo<ListRenderers<Rows>>(
    () => ({
      turn: ({ item }) => (
        <TranscriptTurn
          line={item.data.line}
          mode={item.data.mode}
          onWordPress={onWordPress}
          onWordLongPress={onWordLongPress}
          spacing={item.data.last ? 0 : size.turnGap}
        />
      ),
      suggestion: ({ item }) => <SuggestionRow suggestion={item.data.suggestion} mode={item.data.mode} onWordPress={onSuggestionWord} />,
    }),
    [onWordPress, onWordLongPress, onSuggestionWord],
  )

  // A drag back (the offset falls) stops following. Growth while following only raises the offset.
  const lastY = useRef(0)
  const onScroll = useCallback((event: ScrollEvent) => {
    const y = event.contentOffset.y
    if (y < lastY.current - 4 && latest.current.following) latest.current.onScrolledBack()
    lastY.current = y
  }, [])

  const anchorItem = following && anchorKey !== undefined ? { type: anchorKey.type, key: anchorKey.key, alignment: 1 } : undefined

  return (
    <List
      dataSource={source}
      renderers={renderers}
      layout={{ flex: 1 }}
      estimatedItemSize={160}
      showsVerticalScrollIndicator={false}
      contentPadding={{ top: space.s8, bottom: space.s16, left: space.margin, right: space.margin }}
      onScroll={onScroll}
      {...(anchorItem === undefined ? {} : { anchorItem })}
    />
  )
})
