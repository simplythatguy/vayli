// A tone contour on a speaking card (DESIGN-SYSTEM 14.5): 40 × 22. The target is dotted (`inkQuiet`)
// and the owner's voice is a solid stroke (`ink`) drawn over it. Geometry is pure
// (contourGeometry.ts) and memoised per contour, so a live trace update costs only the new strokes.

import { memo, useMemo } from 'react'
import { View } from 'nitro-ui-renderer'
import { color } from '../../../theme/tokens'
import { contourPoints, polylineDots, polylineStrokes } from './contourGeometry'

export const CONTOUR = { width: 40, height: 22, stroke: 2, dot: 2, pitch: 4 } as const

export interface ToneContourProps {
  /** The target shape as heights (1 = top); empty for a neutral tone. */
  readonly target: readonly number[]
  /** The owner's voice; omit before they speak. */
  readonly voice?: readonly number[]
  /** Before recording the target is not drawn here (the respelling's pitch line shows it). */
  readonly showTarget: boolean
}

export const ToneContour = memo(function ToneContour({ target, voice, showTarget }: ToneContourProps) {
  const { width, height, stroke, dot, pitch } = CONTOUR
  const dots = useMemo(
    () => (showTarget ? polylineDots(contourPoints(target, width, height, dot), pitch) : []),
    [target, showTarget, width, height, dot, pitch],
  )
  const strokes = useMemo(() => (voice === undefined ? [] : polylineStrokes(contourPoints(voice, width, height, stroke), stroke)), [voice, width, height, stroke])
  return (
    <View layout={{ width, height }} isUserInteractionEnabled={false}>
      {dots.map(([x, y], i) => (
        <View
          key={`d${i}`}
          layout={{ position: 'absolute', left: x - dot / 2, top: y - dot / 2, width: dot, height: dot }}
          style={{ background: color.inkQuiet, cornerRadius: dot / 2 }}
        />
      ))}
      {strokes.map((s, i) => (
        <View
          key={`s${i}`}
          layout={{ position: 'absolute', left: s.left, top: s.top, width: s.width, height: s.height }}
          style={{ background: color.ink, cornerRadius: stroke / 2, rotate: s.rotate }}
        />
      ))}
    </View>
  )
})
