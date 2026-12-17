// Listen control (13.5): the hero control on Live. 64 tall, fills the bar between the two icon buttons.
// Its look comes from the engine's real state, never from its own toggle (principle 2).
//
// The meter moves only with what the microphone hears (owner, 2026-12-07: "this should move in response to the souns
// being made, with amplitude etc, not a constant animation for anytime someone is speaking" and "just be dots when no
// one is speaking"). Each bar is one frequency band of the engine's meter feed (`MeterFrame`, about 30 a second),
// pushed straight to the bar views with `subscribeMeter`: no React render, no envelope, no loop. Each update eases
// the bars to their new heights over one feed interval (`meterFollow`), so the updates join into one continuous
// movement; when nobody is speaking they settle into five still dots (`meterSettle`) and rise with the first
// syllable. A fixed `meter` prop draws one frame (Gallery, fixtures). Reduce Motion: the bars jump.
//
// Motion (docs/MOTION.md, "Listen control"): one object that changes state, never a swap of controls.
// The five dots are always the same five views: still while listening in silence, carrying a wave of
// light while connecting or reconnecting, following the voice's bands while someone speaks. Paused
// re-rounds to 20 and lets go of its fill (critically damped, no bounce). The content refocuses on each
// state change: the new label resolves out of a soft blur.

