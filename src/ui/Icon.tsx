// Icons are real SF Symbols (DESIGN-SYSTEM.md section 11). No hand-drawn or approximated glyphs.
//
// iOS: NitroUI 0.4.0 loads a system symbol with `ImageFactory.loadFromSymbol(name)` (UIImage(systemName:))
// and tints it through `style.tintColor`, which renders it as a template: one colour. Hierarchical
// rendering (the earbuds' white body and grey tip) needs a small native addition; until it lands, a
// `hierarchical` icon draws as a monochrome real symbol. docs/ui-kit.md, "Icons", specifies the addition.
// Android: SF Symbols do not exist; the matching Material Symbols must be bundled (docs/ui-kit.md).
// Until then an Android icon reserves its space and draws nothing, never a stand-in.

import { memo } from 'react'
import { Platform } from 'nitro-ui-core'
import { Image, View } from 'nitro-ui-renderer'
import { ImageFactory, type Image as NativeImage } from 'nitro-ui-renderer/hybrids'
import { color as tokens, icon as iconNames } from '../theme/tokens'
import { a11yProps, type A11y } from './a11y'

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

export interface IconProps {
  readonly name: IconName
  /** Glyph box in pt: 24 default, 20 in pills, 16 in the ear status, 32 in 96 pt controls. */
  readonly size?: number
  readonly color?: number
  /** Earbuds use hierarchical rendering. Monochrome until the native addition lands (see file header). */
  readonly rendering?: 'monochrome' | 'hierarchical'
  /** Icons inside a labelled control are hidden from the screen reader by default. */
  readonly a11y?: A11y
}

const HIDDEN: A11y = { hidden: true }

export const Icon = memo(function Icon({ name, size = 24, color = tokens.ink, a11y = HIDDEN }: IconProps) {
  const image = symbolImage(allIcons[name])
  if (image === null) {
    return <View layout={{ width: size, height: size }} {...a11yProps(a11y)} />
  }
  return (
    <Image
      image={image}
      resizeMode="contain"
      layout={{ width: size, height: size }}
      style={{ tintColor: color }}
      {...a11yProps(a11y)}
    />
  )
})
