// Soft scroll edges: where a scrolling area has content beyond its top or bottom, that content fades into the
// black page over a short band, and on iOS goes progressively out of focus as it nears the edge, instead of a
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
// Cost: the scroll callback compares numbers and, only when an edge changes, animates that edge's opacity
// natively (Core Animation). No React render per frame, nothing on the caption path. The fade is an overlay
// from the page's black to clear over the band, which on a black page is the same alpha ramp a mask would give
// without an offscreen render pass while scrolling. The bottom controls and the status bar are outside the area,
// so they are never dimmed or blurred.

import { memo, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { View, type ScrollEvent, type ViewProps } from 'nitro-ui-renderer'
import { color, softEdge } from '../theme/tokens'
import { withAlpha } from './color'
import { setDepth, setLook, stepTo } from './motion/animate'
import { MotionBackdropHost, MotionViewHost, motionKit, type MotionBackdrop, type MotionView } from './motion/native'
import { isReducedMotion } from './settings'

export interface SoftEdgesControl {
  /** Pass to the scroller's `onScroll`: content above shows the top edge; with an extent, below shows the bottom. */
  readonly onScroll: (event: ScrollEvent) => void
  /** Content below the viewport, for scrollers that know it (a following transcript has none). */
  readonly setBottom: (beyond: boolean) => void
  /** Content and viewport heights, for scrollers that can measure them (the bottom edge then follows the offset). */
  readonly setExtent: (content: number, viewport: number) => void
  /** @internal The edge views. */
  readonly views: { top: MotionView | null; bottom: MotionView | null }
}

const SLACK = 1

export function useSoftEdges(): SoftEdgesControl {
  return useMemo(() => {
    const views: SoftEdgesControl['views'] = { top: null, bottom: null }
    const shown = { top: false, bottom: false }
    let extent: { content: number; viewport: number } | undefined
    let offset = 0
    const show = (edge: 'top' | 'bottom', beyond: boolean) => {
      if (shown[edge] === beyond) return
      shown[edge] = beyond
      const view = views[edge]
      if (isReducedMotion()) setLook(view, { opacity: beyond ? 1 : 0 })
      else stepTo(view, { opacity: beyond ? 1 : 0 }, { look: {}, duration: softEdge.fade, ease: beyond ? 'resolve' : 'depart' })
    }
    const settleBottom = () => {
      if (extent !== undefined) show('bottom', offset < extent.content - extent.viewport - SLACK)
    }
    return {
      views,
      onScroll: (event) => {
        offset = event.contentOffset.y
        show('top', offset > SLACK)
        settleBottom()
      },
      setBottom: (beyond) => show('bottom', beyond),
      setExtent: (content, viewport) => {
        extent = { content, viewport }
        settleBottom()
      },
    }
  }, [])
}

/** Progressive blur strips over a band, strongest at the edge (iOS backdrop blur; skipped elsewhere). */
const BlurStrips = memo(function BlurStrips({ edge, height }: { readonly edge: 'top' | 'bottom'; readonly height: number }) {
  const strips = useRef<(MotionBackdrop | null)[]>([])
  const radii = softEdge.blur
  useLayoutEffect(() => {
    radii.forEach((blur, i) => setDepth(strips.current[i] ?? null, blur, 0))
  }, [radii])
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

/** One edge: blur strips under a fade from the page's black to clear. Starts hidden. */
const Edge = memo(function Edge({ edge, height, control }: { readonly edge: 'top' | 'bottom'; readonly height: number; readonly control: SoftEdgesControl }) {
  const blur = motionKit.backdropBlurSupported && !isReducedMotion()
  const opaque = color.page
  const clear = withAlpha(color.page, 0)
  return (
    <MotionViewHost
      ref={(view: MotionView | null) => {
        control.views[edge] = view
        setLook(view, { opacity: 0 })
      }}
      isUserInteractionEnabled={false}
      layout={{ position: 'absolute', left: 0, right: 0, height, ...(edge === 'top' ? { top: 0 } : { bottom: 0 }) }}
    >
      {blur ? <BlurStrips edge={edge} height={height} /> : null}
      <View
        layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        style={{
          background: {
            type: 'linear-gradient',
            colors: edge === 'top' ? [opaque, clear] : [clear, opaque],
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

/** The scrolling area with its two soft edges drawn over it. */
export function SoftEdges({ edges, children, layout, top = softEdge.top, bottom = softEdge.bottom }: SoftEdgesProps) {
  return (
    <View layout={layout}>
      {children}
      <Edge edge="top" height={top} control={edges} />
      <Edge edge="bottom" height={bottom} control={edges} />
    </View>
  )
}
