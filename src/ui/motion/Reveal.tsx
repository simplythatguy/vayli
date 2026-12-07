// Reveal: a container that comes into focus the first time it is on screen. The entrance is fixed when
// the component mounts and runs natively in Core Animation; React renders it once.
//
//   <Reveal step="message">…title…</Reveal>
//   <Reveal step="message" order={1}>…supporting line…</Reveal>
//   {rows.map((r, i) => <Reveal key={r.id} step="row" order={i}>…</Reveal>)}
//
// Rows that stay mounted while their list changes never replay. Pass `play={false}` for content that
// should simply be there (a screen restored, history scrolled back).

import { useMemo, type ReactNode, type Ref } from 'react'
import type { ViewProps } from 'nitro-ui-renderer'
import { a11yProps, type A11y } from '../a11y'
import { isReducedMotion } from '../settings'
import { MotionViewHost, type MotionView } from './native'
import { entranceOf, type StepRef } from './timing'

export interface RevealProps {
  /** A choreography name from `choreo` in tokens.ts, or a step token. Default `screenContent`. */
  readonly step?: StepRef
  /** Index among siblings arriving together: adds the step's stagger. */
  readonly order?: number
  /** Extra delay, seconds. */
  readonly delay?: number
  /** Play the entrance (read once, when mounting). Default true. */
  readonly play?: boolean
  readonly layout?: ViewProps['layout']
  readonly isUserInteractionEnabled?: boolean
  readonly children?: ReactNode
  readonly a11y?: A11y
  readonly ref?: Ref<MotionView>
}

export function Reveal({ step = 'screenContent', order = 0, delay = 0, play = true, layout, isUserInteractionEnabled, children, a11y, ref }: RevealProps) {
  // Fixed at mount: a re-render never replays or cancels the entrance.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entrance = useMemo(() => (play ? entranceOf(step, order, delay, isReducedMotion()) : undefined), [])
  return (
    <MotionViewHost
      ref={ref}
      entrance={entrance}
      layout={layout}
      isUserInteractionEnabled={isUserInteractionEnabled}
      {...a11yProps(a11y)}
    >
      {children}
    </MotionViewHost>
  )
}
