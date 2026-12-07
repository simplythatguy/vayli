// Pitch line (DESIGN-SYSTEM.md section 6): the tone of one respelled syllable as a small drawn stroke.
// Flat (1), rising (2), dip (3), falling (4), nothing (neutral). 10 × 5 over the transcript ruby,
// 16 × 8 on speaking cards and in the word sheet.
//
// Drawn with one or two thin rotated Views with round caps. The geometry for every tone and size is
// computed once at module load, so a caption update allocates nothing here; the component is memoised
// on (tone, size, colour).

import { memo } from 'react'
import { View, type LayoutLength } from 'nitro-ui-renderer'
import { pitchLine, pitchSegments, type PitchSize } from './layout'

interface SegmentLayout {
  readonly layout: {
    readonly position: 'absolute'
    readonly left: LayoutLength
    readonly top: LayoutLength
    readonly width: LayoutLength
    readonly height: LayoutLength
  }
  readonly rotate: number
}

const TONES = [1, 2, 3, 4] as const

function build(sizeName: PitchSize): Readonly<Record<number, readonly SegmentLayout[]>> {
  const { width, height, stroke } = pitchLine[sizeName]
  const out: Record<number, readonly SegmentLayout[]> = {}
  for (const tone of TONES) {
    out[tone] = pitchSegments(tone, width, height, stroke).map((s) => ({
      layout: { position: 'absolute', left: s.left, top: s.top, width: s.width, height: s.height },
      rotate: s.rotate,
    }))
  }
  return out
}

const SHAPES: Readonly<Record<PitchSize, Readonly<Record<number, readonly SegmentLayout[]>>>> = {
  ruby: build('ruby'),
  large: build('large'),
}
const BOXES = {
  ruby: { width: pitchLine.ruby.width, height: pitchLine.ruby.height },
  large: { width: pitchLine.large.width, height: pitchLine.large.height },
} as const
const NONE: readonly SegmentLayout[] = []

export interface PitchLineProps {
  /** 1–4; anything else (neutral 5, unknown 0) draws nothing but keeps the box. */
  readonly tone: number
  readonly size?: PitchSize
  readonly color: number
}

export const PitchLine = memo(function PitchLine({ tone, size = 'ruby', color }: PitchLineProps) {
  const segments = SHAPES[size][tone] ?? NONE
  const radius = pitchLine[size].stroke / 2
  return (
    <View layout={BOXES[size]} isUserInteractionEnabled={false}>
      {segments.map((s, i) => (
        <View key={i} layout={s.layout} style={{ background: color, cornerRadius: radius, rotate: s.rotate }} />
      ))}
    </View>
  )
})
