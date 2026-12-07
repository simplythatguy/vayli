// Listen control (13.5): the hero control on Live. 64 tall, fills the bar between the two icon buttons.
// Its look comes from the engine's real state, never from its own toggle (principle 2).
//
// The level meter reads the real input level. It can be fed two ways:
// - `levels` prop: 0–1, one per bar (or one number for all). The bars are moved with native setFrame in a
//   layout effect, so a level change re-renders only this component, not the bars.
// - `subscribeLevels`: the engine pushes levels straight to the bars with no React render at all. Prefer
//   this at display rate.
// Bars rise on the next frame and fall over 120 ms (`meterRelease`); with Reduce Motion they jump.

import { memo, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { AnimationCurve, Text, View, type ViewRef, type ViewSpec } from 'nitro-ui-renderer'
import { color, en, motion, size, space } from '../theme/tokens'
import { a11yProps } from './a11y'
import { transparent } from './color'
import { Icon, type IconName } from './Icon'
import { meterBarFrame, meterHeights, meterWidth } from './math'
import { useMorph } from './morph'
import { forcedPressStyle, usePress } from './press'
import { isReducedMotion } from './settings'
import { Spinner } from './Spinner'

export type ListenState = 'listening' | 'paused' | 'connecting' | 'reconnecting' | 'action'

export interface ListenControlProps {
  readonly state: ListenState
  readonly levels?: readonly number[] | number
  /** Push levels without React: called once with a setter; return an unsubscribe. */
  readonly subscribeLevels?: (setLevels: (levels: readonly number[] | number) => void) => () => void
  /** For `action`: the fix the control offers ("Add your key", "Allow microphone", "Open Settings"). */
  readonly actionLabel?: string
  readonly actionIcon?: IconName
  readonly onPress?: () => void
  readonly forcePressed?: boolean
}

const BORDER = 1.5
const PAUSED_RADIUS = 20

const QUIET = meterHeights(undefined)

/** Five bars that never re-render; `apply` moves them. */
const Meter = memo(function Meter({ register }: { readonly register: (index: number, view: ViewSpec | null) => void }) {
  return (
    <View layout={{ width: meterWidth(), height: size.meter.max }} isUserInteractionEnabled={false}>
      {QUIET.map((h, i) => {
        const f = meterBarFrame(i, h)
        return (
          <View
            key={i}
            ref={(v: ViewSpec | null) => register(i, v)}
            layout={{ position: 'absolute', left: f.x, top: f.y, width: f.width, height: f.height }}
            style={{ background: color.onPrimary, cornerRadius: size.meter.width / 2 }}
          />
        )
      })}
    </View>
  )
})

export const ListenControl = memo(function ListenControl(props: ListenControlProps) {
  const { state, levels, subscribeLevels, actionLabel, actionIcon, onPress } = props
  const ref = useRef<ViewRef | null>(null)
  const bars = useRef<(ViewSpec | null)[]>([])
  const shown = useRef<number[]>(QUIET.slice())

  const register = useCallback((index: number, view: ViewSpec | null) => {
    bars.current[index] = view
  }, [])

  const apply = useCallback((next: readonly number[] | number | undefined) => {
    const heights = meterHeights(next)
    for (let i = 0; i < heights.length; i++) {
      const bar = bars.current[i]
      const h = heights[i]!
      const before = shown.current[i]!
      if (bar == null || h === before) continue
      shown.current[i] = h
      const frame = meterBarFrame(i, h)
      if (h > before || isReducedMotion()) {
        bar.setFrame(frame)
      } else {
        bar.animate(motion.meterRelease, AnimationCurve.EaseOut, () => bar.setFrame(frame)).startAnimation()
      }
    }
  }, [])

  const metering = state === 'listening'
  useLayoutEffect(() => {
    apply(metering ? levels : undefined)
  }, [apply, metering, levels])

  useEffect(() => {
    if (!metering || subscribeLevels === undefined) return
    return subscribeLevels(apply)
  }, [apply, metering, subscribeLevels])

  const paused = state === 'paused'
  const fill = paused ? transparent : color.primary
  const cornerRadius = paused ? PAUSED_RADIUS : size.listenControl / 2
  useMorph(ref, { radius: cornerRadius, fill }, motion.listenMorph, motion.fastEffects)

  const press = { onPress, rest: fill, lightFill: !paused }
  const recognizers = usePress(press)
  const forced = props.forcePressed === true ? forcedPressStyle(press) : undefined
  const ink = paused ? color.ink : color.onPrimary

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
        flex: 1,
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
        borderColor: paused ? color.outline : color.primary,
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
      {/* The meter stays mounted so its bar views keep their identity; out of flow and invisible when not listening. */}
      <View layout={{ position: metering ? 'relative' : 'absolute' }} style={{ opacity: metering ? 1 : 0 }}>
        <Meter register={register} />
      </View>
      {state === 'connecting' || state === 'reconnecting' ? <Spinner color={ink} a11y={{ hidden: true }} /> : null}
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
    </View>
  )
})
