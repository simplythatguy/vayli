// Menu (13.9): 232 wide, `raised`, radius 20, inset 8. Rows 52 with 12 side padding, a 24 icon, a 14 gap
// and an `en.body` label; a pressed row fills white 10% at radius 12 (20 − 8, concentric).
// Anchored above its trigger with 8 between, end-aligned. No scrim. Closes on choice or outside tap.
// Opens with a scale from 0.96 and a fade (`fastSpatial`, `fastEffects`), closes with a fade.

import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { TapGestureRecognizer, Text, View, type LayoutLength, type ViewRef } from 'nitro-ui-renderer'
import { color, en, motion, radius, size } from '../theme/tokens'
import { a11yProps } from './a11y'
import { Icon, type IconName } from './Icon'
import { animateEffect, animateSpatial, exitMs } from './motion'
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

/** The menu panel alone, without overlay or motion. */
export const MenuSurface = memo(function MenuSurface({ items, onChoose, pressedKey }: MenuSurfaceProps) {
  return (
    <View
      layout={{ width: size.menuWidth, padding: size.menuInset }}
      style={{ background: color.raised, cornerRadius: radius.largeIncreased, cornerCurve: 'continuous' }}
    >
      {items.map((item) => (
        <MenuRow key={item.key} item={item} onChoose={onChoose} forcePressed={item.key === pressedKey} />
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

/** A menu over the screen with an invisible outside-tap catcher. Render it last in a full-screen container. */
export function Menu({ visible, items, onChoose, onClose, right, bottom }: MenuProps) {
  const [mounted, setMounted] = useState(visible)
  if (visible && !mounted) setMounted(true)
  const panel = useRef<ViewRef | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    const p = panel.current
    if (!mounted || p === null) return
    if (visible) {
      p.opacity = 0
      p.setScale(motion.pressScale, motion.pressScale, 1)
      animateSpatial(p, motion.fastSpatial, () => p.setScale(1, 1, 1))
      animateEffect(p, motion.fastEffects, () => {
        p.opacity = 1
      })
      return
    }
    animateEffect(p, motion.defaultEffects, () => {
      p.opacity = 0
    })
    const id = setTimeout(() => setMounted(false), exitMs(motion.defaultEffects))
    return () => clearTimeout(id)
  }, [visible, mounted])

  const outside = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => closeRef.current()
    return tap
  }, [])

  if (!mounted) return null
  return (
    <View layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      <View gestureRecognizers={[outside]} layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      <View ref={panel} layout={{ position: 'absolute', right, bottom }}>
        <MenuSurface
          items={items}
          onChoose={(key) => {
            onChoose(key)
            onClose()
          }}
        />
      </View>
    </View>
  )
}
