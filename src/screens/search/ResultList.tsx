// Search's result rows with their motion (docs/MOTION.md, "Search, saving and sound"). A row that starts
// matching resolves in place (`row`, blur only, 25 ms apart) when no kept row has to move; a row that keeps
// matching never replays; a row that stops matching goes at once. When kept rows would reflow, the list
// changes without animating (presence.ts), so no two rows' text is ever drawn in the same place.

import { useLayoutEffect, useMemo, useRef } from 'react'
import type { ReadingAid } from '../../theme/tokens'
import { Reveal } from '../../ui'
import { ResultRow, type ResultRowData } from '../learn/shared/ResultRow'
import { listChange, MAX_ORDER } from './presence'

export interface ResultListProps {
  /** The translated sentence first, then the dictionary rows. */
  readonly rows: readonly ResultRowData[]
  readonly mode: ReadingAid
  readonly onPress: (row: ResultRowData) => void
}

export function ResultList({ rows, mode, onPress }: ResultListProps) {
  // The keys drawn last commit; read during render, written after commit (render stays pure).
  const previous = useRef<readonly string[]>([])
  const keys = useMemo(() => rows.map((r) => r.key), [rows])
  const change = listChange(previous.current, keys)
  useLayoutEffect(() => {
    previous.current = keys
  }, [keys])
  // Stagger index of each arriving row, computed without an increment inside an expression (see
  // HistoryScreen: the bundle's compiler mis-ordered one on the simulator).
  const orders = useMemo(() => {
    const out = new Map<string, number>()
    for (const key of keys) if (change.arriving.has(key)) out.set(key, Math.min(MAX_ORDER, out.size))
    return out
  }, [keys, change])
  return (
    <>
      {rows.map((row) => {
        // Read once, when the row mounts: a kept row never replays.
        const play = change.animate && change.arriving.has(row.key)
        return (
          <Reveal key={row.key} step="row" order={play ? (orders.get(row.key) ?? 0) : 0} play={play}>
            <ResultRow row={row} mode={mode} onPress={onPress} />
          </Reveal>
        )
      })}
    </>
  )
}
