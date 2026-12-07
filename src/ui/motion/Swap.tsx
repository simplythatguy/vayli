// Swap: replace content strictly out-then-in (docs/MOTION.md, "Replacing content"). When `contentKey`
// changes, what is shown goes fully out of focus (opacity 0) first; only then is the new content mounted, and
// it resolves in the same place. Two pieces of text are never on screen together, and nothing moves or scales.
// Children that change while the key stays the same update in place (no animation).
//
//   <Swap contentKey={card.id}>…the card…</Swap>
//   <Swap contentKey={label}><Text>{label}</Text></Swap>

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { ViewProps } from 'nitro-ui-renderer'
import { stepIn, stepOut } from './animate'
import { MotionViewHost, type MotionView } from './native'
import type { StepRef } from './timing'

export interface SwapProps {
  /** What the content is. A new key swaps it; the same key updates it in place. */
  readonly contentKey: string | number
  readonly children?: ReactNode
  /** Out and in steps. Default `swapOut` / `swapIn`. */
  readonly out?: StepRef
  readonly in?: StepRef
  readonly layout?: ViewProps['layout']
}

export function Swap({ contentKey, children, out = 'swapOut', in: arrive = 'swapIn', layout }: SwapProps) {
  const view = useRef<MotionView | null>(null)
  const [shownKey, setShownKey] = useState(contentKey)
  // The children of the key on screen: kept while the old content goes out.
  const shown = useRef(children)
  if (contentKey === shownKey) shown.current = children
  const latest = useRef(children)
  latest.current = children

  useLayoutEffect(() => {
    if (contentKey === shownKey) return
    const ms = stepOut(view.current, out)
    const timer = setTimeout(() => {
      shown.current = latest.current
      setShownKey(contentKey)
    }, ms)
    return () => clearTimeout(timer)
  }, [contentKey, shownKey, out])

  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    stepIn(view.current, arrive)
  }, [shownKey, arrive])

  return (
    <MotionViewHost ref={view} layout={layout}>
      {shown.current}
    </MotionViewHost>
  )
}
