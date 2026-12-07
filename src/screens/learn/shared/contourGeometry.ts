// Geometry for the tone contours on a speaking card (40 × 22, DESIGN-SYSTEM 14.5): a pitch line as
// rotated rounded strokes (solid, the owner's voice) or as dots along it (dotted, the target). Pure.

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

/** Dot centres every `pitch` along the polyline, including both ends. */
export function polylineDots(points: readonly (readonly [number, number])[], pitch: number): [number, number][] {
  if (points.length === 0) return []
  if (points.length === 1) return [[points[0]![0], points[0]![1]]]
  const out: [number, number][] = [[points[0]![0], points[0]![1]]]
  let carry = 0
  for (let i = 0; i + 1 < points.length; i++) {
    const [x0, y0] = points[i]!
    const [x1, y1] = points[i + 1]!
    const length = Math.hypot(x1 - x0, y1 - y0)
    let at = pitch - carry
    while (at <= length) {
      const t = at / length
      out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t])
      at += pitch
    }
    carry = length - (at - pitch)
  }
  const last = points[points.length - 1]!
  const prev = out[out.length - 1]!
  // The line always ends on a dot: a last dot too close to the end moves onto it.
  if (Math.hypot(last[0] - prev[0], last[1] - prev[1]) > pitch / 2) out.push([last[0], last[1]])
  else if (out.length > 1) out[out.length - 1] = [last[0], last[1]]
  return out
}
