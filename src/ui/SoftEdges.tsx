// Soft scroll edges: where a scrolling area has content beyond its top or bottom, that content fades into the
// page colour (black in dark, white in light) over a short band, and on iOS goes progressively out of focus as it nears the edge, instead of a
// hard cut. Only an edge with content beyond it shows the effect. Owner, 2026-12-07: "blur/fade on the top and
// bottom where text overflows so that vision is concentrated in the important text in the center".
//
//   const edges = useSoftEdges()
//   <SoftEdges edges={edges} layout={{ flex: 1 }}>
//     <List … onScroll={edges.onScroll} />
//   </SoftEdges>
//   edges.setBottom(!following)                  // a List that knows when content is below
//   edges.setExtent(contentHeight, viewportHeight) // a ScrollView that measured itself
//
// Spec: calm transcript 10.9. Opacity follows smoothstep (3t² − 2t³) over the band; the blur is 8·(1−t)² drawn as
// four backdrop strips (8, 4.5, 2, 0.5 from the edge in; iOS only); an edge's strength is min(1, overflow / band), so
// it grows in as content slides under it and never pops.
//
// Cost: the scroll callback computes two numbers and sets the edges' opacity natively (`setLook`), no React render
// per frame and nothing on the caption path. Two deviations from the spec's build note, both measured choices:
// the fade is an overlay from the page colour to clear (on a true-black page it is the same alpha ramp a
// `MaskedView` would give, without an offscreen render pass every scrolled frame), and the strengths are set from
// the scroll callback in JavaScript rather than by native KVO on the content offset (NitroUI exposes no native
// scroll-view handle to a Nitro module). The bottom controls and the status bar are outside the area, so they are
// never dimmed or blurred.

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { View, type ScrollEvent, type ViewProps, type ViewRef } from 'nitro-ui-renderer'
import { softEdge } from '../theme/tokens'
import { useColors, useScheme } from '../theme/scheme'
import { withAlpha } from './color'
import { setDepth, setLook, stepTo } from './motion/animate'
import { MotionBackdropHost, MotionViewHost, motionKit, type MotionBackdrop, type MotionView } from './motion/native'
import { isReducedMotion } from './settings'
import { onPeekChange, openPeekArea, type PeekArea } from './transcript/peek'

export interface SoftEdgesControl {
  /** Pass to the scroller's `onScroll`: content above shows the top edge; with an extent, below shows the bottom. */
  readonly onScroll: (event: ScrollEvent) => void
  /** Content below the viewport, for scrollers that know it (a following transcript has none). */
  readonly setBottom: (beyond: boolean) => void
  /** Content and viewport heights, for scrollers that can measure them (the bottom edge then follows the offset). */
  readonly setExtent: (content: number, viewport: number) => void
  /** Stand both edges down (eased) while `on`: a held word's peek is never under a soft edge. */
  /** A held word's peek is open: `true` lowers both edges; `{ top, bottom }` lowers only the edges over it. */
  readonly hold: (on: boolean | { readonly top: boolean; readonly bottom: boolean }) => void
  /** @internal The edge views. */
  readonly views: { top: MotionView | null; bottom: MotionView | null }
}

const SLACK = 1

export function useSoftEdges(): SoftEdgesControl {
  return useMemo(() => {
    const views: SoftEdgesControl['views'] = { top: null, bottom: null }
    const strength = { top: 0, bottom: 0 }
    const target = { top: 0, bottom: 0 }
    const held = { top: false, bottom: false }
    let extent: { content: number; viewport: number } | undefined
    let offset = 0
    let bottomBeyond: boolean | undefined
    /** Strength follows the overflow continuously; a jump (content appearing or going at once) eases over 200 ms. */
    const set = (edge: 'top' | 'bottom', next: number) => {
      target[edge] = Math.max(0, Math.min(1, next))
      const value = held[edge] ? 0 : target[edge]
      if (Math.abs(value - strength[edge]) < 0.01) return
      const jump = Math.abs(value - strength[edge]) > 0.5
      strength[edge] = value
      const view = views[edge]
      if (!jump || isReducedMotion()) setLook(view, { opacity: value })
      else stepTo(view, { opacity: value }, { look: {}, duration: softEdge.fade, ease: 'settle' })
    }
    const band = { top: softEdge.top, bottom: softEdge.bottom }
    const settleBottom = () => {
      if (bottomBeyond !== undefined) set('bottom', bottomBeyond ? 1 : 0)
      else if (extent !== undefined) set('bottom', (extent.content - extent.viewport - offset) / band.bottom)
    }
    return {
      views,
      hold: (on) => {
        const next = typeof on === 'boolean' ? { top: on, bottom: on } : on
        if (next.top === held.top && next.bottom === held.bottom) return
        held.top = next.top
        held.bottom = next.bottom
        set('top', target.top)
        set('bottom', target.bottom)
      },
      onScroll: (event) => {
        offset = event.contentOffset.y
        set('top', offset / band.top)
        settleBottom()
      },
      setBottom: (beyond) => {
        bottomBeyond = beyond
        settleBottom()
      },
      setExtent: (content, viewport) => {
        extent = { content, viewport }
        settleBottom()
      },
    }
  }, [])
}

