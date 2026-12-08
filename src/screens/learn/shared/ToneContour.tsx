// A tone contour on a speaking card (DESIGN-SYSTEM 14.5): 40 × 22. The target is dotted (`inkQuiet`)
// and the owner's voice is a solid stroke (`ink`) drawn over it, so the owner can judge the two from the picture. Geometry is pure
// (contourGeometry.ts) and memoised per contour, so a live trace update costs only the new strokes.
// Each new trace of the voice draws itself left to right over the target (`trace`, docs/MOTION.md
// "Tone result"): a wipe, because a pitch is a movement in time. Syllables of one result draw 90 ms apart.

import { memo, useMemo } from 'react'
import { View } from 'nitro-ui-renderer'
import { useColors } from '../../../theme/scheme'
import { entranceOf, isReducedMotion, MotionViewHost } from '../../../ui'
import { contourPoints, polylineDots, polylineStrokes } from './contourGeometry'

let traces = 0

export const CONTOUR = { width: 40, height: 22, stroke: 2, dot: 2, pitch: 4 } as const

export interface ToneContourProps {
  /** The target shape as heights (1 = top); empty for a neutral tone. */
  readonly target: readonly number[]
  /** The owner's voice; omit before they speak. */
  readonly voice?: readonly number[]
  /** Before recording the target is not drawn here (the respelling's pitch line shows it). */
  readonly showTarget: boolean
  /** The syllable's place in the reply: a result's traces draw in this order. */
  readonly order?: number
}

export const ToneContour = memo(function ToneContour({ target, voice, showTarget, order = 0 }: ToneContourProps) {
  const c = useColors()
  const { width, height, stroke, dot, pitch } = CONTOUR
  const dots = useMemo(
    () => (showTarget ? polylineDots(contourPoints(target, width, height, dot), pitch) : []),
    [target, showTarget, width, height, dot, pitch],
  )
  const strokes = useMemo(() => (voice === undefined ? [] : polylineStrokes(contourPoints(voice, width, height, stroke), stroke)), [voice, width, height, stroke])
  // A new voice contour mounts a new wipe, so each trace draws once; re-renders never replay it.
  const trace = useMemo(() => {
    if (voice === undefined) return undefined
    traces += 1
    return { key: traces, entrance: entranceOf('trace', order, 0, isReducedMotion()) }
  }, [voice, order])
  return (
    <View layout={{ width, height }} isUserInteractionEnabled={false}>
      {dots.map(([x, y], i) => (
        <View
          key={`d${i}`}
          layout={{ position: 'absolute', left: x - dot / 2, top: y - dot / 2, width: dot, height: dot }}
          style={{ background: c.inkQuiet, cornerRadius: dot / 2 }}
        />
      ))}
      {trace !== undefined ? (
        <MotionViewHost key={trace.key} entrance={trace.entrance} layout={{ position: 'absolute', left: 0, top: 0, width, height }} isUserInteractionEnabled={false}>
          {strokes.map((s, i) => (
            <View
              key={`s${i}`}
              layout={{ position: 'absolute', left: s.left, top: s.top, width: s.width, height: s.height }}
              style={{ background: c.ink, cornerRadius: stroke / 2, rotate: s.rotate }}
            />
          ))}
        </MotionViewHost>
      ) : null}
    </View>
  )
})
