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
// Spec: calm transcript 10.9. Opacity follows smoothstep (3t² − 2t³) over the band; the blur is 8·(1−t)², one
// continuous variable blur masked by that ramp (`MotionBackdrop.setEdgeBlur`; iOS only), so no step in it can draw a
// line across large type (round 3: four stacked strips cut "Sure, I'd love some." in half); an edge's strength is
// min(1, overflow / band), so it grows in as content slides under it and never pops.
//
// Cost: the scroll callback computes two numbers and sets the edges' opacity natively (`setLook`), no React render
// per frame and nothing on the caption path. Two deviations from the spec's build note, both measured choices:
// the fade is an overlay from the page colour to clear (on a true-black page it is the same alpha ramp a
// `MaskedView` would give, without an offscreen render pass every scrolled frame), and the strengths are set from
// the scroll callback in JavaScript rather than by native KVO on the content offset (NitroUI exposes no native
// scroll-view handle to a Nitro module). The bottom controls and the status bar are outside the area, so they are
// never dimmed or blurred.

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { View, type ScrollEvent, type ViewProps, type ViewRef } from 'nitro-ui-renderer'
import { softEdge } from '../theme/tokens'
import { useColors, useScheme } from '../theme/scheme'
import { withAlpha } from './color'
import { setLook, stepTo } from './motion/animate'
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
  /** A held word's peek is open: `true` lowers both edges; `{ top, bottom }` lowers only the edges with no room left beside it. */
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

/** The band's blur: one backdrop whose radius falls continuously from `softEdge.blur` at the edge to none (iOS). */
const EdgeBlur = memo(function EdgeBlur({ edge }: { readonly edge: 'top' | 'bottom' }) {
  const attach = useCallback(
    (view: MotionBackdrop | null) => {
      if (view != null && typeof view.setEdgeBlur === 'function') view.setEdgeBlur(softEdge.blur, edge === 'top')
    },
    [edge],
  )
  return <MotionBackdropHost ref={attach} isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
})

/** One edge: the variable blur under a fade from the page colour to clear. Starts hidden. */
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
      {/* A new backdrop per appearance: backdrop layers that lived through an appearance change came back with
          their edges drawn as hairlines across the band (seen on the simulator with the earlier strips). */}
      {blur ? <EdgeBlur key={scheme} edge={edge} /> : null}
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

/**
 * How much of each soft edge stays while a held word's peek is open (window points): an edge the peek reaches into
 * shrinks to the room between the area's edge and the peek, so the peek is never under it and what lies beyond the
 * area still fades out before the cut (round 4: with the top edge simply gone, the comma of the line above, pushed up
 * past the top by the band, showed as a lone stroke over the peek of the top line's 谢谢); an edge clear of the peek
 * keeps its band.
 */
export function edgesUnderPeek(
  peek: PeekArea,
  area: { readonly y: number; readonly height: number },
  top: number,
  bottom: number,
): { top: number; bottom: number } {
  return {
    top: Math.max(0, Math.min(top, peek.top - area.y)),
    bottom: Math.max(0, Math.min(bottom, area.y + area.height - peek.bottom)),
  }
}

/** The scrolling area with its two soft edges drawn over it. */
export function SoftEdges({ edges, children, layout, top = softEdge.top, bottom = softEdge.bottom }: SoftEdgesProps) {
  // A held word's peek is never under a soft edge. Only the edge it reaches into gives way, and only as far as the
  // peek: the rest of that band keeps fading what lies beyond (round 1: the top edge vanished while a word in the
  // middle was held, and the top line was cut hard).
  const area = useRef<ViewRef | null>(null)
  const [bands, setBands] = useState<{ top: number; bottom: number }>({ top, bottom })
  useEffect(
    () =>
      onPeekChange((open) => {
        const peek = open ? openPeekArea() : undefined
        const frame = peek === undefined ? undefined : area.current?.getFrameInWindow()
        if (!open || peek === undefined || frame === undefined) {
          setBands({ top, bottom })
          edges.hold(open)
          return
        }
        const room = edgesUnderPeek(peek, frame, top, bottom)
        setBands(room)
        edges.hold({ top: room.top === 0, bottom: room.bottom === 0 })
      }),
    [edges, top, bottom],
  )
  return (
    <View ref={area} layout={layout}>
      {children}
      <Edge edge="top" height={bands.top} control={edges} />
      <Edge edge="bottom" height={bands.bottom} control={edges} />
    </View>
  )
}

/** The design's name for the shared soft-edged scroll area (calm transcript 10.9). */
export const SoftEdgeScroll = SoftEdges
