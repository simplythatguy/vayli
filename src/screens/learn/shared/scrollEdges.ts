// The kit's soft scroll edges (`SoftEdges`, src/ui) for a ScrollView screen: the top edge follows the scroll
// offset, and the bottom edge needs the content and viewport heights, which a NitroUI ScrollView does not
// report. They are measured from the ScrollView and its ScrollViewContent a frame after the content changes.
//
//   const soft = useScrollEdges([rows])
//   <SoftEdges edges={soft.edges} layout={{ flex: 1 }}>
//     <ScrollView ref={soft.scroll} onScroll={soft.edges.onScroll} …>
//       <ScrollViewContent ref={soft.content} …>…</ScrollViewContent>
//     </ScrollView>
//   </SoftEdges>

import { useEffect, useRef, type DependencyList } from 'react'
import { useSoftEdges, type SoftEdgesControl } from '../../../ui'

interface Measured {
  getFrame(): { readonly height: number }
}

export interface ScrollEdges {
  readonly edges: SoftEdgesControl
  // Typed loosely: the ScrollView and ScrollViewContent hybrids are both NitroUI Views with `getFrame`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly scroll: { current: any }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly content: { current: any }
}

function heightOf(view: unknown): number | undefined {
  return view != null && typeof (view as Partial<Measured>).getFrame === 'function' ? (view as Measured).getFrame().height : undefined
}

/** Soft edges for a ScrollView; `deps` are what changes the content's height (rows, text). */
export function useScrollEdges(deps: DependencyList): ScrollEdges {
  const edges = useSoftEdges()
  const scroll = useRef<unknown>(null)
  const content = useRef<unknown>(null)
  useEffect(() => {
    // After layout: the frames hold the new heights on the next frame.
    const id = requestAnimationFrame(() => {
      const viewport = heightOf(scroll.current)
      const height = heightOf(content.current)
      if (viewport !== undefined && height !== undefined) edges.setExtent(height, viewport)
    })
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { edges, scroll, content }
}
