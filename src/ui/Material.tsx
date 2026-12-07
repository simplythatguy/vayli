// The app's material (owner, 2026-12-07: "transparent + blur effect but not too strong, very subtle"): a backdrop
// that softens what is behind (MotionKit's `MotionBackdrop`, a light gaussian blur) under a low-opacity tint of the
// surface colour (`material` tokens). No shine, no gradient, no refraction. Where blur is unavailable (Android,
// iOS Reduce Transparency) the tint is solid. Used by the ⋯ menu, the sheets, "Latest" and the floating icon
// buttons. Performance: one backdrop per visible surface, and the blur filter is installed only while it shows.

import { memo, useLayoutEffect, useRef, type ReactNode } from 'react'
import { View, type ViewProps } from 'nitro-ui-renderer'
import { material, type MaterialKind } from '../theme/tokens'
import { withAlpha } from './color'
import { setDepth } from './motion/animate'
import { MotionBackdropHost, motionKit, type MotionBackdrop } from './motion/native'
import { isReducedTransparency, useReducedTransparency } from './settings'

export interface MaterialProps {
  readonly kind: MaterialKind
  readonly cornerRadius: number
  readonly maskedCorners?: ('topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight')[]
  readonly layout?: ViewProps['layout']
  readonly gestureRecognizers?: ViewProps['gestureRecognizers']
  /** Draw the hairline edge (controls over black; surfaces keep their shape without it). */
  readonly edge?: boolean
  readonly children?: ReactNode
}

/** The tokens for the current appearance (dark until the light scheme lands). */
export function materialOf(kind: MaterialKind) {
  return material.dark[kind]
}

/** True when the material can blur what is behind (iOS backdrop blur, Reduce Transparency off). */
export function canBlurBehind(): boolean {
  return motionKit.backdropBlurSupported && !isReducedTransparency()
}

const Backdrop = memo(function Backdrop({ blur }: { readonly blur: number }) {
  const ref = useRef<MotionBackdrop | null>(null)
  useLayoutEffect(() => setDepth(ref.current, blur, 0), [blur])
  return <MotionBackdropHost ref={ref} isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
})

/**
 * The material's layers alone, absolutely filling their parent (which clips them to its shape): for a control
 * whose own view carries its content and its pressed layer above this.
 */
export const MaterialFill = memo(function MaterialFill({ kind }: { readonly kind: MaterialKind }) {
  useReducedTransparency()
  const m = materialOf(kind)
  const blur = canBlurBehind() && m.blur > 0
  return (
    <>
      {blur ? <Backdrop blur={m.blur} /> : null}
      <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} style={{ background: blur ? withAlpha(m.tint, m.alpha) : m.tint }} />
    </>
  )
})

export const Material = memo(function Material({ kind, cornerRadius, maskedCorners, layout, gestureRecognizers, edge = false, children }: MaterialProps) {
  useReducedTransparency()
  const m = materialOf(kind)
  const blur = canBlurBehind() && m.blur > 0
  const tint = blur ? withAlpha(m.tint, m.alpha) : m.tint
  const e = material.dark.edge
  return (
    <View
      layout={{ ...layout, overflow: 'hidden' }}
      style={{
        cornerRadius,
        cornerCurve: 'continuous',
        ...(maskedCorners === undefined ? {} : { maskedCorners }),
        ...(edge ? { borderColor: e.color, borderWidth: e.width } : {}),
      }}
      {...(gestureRecognizers === undefined ? {} : { gestureRecognizers })}
    >
      {blur ? <Backdrop blur={m.blur} /> : null}
      <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} style={{ background: tint }} />
      {children}
    </View>
  )
})
