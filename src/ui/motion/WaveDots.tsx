// The waiting signal: a wave of light travelling across a row of dots while Ting connects or checks.
// It replaces every spinner. It runs natively (a repeating Core Animation keyframe per dot).

import { memo, useLayoutEffect, useRef } from 'react'
import { View } from 'nitro-ui-renderer'
import { setWave } from './animate'
import { MotionViewHost, type MotionView } from './native'

export interface WaveDotsProps {
  readonly color: number
  /** Number of dots. Default 3. */
  readonly count?: number
  /** Dot diameter. Default 4. */
  readonly dot?: number
  readonly gap?: number
  /** Run the wave (true) or show still dots (false). */
  readonly active?: boolean
}

export const WaveDots = memo(function WaveDots({ color, count = 3, dot = 4, gap = 4, active = true }: WaveDotsProps) {
  const ref = useRef<MotionView | null>(null)
  useLayoutEffect(() => {
    setWave(ref.current, active)
    return () => setWave(ref.current, false)
  }, [active, count])
  const dots = []
  for (let i = 0; i < count; i++) {
    dots.push(
      <View key={i} layout={{ width: dot, height: dot }} style={{ background: color, cornerRadius: dot / 2 }} />,
    )
  }
  return (
    <MotionViewHost ref={ref} layout={{ flexDirection: 'row', alignItems: 'center', gap }} isUserInteractionEnabled={false}>
      {dots}
    </MotionViewHost>
  )
})
