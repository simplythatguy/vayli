// Snackbar (13.14): `raisedHigh`, radius 16, min height 48 (68 for two lines), padding 16 / 8. Message
// `en.secondary` `inkSecondary`; one text action in `ink`. With an action it stays until acted on or
// replaced; without one it leaves after 6 s. Announced politely. Never for errors that stop translation.
// Place it 20 from the sides and 8 above the bottom bar. It comes into focus where it sits (`choreo.snackbar`):
// no rise, no slide. A new message re-runs the arrival.

import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import { Text } from 'nitro-ui-renderer'
import { en, motion, radius, size, space } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { stepIn } from './motion/animate'
import { MotionViewHost, type MotionView } from './motion/native'
import { TextButton } from './TextButton'

export interface SnackbarProps {
  readonly message: string
  readonly actionLabel?: string
  readonly onAction?: () => void
  /** Called 6 s after it appears when it has no action. */
  readonly onTimeout?: () => void
  /** Gallery: skip the entrance and the timer. */
  readonly static?: boolean
}

export const Snackbar = memo(function Snackbar({ message, actionLabel, onAction, onTimeout, static: still = false }: SnackbarProps) {
  const c = useColors()
  const ref = useRef<MotionView | null>(null)
  const timeoutRef = useRef(onTimeout)
  timeoutRef.current = onTimeout

  useLayoutEffect(() => {
    if (still) return
    stepIn(ref.current, 'snackbar')
  }, [message, still])

  const hasAction = actionLabel !== undefined
  useEffect(() => {
    if (hasAction || still) return
    const id = setTimeout(() => timeoutRef.current?.(), motion.snackbarAutoDismiss * 1000)
    return () => clearTimeout(id)
  }, [message, hasAction, still])

  return (
    <MotionViewHost
      ref={ref}
      layout={{
        minHeight: size.snackbar.minHeight,
        paddingHorizontal: size.snackbar.padding,
        paddingVertical: space.s4,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s12,
      }}
      style={{ background: c.raisedHigh, cornerRadius: radius.large, cornerCurve: 'continuous' }}
      {...a11yProps({ label: message, live: 'polite' })}
    >
      <Text
        fontSize={en.secondary.size}
        lineHeight={en.secondary.lineHeight}
        color={c.inkSecondary}
        numberOfLines={2}
        layout={{ flex: 1, paddingVertical: space.s4 }}
      >
        {message}
      </Text>
      {hasAction ? <TextButton label={actionLabel} onPress={onAction} /> : null}
    </MotionViewHost>
  )
})
