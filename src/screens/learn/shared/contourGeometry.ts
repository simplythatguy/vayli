// Geometry for the tone contours on a speaking card (40 × 22, DESIGN-SYSTEM 14.5): a pitch line as rotated rounded
// strokes, thin for the owner's voice and wide for the target's band. Pure.

/** A height profile (1 = top of the box) spread evenly from left to right. */
export function contourPoints(heights: readonly number[], width: number, height: number, stroke: number): [number, number][] {
  if (heights.length === 0) return []
  const inset = stroke / 2
  const w = width - stroke
  const h = height - stroke
  const n = heights.length
  return heights.map((y, i) => [inset + (n === 1 ? 0.5 : i / (n - 1)) * w, inset + (1 - y) * h])
}

export interface Stroke {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
  /** Clockwise degrees. */
  readonly rotate: number
}

/** One rotated, rounded view per segment, each extended by the stroke so corners join. */
export function polylineStrokes(points: readonly (readonly [number, number])[], stroke: number): Stroke[] {
  const out: Stroke[] = []
  for (let i = 0; i + 1 < points.length; i++) {
    const [x0, y0] = points[i]!
    const [x1, y1] = points[i + 1]!
    const length = Math.hypot(x1 - x0, y1 - y0) + stroke
    out.push({
      left: (x0 + x1) / 2 - length / 2,
      top: (y0 + y1) / 2 - stroke / 2,
      width: length,
      height: stroke,
      rotate: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI,
    })
  }
  return out
}
