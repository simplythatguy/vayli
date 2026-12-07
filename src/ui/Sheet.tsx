// Bottom sheet (13.8): full width, `raised`, top corners 28, a 32 × 4 handle centred in a 48 zone, content
// inset 24, bottom padding = safe area + 16. Hugs its content up to 90% of the screen; put a ScrollView
// inside for longer content.
//
// Motion (docs/MOTION.md, "Word sheet"): the page behind recedes: it defocuses (blur 5) and dims (black
// 40%) instead of sitting under a flat scrim, so the transcript is still there, further away. The panel
// glides up without changing shape on a curve that settles with no overshoot, and its content comes into
// focus a beat later. Leaving reverses it: the panel falls away and the page refocuses.
// Close: swipe down past 25% of its height or faster than 800 pt/s, tap the page behind, or tap the
// handle. Reduce Motion: the panel fades in place and the page dims without blur.

import { memo, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  View,
  useSafeAreaInsets,
} from 'nitro-ui-renderer'
import { choreo, color, radius, size, space } from '../theme/tokens'
import { a11yProps } from './a11y'
import { frameOf, setLook, stepIn, stepTo } from './motion/animate'
import { Depth } from './motion/Depth'
import { usePresence } from './motion/hooks'
import { MotionViewHost, type MotionView } from './motion/native'
import { isReducedMotion } from './settings'

const DISMISS_FRACTION = 0.25
const DISMISS_VELOCITY = 800

export interface SheetSurfaceProps {
  readonly children?: ReactNode
  /** Tap on the handle (the single-pointer close path; also the screen reader's "Close"). */
  readonly onHandlePress?: () => void
  /** Extra bottom padding, normally the bottom safe-area inset. */
  readonly bottomInset?: number
}

/** The sheet panel alone, without overlay or motion. The Gallery shows it in place. */
export const SheetSurface = memo(function SheetSurface({ children, onHandlePress, bottomInset = 0 }: SheetSurfaceProps) {
  const handleTap = useMemo(() => new TapGestureRecognizer(), [])
  handleTap.onTap = () => onHandlePress?.()
  return (
    <View
      layout={{ flexShrink: 1, paddingHorizontal: size.sheetPadding, paddingBottom: bottomInset + space.s16 }}
      style={{
        background: color.raised,
        cornerRadius: radius.extraLarge,
        maskedCorners: ['topLeft', 'topRight'],
        cornerCurve: 'continuous',
      }}
    >
      <View
        gestureRecognizers={[handleTap]}
        layout={{ height: size.sheetHandle.zone, alignItems: 'center', justifyContent: 'center' }}
        {...a11yProps({ label: 'Close', role: 'button' })}
      >
        <View
          layout={{ width: size.sheetHandle.width, height: size.sheetHandle.height }}
          style={{ background: color.inkQuiet, cornerRadius: size.sheetHandle.height / 2 }}
        />
      </View>
      {children}
    </View>
  )
})

export interface SheetProps {
  readonly visible: boolean
  /** Called when the owner dismisses it; set `visible` false in response. */
  readonly onClose: () => void
  readonly children?: ReactNode
  /** Spoken name of the sheet, e.g. the word it shows. */
  readonly label?: string
}

const LEAVE_MS = Math.round(choreo.sheetLeave.duration * 1000)

/** A modal sheet over the screen. Render it last inside a full-screen container. */
export function Sheet({ visible, onClose, children, label }: SheetProps) {
  const mounted = usePresence(visible, LEAVE_MS)
  const insets = useSafeAreaInsets()
  const panel = useRef<MotionView | null>(null)
  const content = useRef<MotionView | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    const p = panel.current
    if (!mounted) return
    const reduced = isReducedMotion()
    const height = frameOf(p).height
    if (visible) {
      if (reduced) {
        stepIn(p, { look: { opacity: 0 }, duration: 0.2, ease: 'settle' })
      } else {
        setLook(p, { translateY: height })
        stepTo(p, {}, 'sheet')
        stepIn(content.current, 'sheetContent')
      }
      return
    }
    if (reduced) stepTo(p, { opacity: 0 }, 'sheetLeave')
    else stepTo(p, { translateY: height }, 'sheetLeave')
  }, [visible, mounted])

  const behindTap = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => closeRef.current()
    return tap
  }, [])

  const drag = useMemo(() => {
    const pan = new PanGestureRecognizer()
    pan.onPan = (recognizer, view) => {
      const p = panel.current
      const ty = Math.max(0, recognizer.translation(view).y)
      if (recognizer.state === GestureRecognizerState.Changed) {
        setLook(p, { translateY: ty })
        return
      }
      if (recognizer.state !== GestureRecognizerState.Ended && recognizer.state !== GestureRecognizerState.Cancelled) return
      const height = view.getFrame().height
      const fast = recognizer.velocity(view).y > DISMISS_VELOCITY
      if (recognizer.state === GestureRecognizerState.Ended && (fast || ty > height * DISMISS_FRACTION)) {
        closeRef.current()
      } else {
        stepTo(p, {}, 'sheet')
      }
    }
    pan.gestureRecognizerShouldBegin = (recognizer, view) => {
      const t = recognizer.translation(view)
      return t.y > 0 && Math.abs(t.y) > Math.abs(t.x)
    }
    return pan
  }, [])

  if (!mounted) return null
  return (
    <View layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'flex-end' }}>
      <Depth deep={visible} step="depth" leaveStep="sheetLeave" gestureRecognizers={[behindTap]} />
      <View
        gestureRecognizers={[drag]}
        layout={{ maxHeight: `${size.sheetMaxHeightRatio * 100}%` }}
        {...a11yProps({ modal: true, label })}
      >
        <MotionViewHost ref={panel} layout={{ flexShrink: 1 }}>
          <SheetSurface onHandlePress={onClose} bottomInset={insets.bottom}>
            <MotionViewHost ref={content} layout={{ flexShrink: 1 }}>
              {children}
            </MotionViewHost>
          </SheetSurface>
        </MotionViewHost>
      </View>
    </View>
  )
}
