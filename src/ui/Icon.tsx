// Icons are real SF Symbols (DESIGN-SYSTEM.md section 11). No hand-drawn or approximated glyphs.
//
// iOS: NitroUI 0.4.0 loads a system symbol with `ImageFactory.loadFromSymbol(name)` (UIImage(systemName:))
// and tints it through `style.tintColor`, which renders it as a template: one colour. The earbud symbols
// (`airpod.gen3.left`, `airpod.gen3.right`, `airpods.gen4`) have a single layer, so hierarchical rendering draws them
// exactly as monochrome (checked on the iOS 27.2 simulator and with AppKit; docs/ui-kit.md, "Icons"): `rendering`
// changes nothing today.
// Android: SF Symbols do not exist; the matching Material Symbols are bundled (src/ui/androidIcons.ts) and drawn
// in the icon's box, tinted the same way.

import { memo } from 'react'
import { Platform } from 'nitro-ui-core'
import { Image, View } from 'nitro-ui-renderer'
import { ImageFactory, type Image as NativeImage } from 'nitro-ui-renderer/hybrids'
import { icon as iconNames } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps, type A11y } from './a11y'
import { androidIcons } from './androidIcons'

/**
 * Symbols the design system uses but `tokens.icon` does not list yet (reported to the coordinator).
 * Move them into tokens.icon and delete this block.
 */
const missingFromTokens = {
  forward: 'chevron.right', // list row chevron (13.10)
} as const

const allIcons = { ...iconNames, ...missingFromTokens }

export type IconName = keyof typeof allIcons

/** One native image per symbol, shared by every Icon that shows it. `null` = unavailable here. */
const cache = new Map<string, NativeImage | null>()

function symbolImage(symbol: string): NativeImage | null {
  const hit = cache.get(symbol)
  if (hit !== undefined) return hit
  let image: NativeImage | null = null
  if (Platform.OS === 'ios') {
    try {
      image = ImageFactory.loadFromSymbol(symbol)
    } catch {
      image = null
      if (__DEV__) console.warn(`[ui] SF Symbol "${symbol}" is not available on this iOS version`)
    }
  }
  cache.set(symbol, image)
  return image
}

/** How wide `name` is drawn at `size` (its ink box, which can be wider than `size`). For edge alignment. */
export function iconDrawnWidth(name: IconName, size: number): number {
  if (Platform.OS === 'android') return size
  const image = symbolImage(allIcons[name])
  return image === null ? size : drawnSize(image, size).width
}

export interface IconProps {
  readonly name: IconName
  /** Glyph box in pt: 24 default, 20 in pills, 16 in the ear status, 32 in 96 pt controls. */
  readonly size?: number
  readonly color?: number
  /** Earbuds ask for hierarchical rendering; their symbols have one layer, so it draws as monochrome (file header). */
  readonly rendering?: 'monochrome' | 'hierarchical'
  /** Icons inside a labelled control are hidden from the screen reader by default. */
  readonly a11y?: A11y
}

const HIDDEN: A11y = { hidden: true }

/**
 * Symbols are drawn the way iOS sizes them: by point size, so every symbol in a row shares one weight and
 * cap height, and a wide one (tortoise) is wider rather than shrunk. `size` is the layout box and the symbol's
 * point size (24 → a 24 pt symbol, as the mockups draw them). `loadFromSymbol` returns the symbol at the default 17 pt, so its
 * natural size is scaled by pointSize / 17. The drawn image is centred on the box and may overhang it
 * sideways; the box alone takes layout space, so nothing around an icon moves.
 */
const POINT_SIZE_OF_BOX = 1
const MATERIAL_INK_TO_BOX = 24 / 20
const LOADED_POINT_SIZE = 17

function drawnSize(image: NativeImage, size: number): { width: number; height: number } {
  const k = (size * POINT_SIZE_OF_BOX) / LOADED_POINT_SIZE
  const width = image.width > 0 ? image.width * k : size
  const height = image.height > 0 ? image.height * k : size
  return { width, height }
}

export const Icon = memo(function Icon({ name, size = 24, color, a11y = HIDDEN }: IconProps) {
  const c = useColors()
  if (Platform.OS === 'android') {
    // A Material Symbol keeps 2/24 of padding around its ink; drawn so the ink fills the box, as an SF Symbol's does at
    // its point size. The box alone takes layout space, so it overhangs the same way.
    const drawn = size * MATERIAL_INK_TO_BOX
    const inset = (size - drawn) / 2
    return (
      <View layout={{ width: size, height: size }} isUserInteractionEnabled={false} {...a11yProps(a11y)}>
        <Image image={androidIcons[name]} resizeMode="contain" layout={{ position: 'absolute', width: drawn, height: drawn, left: inset, top: inset }} style={{ tintColor: color ?? c.ink }} />
      </View>
    )
  }
  const image = symbolImage(allIcons[name])
  if (image === null) {
    return <View layout={{ width: size, height: size }} {...a11yProps(a11y)} />
  }
  const drawn = drawnSize(image, size)
  return (
    <View layout={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} isUserInteractionEnabled={false} {...a11yProps(a11y)}>
      <Image
        image={image}
        resizeMode="contain"
        layout={{ position: 'absolute', width: drawn.width, height: drawn.height, left: (size - drawn.width) / 2, top: (size - drawn.height) / 2 }}
        style={{ tintColor: color ?? c.ink }}
      />
    </View>
  )
})
