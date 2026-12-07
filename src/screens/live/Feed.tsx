// The live transcript: a native List with one row per turn and the reply suggestion last.
//
// How text arrives (docs/MOTION.md; calm transcript 10, 12): the live feed's turns go through the stager
// (src/app/stage.ts), which decides when each chunk opens, when each lead word resolves and when each said line
// appears. This component draws what the stager says, and keeps the column still between chunk openings:
// - Placement (12.4): while following, the newest turn row is anchored at the bottom and is at least "its newest
//   chunk's top + the room" tall, so that chunk's top rests on the rest line (272 above the bottom of the area) and
//   everything it grows (lead words, then the said line) goes down into empty room. The row's height, and so the
//   column, changes only when a chunk opens.
// - The step (12.5): when a chunk opens, the column makes room once (`STEP_STYLE`: glide, soft or focus).
// - List changes are applied without animation (`replaceData`): an animated update makes UIKit slide rows to their new
//   places, which is text travelling.
// - The focus transcript: chunks before the focus take the "said" tone (one ink step down). The focus is the newest
//   chunk while someone speaks, the last roommate turn onward at a pause, and everything while scrolling.
// - Following stops when the owner drags back ("Latest" shows, live-12); the view returns to live by itself 3 s after
//   the scrolling stops if the newest turn is still on screen.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createListDataSource, List, View, type ListRenderers, type ScrollEvent, type ViewRef } from 'nitro-ui-renderer'
import { STEP_STYLE } from '../../app/devLaunch'
import type { LiveSession, SuggestionData } from '../../app/liveSession'
import { StagedFeed } from '../../app/stage'
import { size, space, transcript, type ReadingAid } from '../../theme/tokens'
import {
  chunkAdvance,
  closePeek,
  DEFAULT_VIEW,
  isReducedMotion,
  MotionViewHost,
  onPeekChange,
  SoftEdges,
  stepDefocus,
  stepLeadIn,
  stepRefocus,
  TranscriptTurn,
  useSoftEdges,
  turnContentEqual,
  type LineWord,
  type MotionView,
  type TranscriptAck,
  type TranscriptLineData,
  type TranscriptView,
} from '../../ui'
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
    /** The newest turn while following: the room kept under its newest chunk's top. */
    readonly room: number | undefined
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

/** The room under the newest chunk's top while following: the rest line, less the list's own bottom padding. */
export const REST_ROOM = transcript.rest.fromBottom - space.s16

/** The newest chunk's identity: when it changes, a chunk opened (the column's step). */
function newestKey(lines: readonly TranscriptLineData[]): string | undefined {
  const tail = lines[lines.length - 1]
  return tail === undefined ? undefined : `${tail.id}#${tail.chunks?.[tail.chunks.length - 1]?.id ?? ''}`
}

