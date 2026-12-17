// Menu (13.9): 232 wide, `raised`, radius 20, inset 8. Rows 52 with 12 side padding, a 24 icon, a 14 gap
// and an `en.body` label; a pressed row fills `ink` at 10% at radius 12 (20 − 8, concentric).
// Anchored above its trigger with 8 between, end-aligned. Closes on choice, outside tap or VoiceOver's escape.
//
// An optional top row (the quick view on Live and History, calm transcript 14.3) sits above the rows; tapping it
// does not close the menu. Motion (docs/MOTION.md, "Menu"): no scrim, the page stays sharp (13.9); the panel comes into focus where it rests, rows and all at once. No scale and no movement. It leaves by
// going out of focus.

import { memo, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { TapGestureRecognizer, View, type LayoutLength, type ViewRef } from 'nitro-ui-renderer'
import { Text } from './Text'
import { scaled, useUiTextScale } from './textSize'
import { choreo, en, radius, size } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { GlassSurface } from './Glass'
import { Icon, type IconName } from './Icon'
import { stepIn, stepOut } from './motion/animate'
import { Depth } from './motion/Depth'
import { usePresence } from './motion/hooks'
import { MotionViewHost, type MotionView } from './motion/native'
import { Reveal } from './motion/Reveal'
import { useScreenReaderFocus } from './Sheet'
import { forcedPressStyle, usePress } from './press'
import { useOverlayBack } from './overlayBack'

export interface MenuItem {
  readonly key: string
  readonly label: string
  readonly icon?: IconName
  readonly destructive?: boolean
}

const ROW_RADIUS = radius.largeIncreased - size.menuInset
const MENU_MAX_WIDTH = 350

const MenuRow = memo(function MenuRow({
  item,
  onChoose,
  forcePressed,
}: {
  readonly item: MenuItem
  readonly onChoose: (key: string) => void
  readonly forcePressed?: boolean
}) {
  const c = useColors()
  const press = { onPress: () => onChoose(item.key), scale: false }
  const recognizers = usePress(press)
  const forced = forcePressed === true ? forcedPressStyle(press) : undefined
  const ink = item.destructive === true ? c.error : c.ink
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ minHeight: size.menuRow, paddingHorizontal: 12, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 14 }}
      style={{ background: forced?.background, cornerRadius: ROW_RADIUS }}
      {...a11yProps({ label: item.label, role: 'button' })}
    >
      {item.icon !== undefined ? <Icon name={item.icon} color={ink} /> : null}
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} color={ink} layout={{ flexShrink: 1 }} iosRenderer="label">
        {item.label}
      </Text>
    </View>
  )
})

export interface MenuSurfaceProps {
  /** Drawn above the rows (the quick view); its taps leave the menu open. */
  readonly top?: ReactNode
  readonly items: readonly MenuItem[]
  readonly onChoose: (key: string) => void
  /** Gallery only: draw this row pressed. */
  readonly pressedKey?: string
}

/** The menu panel alone, without overlay. `animateRows` brings its rows into focus in order. */
export const MenuSurface = memo(function MenuSurface({
  items,
  onChoose,
  pressedKey,
  top,
  animateRows = false,
}: MenuSurfaceProps & { readonly animateRows?: boolean }) {
  // Wider with the system text size, up to the screen's margins (iPhone 14: 390 − 2 × 20); rows wrap past that.
  const width = Math.min(scaled(size.menuWidth, useUiTextScale()), MENU_MAX_WIDTH)
  return (
    <GlassSurface
      layout={{ width, padding: size.menuInset }}
      kind="surface"
      cornerRadius={radius.largeIncreased}
    >
      {top}
      {items.map((item, i) => (
        <Reveal key={item.key} step="menuItem" order={i} play={animateRows}>
          <MenuRow item={item} onChoose={onChoose} forcePressed={item.key === pressedKey} />
        </Reveal>
      ))}
    </GlassSurface>
  )
})

export interface MenuProps {
  readonly visible: boolean
  readonly items: readonly MenuItem[]
  readonly onChoose: (key: string) => void
  readonly onClose: () => void
  /** Distance from the container's right and bottom edges to the menu's corner (trigger top − 8). */
  readonly right: LayoutLength
  readonly bottom: LayoutLength
  /** A row above the items that keeps the menu open when tapped (the quick view). */
  readonly top?: ReactNode
}

const LEAVE_MS = Math.round(choreo.menuLeave.duration * 1000)

/** A menu over the screen with an outside-tap catcher. Render it last in a full-screen container. */
export function Menu({ visible, items, onChoose, onClose, right, bottom, top }: MenuProps) {
  const mounted = usePresence(visible, LEAVE_MS)
  const panel = useRef<MotionView | null>(null)
  const layer = useRef<ViewRef | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // The screen reader: focus moves into the menu and goes back to its trigger when it closes; only the menu is
  // reachable, and the escape gesture closes it.
  useScreenReaderFocus(layer, panel, visible && mounted, closeRef)
  // Android's Back closes the menu, not the screen under it.
  useOverlayBack(visible, () => closeRef.current())

  // The panel comes into focus where it rests, its rows with it (no grow, no corner origin, no cascade), and
  // goes out of focus to leave.
  useLayoutEffect(() => {
    if (!mounted) return
    if (visible) stepIn(panel.current, 'menu')
    else stepOut(panel.current, 'menuLeave')
  }, [visible, mounted])

  const outside = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => closeRef.current()
    return tap
  }, [])

  if (!mounted) return null
  return (
    <View
      ref={layer}
      layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
      {...a11yProps(visible ? { modal: true, label: 'Menu' } : { hidden: true })}
    >
      <Depth deep={visible} step="menuDepth" leaveStep="menuLeave" gestureRecognizers={[outside]} />
      <MotionViewHost ref={panel} layout={{ position: 'absolute', right, bottom }}>
        <MenuSurface
          top={top}
          items={items}
          onChoose={(key) => {
            onChoose(key)
            onClose()
          }}
        />
      </MotionViewHost>
    </View>
  )
}