import { memo, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { AnimationCurve, View, type ViewRef, type ViewSpec } from 'nitro-ui-renderer'
import { Text } from './Text'
import { en, motion, size, space } from '../theme/tokens'
import { useColors, useMaterial } from '../theme/scheme'
import { a11yProps } from './a11y'
import { transparent, withAlpha } from './color'
import { Icon, type IconName } from './Icon'
import { meterBarFrame, meterHeights, meterTargets, meterWidth, type MeterFrame } from './math'
import { setWave, stepIn } from './motion/animate'
import { useChange } from './motion/hooks'
import { MotionViewHost, type MotionView } from './motion/native'
import { useMorph } from './morph'
import { forcedPressStyle, usePress } from './press'
import { isReducedMotion, useReducedTransparency } from './settings'
import { canBlurBehind } from './Material'

export type ListenState = 'listening' | 'paused' | 'connecting' | 'reconnecting' | 'action'

export interface ListenControlProps {
  readonly state: ListenState
  /** One fixed frame (Gallery, fixtures). Live uses `subscribeMeter`. */
  readonly meter?: MeterFrame
  /** The engine's meter feed, pushed to the bars without React: called once with a setter; return an unsubscribe. */
  readonly subscribeMeter?: (set: (frame: MeterFrame) => void) => () => void
  /** For `action`: the fix the control offers ("Add your key", "Allow microphone", "Open Settings"). */
  readonly actionLabel?: string
  readonly actionIcon?: IconName
  readonly onPress?: () => void
  readonly forcePressed?: boolean
}

const BORDER = 1.5
const PAUSED_RADIUS = 20

const QUIET = meterHeights(undefined)

/** Five bars that never re-render; `apply` moves them. `waiting` runs the wave of light across them. */
const Meter = memo(function Meter({
  register,
  waiting,
}: {
  readonly register: (index: number, view: ViewSpec | null) => void
  readonly waiting: boolean
}) {
  const c = useColors()
  const ref = useRef<MotionView | null>(null)
  useLayoutEffect(() => {
    setWave(ref.current, waiting)
  }, [waiting])
  return (
    <MotionViewHost ref={ref} layout={{ width: meterWidth(), height: size.meter.max }} isUserInteractionEnabled={false}>
      {QUIET.map((h, i) => {
        const f = meterBarFrame(i, h)
        return (
          <View
            key={i}
            ref={(v: ViewSpec | null) => register(i, v)}
            layout={{ position: 'absolute', left: f.x, top: f.y, width: f.width, height: f.height }}
            style={{ background: c.onPrimary, cornerRadius: size.meter.width / 2 }}
          />
        )
      })}
    </MotionViewHost>
  )
})

export const ListenControl = memo(function ListenControl(props: ListenControlProps) {
  const c = useColors()
  const { state, meter, subscribeMeter, actionLabel, actionIcon, onPress } = props
  const ref = useRef<ViewRef | null>(null)
  const bars = useRef<(ViewSpec | null)[]>([])
  const shown = useRef<number[]>(QUIET.slice())

  const register = useCallback((index: number, view: ViewSpec | null) => {
    bars.current[index] = view
  }, [])

  const apply = useCallback((next: MeterFrame | undefined) => {
    const heights = meterTargets(next)
    const resting = heights.every((h) => h === QUIET[0])
    const reduced = isReducedMotion()
    for (let i = 0; i < heights.length; i++) {
      const bar = bars.current[i]
      const h = heights[i]!
      if (bar == null || h === shown.current[i]) continue
      shown.current[i] = h
      const frame = meterBarFrame(i, h)
      if (reduced) bar.setFrame(frame)
      else if (resting) bar.animate(motion.meterSettle, AnimationCurve.EaseOut, () => bar.setFrame(frame)).startAnimation()
      else bar.animate(motion.meterFollow, AnimationCurve.Linear, () => bar.setFrame(frame)).startAnimation()
    }
  }, [])

  const metering = state === 'listening'
  useLayoutEffect(() => {
    apply(metering ? meter : undefined)
  }, [apply, metering, meter])

  useEffect(() => {
    if (!metering || subscribeMeter === undefined) return
    return subscribeMeter(apply)
  }, [apply, metering, subscribeMeter])

  const waiting = state === 'connecting' || state === 'reconnecting'
  const dotsShown = metering || waiting
  const content = useRef<MotionView | null>(null)
  useChange(state, () => {
    // The label and icon change in this frame. The new content refocuses out of a soft blur; no cross-fade,
    // because the row re-centres and a cross-fade would show the old label as a ghost over the new one.
    stepIn(content.current, 'stateChange')
  })

  const paused = state === 'paused'
  // The primary stays solid (`material.<scheme>.primary.alpha` 1): the one filled control stays unmistakable.
  // A value under 1 tries a trace of translucency where the material can blur (docs/design/built/glass/README.md).
  useReducedTransparency()
  const primaryAlpha = useMaterial().primary.alpha
  const primary = primaryAlpha < 1 && canBlurBehind() ? withAlpha(c.primary, primaryAlpha) : c.primary
  const fill = paused ? transparent : primary
  const cornerRadius = paused ? PAUSED_RADIUS : size.listenControl / 2
  useMorph(ref, { radius: cornerRadius, fill }, motion.listenMorph, motion.fastEffects)

  const press = { onPress, rest: fill, lightFill: !paused }
  const recognizers = usePress(press)
  const forced = props.forcePressed === true ? forcedPressStyle(press) : undefined
  const ink = paused ? c.ink : c.onPrimary

  const label =
    state === 'paused'
      ? 'Paused'
      : state === 'connecting'
        ? 'Connecting'
        : state === 'reconnecting'
          ? 'Reconnecting'
          : state === 'action'
            ? actionLabel ?? ''
            : undefined

  return (
    <View
      ref={ref}
      gestureRecognizers={recognizers}
      layout={{
        // Grows from its own size (not `flex: 1`, whose zero basis collapses it to its border in a column parent).
        flexGrow: 1,
        height: size.listenControl,
        borderWidth: BORDER,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.s8,
        paddingHorizontal: space.s16,
      }}
      style={{
        background: forced?.background ?? fill,
        // Only the paused outline is a border: a border in the resting fill stayed white around the pressed fill.
        borderColor: paused ? c.outline : transparent,
        cornerRadius,
        cornerCurve: 'continuous',
        scale: forced?.scale,
      }}
      {...a11yProps({
        label: state === 'listening' ? 'Listening' : label,
        role: state === 'listening' || state === 'paused' ? 'toggle' : 'button',
        state: { checked: state === 'listening' ? true : state === 'paused' ? false : undefined, busy: state === 'connecting' || state === 'reconnecting' },
      })}
    >
      <MotionViewHost
        ref={content}
        layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s8 }}
        isUserInteractionEnabled={false}
      >
        {/* The meter stays mounted so its bar views keep their identity; out of flow and invisible when hidden. */}
        <View layout={{ position: dotsShown ? 'relative' : 'absolute' }} style={{ opacity: dotsShown ? 1 : 0 }}>
          <Meter register={register} waiting={waiting} />
        </View>
        {state === 'paused' ? <Icon name="micOff" size={size.iconSmall} color={ink} /> : null}
        {state === 'action' && actionIcon !== undefined ? <Icon name={actionIcon} size={size.iconSmall} color={ink} /> : null}
        {label !== undefined ? (
          <Text
            fontSize={en.button.size}
            lineHeight={en.button.lineHeight}
            fontWeight={en.button.weight}
            color={ink}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            {label}
          </Text>
        ) : null}
      </MotionViewHost>
    </View>
  )
})
