// Bottom sheet (13.8): full width, `raised`, top corners 28, a 32 × 4 handle centred in a 48 zone, content
// inset 24, bottom padding = safe area + 16. Hugs its content up to 90% of the screen; put a ScrollView
// inside for longer content. The page behind is covered with black at 60% (never grey).
// Open: slide up with `defaultSpatial`, scrim in with `defaultEffects`. Close: swipe down past 25% of its
// height or faster than 800 pt/s, tap the scrim, or tap the handle. Reduce Motion: fade instead of slide.

import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  View,
  useSafeAreaInsets,
  type ViewRef,
} from 'nitro-ui-renderer'
import { color, motion, radius, size, space } from '../theme/tokens'
import { a11yProps } from './a11y'
import { animateEffect, animateSpatial, exitMs } from './motion'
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
      layout={{ paddingHorizontal: size.sheetPadding, paddingBottom: bottomInset + space.s16 }}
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

/** A modal sheet over the screen. Render it last inside a full-screen container. */
export function Sheet({ visible, onClose, children, label }: SheetProps) {
  const [mounted, setMounted] = useState(visible)
  if (visible && !mounted) setMounted(true)
  const insets = useSafeAreaInsets()
  const scrim = useRef<ViewRef | null>(null)
  const panel = useRef<ViewRef | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    const s = scrim.current
    const p = panel.current
    if (!mounted || s === null || p === null) return
    const reduced = isReducedMotion()
    const height = p.getFrame().height
    if (visible) {
      s.opacity = 0
      animateEffect(s, motion.defaultEffects, () => {
        s.opacity = 1
      })
      if (reduced) {
        p.opacity = 0
        animateEffect(p, motion.defaultEffects, () => {
          p.opacity = 1
        })
      } else {
        p.setTranslation(0, height, 0)
        animateSpatial(p, motion.defaultSpatial, () => p.setTranslation(0, 0, 0))
      }
      return
    }
    animateEffect(s, motion.defaultEffects, () => {
      s.opacity = 0
    })
    if (reduced) {
      animateEffect(p, motion.defaultEffects, () => {
        p.opacity = 0
      })
    } else {
      animateSpatial(p, motion.defaultSpatial, () => p.setTranslation(0, height, 0))
    }
    const id = setTimeout(() => setMounted(false), Math.max(exitMs(motion.defaultSpatial), exitMs(motion.defaultEffects)))
    return () => clearTimeout(id)
  }, [visible, mounted])

  const scrimTap = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => closeRef.current()
    return tap
  }, [])

  const drag = useMemo(() => {
    const pan = new PanGestureRecognizer()
    pan.onPan = (recognizer, view) => {
      const ty = Math.max(0, recognizer.translation(view).y)
      if (recognizer.state === GestureRecognizerState.Changed) {
        view.setTranslation(0, ty, 0)
        return
      }
      if (recognizer.state !== GestureRecognizerState.Ended && recognizer.state !== GestureRecognizerState.Cancelled) return
      const height = view.getFrame().height
      const fast = recognizer.velocity(view).y > DISMISS_VELOCITY
      if (recognizer.state === GestureRecognizerState.Ended && (fast || ty > height * DISMISS_FRACTION)) {
        closeRef.current()
      } else {
        animateSpatial(view, motion.defaultSpatial, () => view.setTranslation(0, 0, 0))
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
      <View
        ref={scrim}
        gestureRecognizers={[scrimTap]}
        layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        style={{ background: color.scrim }}
        {...a11yProps({ hidden: true })}
      />
      <View
        ref={panel}
        gestureRecognizers={[drag]}
        layout={{ maxHeight: `${size.sheetMaxHeightRatio * 100}%` }}
        {...a11yProps({ modal: true, label })}
      >
        <SheetSurface onHandlePress={onClose} bottomInset={insets.bottom}>
          {children}
        </SheetSurface>
      </View>
    </View>
  )
}