/** The smoothstep alpha ramp as gradient stops, edge first: content alpha 3t² − 2t³ (so the cover is 1 − that). */
const RAMP = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]
const smoothstep = (t: number) => 3 * t * t - 2 * t * t * t

/** Progressive blur strips over a band, strongest at the edge (iOS backdrop blur; skipped elsewhere). */
const BlurStrips = memo(function BlurStrips({ edge, height }: { readonly edge: 'top' | 'bottom'; readonly height: number }) {
  const strips = useRef<(MotionBackdrop | null)[]>([])
  const radii = softEdge.blur
  useLayoutEffect(() => {
    radii.forEach((blur, i) => setDepth(strips.current[i] ?? null, blur, 0))
  }, [radii])
  // Four equal strips, strongest at the edge (calm transcript 10.9).
  const strip = height / radii.length
  return (
    <>
      {radii.map((_, i) => (
        <MotionBackdropHost
          key={i}
          ref={(view: MotionBackdrop | null) => {
            strips.current[i] = view
          }}
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', left: 0, right: 0, height: strip, ...(edge === 'top' ? { top: i * strip } : { bottom: i * strip }) }}
        />
      ))}
    </>
  )
})

/** One edge: blur strips under a fade from the page colour to clear. Starts hidden. */
const Edge = memo(function Edge({ edge, height, control }: { readonly edge: 'top' | 'bottom'; readonly height: number; readonly control: SoftEdgesControl }) {
  const c = useColors()
  const scheme = useScheme()
  const blur = motionKit.backdropBlurSupported && !isReducedMotion()
  const opaque = c.page
  // Stable, so a re-render (an appearance change recolours the fade) never detaches the view: an inline ref would be
  // called again with the same view and reset an edge that is showing back to hidden.
  const attach = useCallback(
    (view: MotionView | null) => {
      control.views[edge] = view
      setLook(view, { opacity: 0 })
    },
    [control, edge],
  )
  return (
    <MotionViewHost
      ref={attach}
      isUserInteractionEnabled={false}
      layout={{ position: 'absolute', left: 0, right: 0, height, ...(edge === 'top' ? { top: 0 } : { bottom: 0 }) }}
    >
      {/* New strips per appearance: backdrop strips that live through an appearance change come back with their
          edges drawn as hairlines across the band (seen on the simulator, both directions). */}
      {blur ? <BlurStrips key={scheme} edge={edge} height={height} /> : null}
      <View
        layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        style={{
          background: {
            type: 'linear-gradient',
            // The page colour covering the content by 1 − smoothstep(t), t from the edge (0) to the band's end (1).
            // Locations run top to bottom; t is the distance from the band's own edge (the top band's top, the bottom band's bottom).
            colors: RAMP.map((at) => withAlpha(opaque, 1 - smoothstep(edge === 'top' ? at : 1 - at))),
            locations: RAMP,
            start: { x: 0, y: 0 },
            end: { x: 0, y: 1 },
          },
        }}
      />
    </MotionViewHost>
  )
})

export interface SoftEdgesProps {
  readonly edges: SoftEdgesControl
  readonly children?: ReactNode
  readonly layout?: ViewProps['layout']
  /** Band heights; default `softEdge.top` / `softEdge.bottom`. */
  readonly top?: number
  readonly bottom?: number
}

/** Which soft edges a held word's peek reaches into (window points); only those give way while it is open. */
export function edgesUnderPeek(
  peek: PeekArea,
  area: { readonly y: number; readonly height: number },
  top: number,
  bottom: number,
): { top: boolean; bottom: boolean } {
  return { top: peek.top < area.y + top, bottom: peek.bottom > area.y + area.height - bottom }
}

/** The scrolling area with its two soft edges drawn over it. */
export function SoftEdges({ edges, children, layout, top = softEdge.top, bottom = softEdge.bottom }: SoftEdgesProps) {
  // A held word's peek is never under a soft edge (the top line's peek sits inside the top band). Only the edge it
  // is under gives way: the other keeps fading what lies beyond it (round 1: the top edge vanished while a word in
  // the middle was held, and the top line was cut hard).
  const area = useRef<ViewRef | null>(null)
  useEffect(
    () =>
      onPeekChange((open) => {
        const peek = open ? openPeekArea() : undefined
        const frame = peek === undefined ? undefined : area.current?.getFrameInWindow()
        if (!open || peek === undefined || frame === undefined) {
          edges.hold(open)
          return
        }
        edges.hold(edgesUnderPeek(peek, frame, top, bottom))
      }),
    [edges, top, bottom],
  )
  return (
    <View ref={area} layout={layout}>
      {children}
      <Edge edge="top" height={top} control={edges} />
      <Edge edge="bottom" height={bottom} control={edges} />
    </View>
  )
}

/** The design's name for the shared soft-edged scroll area (calm transcript 10.9). */
export const SoftEdgeScroll = SoftEdges
