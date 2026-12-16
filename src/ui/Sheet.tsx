// Bottom sheet (13.8): full width, `raised`, top corners 28, a 32 × 4 handle centred in a 48 zone, content
// inset 24, bottom padding = safe area + 16. Hugs its content up to 90% of the screen; put a ScrollView
// inside for longer content.
//
// Motion (docs/MOTION.md, "Word sheet"): the page behind recedes by defocus and dim only (blur 5, the page colour at 40%),
// never by shrinking, so the transcript is still there, further away. The panel comes into focus where it
// rests: no slide, no scale. Leaving, it goes out of focus while the page refocuses.
// Close: a downward swipe past 25% of its height or faster than 800 pt/s, a tap on the page behind, the
// handle, or VoiceOver's escape (two-finger scrub). Reduce Motion: the panel fades in place and the page dims without blur.

import { memo, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  View,
  useSafeAreaInsets,
  type ViewRef,
} from 'nitro-ui-renderer'
import { choreo, radius, size, space } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { GlassSurface } from './Glass'
import { stepIn, stepOut } from './motion/animate'
import { Depth } from './motion/Depth'
import { usePresence } from './motion/hooks'
import { setEscape } from 'app-motionkit'
import { focusModal, MotionViewHost, restoreFocus, type MotionView } from './motion/native'
import { useOverlayBack } from './overlayBack'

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
  const c = useColors()
  const handleTap = useMemo(() => new TapGestureRecognizer(), [])
  handleTap.onTap = () => onHandlePress?.()
  return (
    <GlassSurface
      layout={{ flexShrink: 1, paddingHorizontal: size.sheetPadding, paddingBottom: bottomInset + space.s16 }}
      kind="sheet"
      cornerRadius={radius.extraLarge}
      maskedCorners={['topLeft', 'topRight']}
    >
      <View
        gestureRecognizers={[handleTap]}
        layout={{ height: size.sheetHandle.zone, alignItems: 'center', justifyContent: 'center' }}
        {...a11yProps({ label: 'Close', role: 'button' })}
      >
        <View
          layout={{ width: size.sheetHandle.width, height: size.sheetHandle.height }}
          style={{ background: c.inkQuiet, cornerRadius: size.sheetHandle.height / 2 }}
        />
      </View>
      {children}
    </GlassSurface>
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

/**
 * Screen-reader focus for a modal layer: while `open`, focus is inside `layer` and VoiceOver's escape (the two-finger
 * scrub) inside `panel` calls `close.current`; when it closes (or unmounts open), focus returns to what had it before.
 */
export function useScreenReaderFocus(
  layer: { readonly current: ViewRef | null },
  panel: { readonly current: MotionView | null },
  open: boolean,
  close: { readonly current: () => void },
): void {
  useLayoutEffect(() => {
    if (!open || layer.current === null) return
    focusModal(layer.current)
    const escapes = panel.current
    if (escapes !== null) setEscape(escapes, () => close.current())
    return () => {
      if (escapes !== null) setEscape(escapes, undefined)
      restoreFocus()
    }
  }, [open, layer, panel, close])
}

/** A modal sheet over the screen. Render it last inside a full-screen container. */
export function Sheet({ visible, onClose, children, label }: SheetProps) {
  const mounted = usePresence(visible, LEAVE_MS)
  const insets = useSafeAreaInsets()
  const panel = useRef<MotionView | null>(null)
  const layer = useRef<ViewRef | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // The panel comes into focus where it rests and goes out of focus to leave: no slide, no scale.
  // (stepIn and stepOut reduce to an opacity change under Reduce Motion.)
  useLayoutEffect(() => {
    if (!mounted) return
    if (visible) stepIn(panel.current, 'sheet')
    else stepOut(panel.current, 'sheetLeave')
  }, [visible, mounted])

  // The screen reader (section 12): focus moves into the sheet as it opens and goes back to what opened it (the
  // tapped word) as it starts to leave. Only the sheet can be reached while it is open; the escape gesture closes it.
  useScreenReaderFocus(layer, panel, visible && mounted, closeRef)
  // Android's Back closes the sheet, not the screen under it.
  useOverlayBack(visible, () => closeRef.current())

  const behindTap = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => closeRef.current()
    return tap
  }, [])

  // A downward swipe closes the sheet. The panel does not follow the finger (nothing slides); it goes out of
  // focus once the swipe is long or fast enough.
  const drag = useMemo(() => {
    const pan = new PanGestureRecognizer()
    pan.onPan = (recognizer, view) => {
      if (recognizer.state !== GestureRecognizerState.Ended) return
      const ty = Math.max(0, recognizer.translation(view).y)
      const height = view.getFrame().height
      const fast = recognizer.velocity(view).y > DISMISS_VELOCITY
      if (fast || ty > height * DISMISS_FRACTION) closeRef.current()
    }
    pan.gestureRecognizerShouldBegin = (recognizer, view) => {
      const t = recognizer.translation(view)
      return t.y > 0 && Math.abs(t.y) > Math.abs(t.x)
    }
    return pan
  }, [])

  if (!mounted) return null
  return (
    <View
      ref={layer}
      layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'flex-end' }}
      {...a11yProps(visible ? { modal: true, ...(label === undefined ? {} : { label }) } : { hidden: true })}
    >
      <Depth deep={visible} step="depth" leaveStep="sheetLeave" gestureRecognizers={[behindTap]} />
      <View gestureRecognizers={[drag]} layout={{ maxHeight: `${size.sheetMaxHeightRatio * 100}%` }}>
        <MotionViewHost ref={panel} layout={{ flexShrink: 1 }}>
          <SheetSurface onHandlePress={onClose} bottomInset={insets.bottom}>
            <MotionViewHost layout={{ flexShrink: 1 }}>
              {children}
            </MotionViewHost>
          </SheetSurface>
        </MotionViewHost>
      </View>
    </View>
  )
}
