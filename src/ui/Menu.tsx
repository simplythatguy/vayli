// Menu (13.9): 232 wide, `raised`, radius 20, inset 8. Rows 52 with 12 side padding, a 24 icon, a 14 gap
// and an `en.body` label; a pressed row fills white 10% at radius 12 (20 − 8, concentric).
// Anchored above its trigger with 8 between, end-aligned. Closes on choice or outside tap.
//
// Motion (docs/MOTION.md, "Menu"): the word sheet's language at a smaller scale. The page behind recedes
// a little (blur 4, black 25%); the panel resolves out of the corner nearest the ⋯ button (from a soft
// blur and 97% size, never from nothing); its rows come into focus in order. It leaves by defocusing.

import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { TapGestureRecognizer, Text, View, type LayoutLength } from 'nitro-ui-renderer'
import { choreo, color, en, radius, size } from '../theme/tokens'
import { a11yProps } from './a11y'
import { Icon, type IconName } from './Icon'
import { frameOf, stepIn, stepOut } from './motion/animate'
import { Depth } from './motion/Depth'
import { usePresence } from './motion/hooks'
import { MotionViewHost, type MotionView } from './motion/native'
import { Reveal } from './motion/Reveal'
import { forcedPressStyle, usePress } from './press'

export interface MenuItem {
  readonly key: string
  readonly label: string
  readonly icon?: IconName
  readonly destructive?: boolean
}

const ROW_RADIUS = radius.largeIncreased - size.menuInset

const MenuRow = memo(function MenuRow({
  item,
  onChoose,
  forcePressed,
}: {
  readonly item: MenuItem
  readonly onChoose: (key: string) => void
  readonly forcePressed?: boolean
}) {
  const press = { onPress: () => onChoose(item.key), scale: false }
  const recognizers = usePress(press)
  const forced = forcePressed === true ? forcedPressStyle(press) : undefined
  const ink = item.destructive === true ? color.error : color.ink
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ height: size.menuRow, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 14 }}
      style={{ background: forced?.background, cornerRadius: ROW_RADIUS }}
      {...a11yProps({ label: item.label, role: 'button' })}
    >
      {item.icon !== undefined ? <Icon name={item.icon} color={ink} /> : null}
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} color={ink} numberOfLines={1} iosRenderer="core-text">
        {item.label}
      </Text>
    </View>
  )
})

export interface MenuSurfaceProps {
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
  animateRows = false,
}: MenuSurfaceProps & { readonly animateRows?: boolean }) {
  return (
    <View
      layout={{ width: size.menuWidth, padding: size.menuInset }}
      style={{ background: color.raised, cornerRadius: radius.largeIncreased, cornerCurve: 'continuous' }}
    >
      {items.map((item, i) => (
        <Reveal key={item.key} step="menuItem" order={i} play={animateRows}>
          <MenuRow item={item} onChoose={onChoose} forcePressed={item.key === pressedKey} />
        </Reveal>
      ))}
    </View>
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
}

const LEAVE_MS = Math.round(choreo.menuLeave.duration * 1000)

/** A menu over the screen with an outside-tap catcher. Render it last in a full-screen container. */
export function Menu({ visible, items, onChoose, onClose, right, bottom }: MenuProps) {
  const mounted = usePresence(visible, LEAVE_MS)
  const panel = useRef<MotionView | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    const p = panel.current
    if (!mounted) return
    if (visible) {
      // Scale around the centre, offset toward the bottom-right corner: it grows out of the ⋯ button.
      const { width, height } = frameOf(p)
      const s = choreo.menu.look.scale ?? 1
      stepIn(p, {
        ...choreo.menu,
        look: { ...choreo.menu.look, translateX: (width * (1 - s)) / 2, translateY: (height * (1 - s)) / 2 },
      })
      return
    }
    stepOut(p, 'menuLeave')
  }, [visible, mounted])

  const outside = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => closeRef.current()
    return tap
  }, [])

  if (!mounted) return null
  return (
    <View layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      <Depth deep={visible} step="menuDepth" leaveStep="menuLeave" gestureRecognizers={[outside]} />
      <MotionViewHost ref={panel} layout={{ position: 'absolute', right, bottom }}>
        <MenuSurface
          animateRows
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
