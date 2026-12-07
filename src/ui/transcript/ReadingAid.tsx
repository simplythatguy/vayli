// The reading aid drawn above a word: the respelled syllables, each with its pitch line, and/or pinyin.
// Respellings are shown exactly as the learning core spells them (plain a–z and hyphens); the kit never
// adds a tone accent. Pinyin keeps its own tone marks and has no pitch line.
//
// Motion (docs/MOTION.md, "Reading aid"): when a New word turns final the aid comes into focus over it,
// and each pitch line then draws itself left to right, syllable after syllable, the way the voice moved.

import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { readingAid, type TypeStyle } from '../../theme/tokens'
import { setLook, stepIn, stepOut } from '../motion/animate'
import { MotionViewHost, type MotionView } from '../motion/native'
import { entranceOf, stepOf } from '../motion/timing'
import { isReducedMotion } from '../settings'
import { pitchLine, type AidContent, type PitchSize } from './layout'
import { PitchLine } from './PitchLine'

type Syllables = NonNullable<AidContent['syllables']>

function Line({ text, style, ink }: { readonly text: string; readonly style: TypeStyle; readonly ink: number }) {
  return (
    <Text
      fontSize={style.size}
      lineHeight={style.lineHeight}
      fontWeight={style.weight}
      color={ink}
      numberOfLines={1}
      iosRenderer="core-text"
    >
      {text}
    </Text>
  )
}

export interface RespelledSyllablesProps {
  readonly syllables: Syllables
  readonly ink: number
  /** 'ruby' over transcript words (14 pt, 10 × 5 lines); 'large' in the word sheet (22 pt, 16 × 8). */
  readonly size?: PitchSize
  /** Type style override; defaults to `readingAid.ruby` / `readingAid.inline` by size. */
  readonly type?: TypeStyle
  /** Draw each pitch line in when it mounts, one syllable after another (word sheet, speaking card). */
  readonly drawIn?: boolean
  /** Extra delay before the first pitch line draws, seconds. */
  readonly drawDelay?: number
  /** Receives each pitch line's motion view, for a caller that draws them in later (the transcript aid). */
  readonly pitchRef?: (index: number, view: MotionView | null) => void
}

/** Syllables joined with "-", a pitch line centred over each. Reused by the word sheet and speaking cards. */
export const RespelledSyllables = memo(function RespelledSyllables({
  syllables,
  ink,
  size = 'ruby',
  type,
  drawIn = false,
  drawDelay = 0,
  pitchRef,
}: RespelledSyllablesProps) {
  const style = type ?? (size === 'ruby' ? readingAid.ruby : readingAid.inline)
  const gap = pitchLine[size].gap
  const reduced = isReducedMotion()
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'flex-end' }}>
      {syllables.map((s, i) => (
        <View key={i} layout={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          {i > 0 ? <Line text={readingAid.joiner} style={style} ink={ink} /> : null}
          <View layout={{ alignItems: 'center', gap }}>
            <MotionViewHost
              ref={pitchRef === undefined ? undefined : (view: MotionView | null) => pitchRef(i, view)}
              entrance={drawIn ? entranceOf('pitch', i, drawDelay, reduced) : undefined}
              isUserInteractionEnabled={false}
            >
              <PitchLine tone={s.tone} size={size} color={ink} />
            </MotionViewHost>
            <Line text={s.text} style={style} ink={ink} />
          </View>
        </View>
      ))}
    </View>
  )
})

export interface AidStackProps {
  readonly content: AidContent
  readonly ink: number
  readonly secondInk: number
  readonly visible: boolean
  /** Animate showing and hiding (the live transcript). Otherwise the aid simply is or is not there. */
  readonly animate?: boolean
}

/** The ruby band content over a transcript word: respelling (with pitch lines) and/or pinyin. */
export const AidStack = memo(function AidStack({ content, ink, secondInk, visible, animate = false }: AidStackProps) {
  const { syllables, pinyin } = content
  const stack = useRef<MotionView | null>(null)
  const pitches = useRef<(MotionView | null)[]>([])
  const pitchRef = useMemo(() => (index: number, view: MotionView | null) => {
    pitches.current[index] = view
  }, [])
  const shown = useRef<boolean | null>(null)
  useLayoutEffect(() => {
    const view = stack.current
    const before = shown.current
    shown.current = visible
    if (before === null || !animate) {
      // First look, or a still context: no motion.
      setLook(view, visible ? {} : { opacity: 0 })
      return
    }
    if (before === visible) return
    if (visible) {
      stepIn(view, 'aid')
      // Each pitch line draws after the letters start to resolve, in syllable order.
      const aid = stepOf('aid')
      pitches.current.forEach((p, i) => stepIn(p, 'pitch', { order: i, delay: aid.delay ?? 0 }))
    } else {
      stepOut(view, 'aidLeave')
    }
  }, [visible, animate])
  return (
    <MotionViewHost ref={stack} layout={{ alignItems: 'center' }} isUserInteractionEnabled={false}>
      {syllables !== null ? <RespelledSyllables syllables={syllables} ink={ink} pitchRef={animate ? pitchRef : undefined} /> : null}
      {pinyin !== null ? (
        <Line
          text={pinyin}
          style={syllables !== null ? readingAid.rubySecond : readingAid.ruby}
          ink={syllables !== null ? secondInk : ink}
        />
      ) : null}
    </MotionViewHost>
  )
})