/** How long after a row changes the List may still correct its offset (ms), and the smallest real drag (pt). */
const SETTLE_MS = 500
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
          a.data.room === b.data.room &&
          turnContentEqual(a.data.line, b.data.line),
        suggestion: (a, b) => a.data.suggestion === b.data.suggestion && a.data.mode === b.data.mode,
      },
    }),
  )
  // What shows when (src/app/stage.ts): one stager per session.
  const staged = useMemo(
    () =>
      new StagedFeed(
        { getLines: () => session.feed.getLines(), subscribe: (fn) => session.feed.subscribe(() => fn()) },
        { stepMs: stepLeadIn(STEP_STYLE), reduced: isReducedMotion },
      ),
    [session],
  )
  useEffect(() => () => staged.dispose(), [staged])

  const box = useRef<ViewRef | null>(null)
  const column = useRef<MotionView | null>(null)
  /** When a row last changed (performance.now()), for telling the List's own offset corrections from drags. */
  const lastChange = useRef(0)
  /** A chunk opened while following: the next upward jump of the List is its step. */
  const stepArmed = useRef(0)
  const newCount = useRef(0)
  const shownKey = useRef<string | undefined>(undefined)
  const [anchorKey, setAnchorKey] = useState<{ type: 'turn' | 'suggestion'; key: string } | undefined>(undefined)

  /** Every row from what the stager shows now. Unchanged rows compare equal and keep their binding. */
  const build = useCallback((): Item[] => {
    const p = latest.current
    const lines = staged.getLines()
    const suggestion = session.suggestion.get()
    const view = p.view ?? DEFAULT_VIEW
    const out: Item[] = lines.map((line, i) => {
      const last = i === lines.length - 1
      const pressed = p.pressedWordId !== undefined && line.words.some((w) => w.id === p.pressedWordId) ? p.pressedWordId : undefined
      return {
        type: 'turn',
        key: line.id,
        data: {
          line,
          mode: p.mode,
          said: saidChunks(lines, i, p.focus),
          last,
          renaming: p.renaming?.lineId === line.id,
          view,
          pressedWordId: pressed,
          room: last && p.following && suggestion === undefined ? REST_ROOM : undefined,
        },
      }
    })
    if (suggestion !== undefined) out.push({ type: 'suggestion', key: suggestion.id, data: { suggestion, mode: p.mode } })
    return out
  }, [session, staged])

  /** Applies what shows now to the List, at once (no row animation). */
  const commit = useCallback(() => {
    lastChange.current = performance.now()
    const items = build()
    source.replaceData(items)
    const last = items[items.length - 1]
    setAnchorKey((current) => (last === undefined ? undefined : current?.key === last.key ? current : { type: last.type, key: last.key }))
    latest.current.onEmptyChange(items.length === 0)
  }, [build, source])

  // Follow the stager. A chunk opening is the column's step: armed for `glide` and `soft`; for `focus`, the column goes
  // out of focus first, the change is applied unseen, and the column comes back into focus.
  const pendingFocus = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    shownKey.current = newestKey(staged.getLines())
    commit()
    const onChange = () => {
      if (pendingFocus.current !== undefined) return // applied when the defocus is done
      const key = newestKey(staged.getLines())
      const opened = shownKey.current !== undefined && key !== shownKey.current
      shownKey.current = key
      if (opened && !latest.current.following) {
        newCount.current += 1
        latest.current.onNewChunks?.(newCount.current)
      }
      if (opened && latest.current.following && STEP_STYLE === 'focus' && !isReducedMotion()) {
        const ms = stepDefocus(column.current)
        pendingFocus.current = setTimeout(() => {
          pendingFocus.current = undefined
          shownKey.current = newestKey(staged.getLines())
          // The jump this causes is the step, drawn by the defocus: nothing glides.
          stepArmed.current = performance.now()
          commit()
          setTimeout(() => stepRefocus(column.current), transcript.step.focusHoldMs)
        }, ms)
        return
      }
      if (opened && latest.current.following) stepArmed.current = performance.now()
      commit()
    }
    const stopStaged = staged.subscribe(onChange)
    const stopSuggestion = session.suggestion.subscribe(commit)
    return () => {
      stopStaged()
      stopSuggestion()
      if (pendingFocus.current !== undefined) clearTimeout(pendingFocus.current)
      pendingFocus.current = undefined
    }
  }, [session, staged, commit])

  // The focus, a rename, the spelling, quick view or the pressed word changed: rebuild (only rows that differ rebind).
  const renamingLine = props.renaming?.lineId
  const view = props.view ?? DEFAULT_VIEW
  useEffect(() => {
    commit()
  }, [props.focus, renamingLine, mode, view, props.pressedWordId, following, commit])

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
          {...(item.data.room === undefined ? {} : { room: item.data.room })}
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
    const settling = performance.now() - lastChange.current < SETTLE_MS
    // The List moved the column up on its own while following (a chunk opened): that jump is the step. Draw it.
    if (latest.current.following && settling && y > lastY.current + 0.5) {
      // An armed jump is a chunk opening (drawn in the chosen style; `focus` already hid it). Any other jump while
      // following (the List settling a row's height) glides, so the column never jumps.
      const armed = performance.now() - stepArmed.current < SETTLE_MS
      chunkAdvance(column.current, y - lastY.current, armed ? STEP_STYLE : STEP_STYLE === 'focus' ? 'glide' : STEP_STYLE)
    }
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
            contentPadding={{ top: space.s8, bottom: space.s16, left: space.margin, right: space.margin }}
            onScroll={onScroll}
            {...(anchorItem === undefined ? {} : { anchorItem })}
          />
        </MotionViewHost>
      </SoftEdges>
    </View>
  )
})
