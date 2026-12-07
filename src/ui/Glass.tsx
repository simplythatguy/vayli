// The surface switch for menus, sheets and floating controls. The app's material (src/ui/Material.tsx) is the
// design (owner, 2026-12-07). Two development-only alternatives exist so the choice can be shown side by side
// (docs/design/built/glass/README.md): `flat`, the earlier solid tonal surface, and `glass`, Apple's Liquid Glass
// (`nitro-ui-glass`, iOS 26+). `DEV_SURFACE` in src/app/devLaunch.ts picks one in development builds.
//
// The kit does not import `nitro-ui-glass` itself (it reads a native value when imported, which unit tests cannot
// load): the app hands its view in with `startGlassTrial`; this file imports its types only.

import type { ReactNode } from 'react'
import { View, type ViewProps } from 'nitro-ui-renderer'
import type { LiquidGlassView as LiquidGlassViewType } from 'nitro-ui-glass'
import type { MaterialKind } from '../theme/tokens'
import { useMaterial } from '../theme/scheme'
import { Material } from './Material'

type GlassView = typeof LiquidGlassViewType
export type SurfaceMode = 'material' | 'flat' | 'glass'

let LiquidGlassView: GlassView | undefined
let mode: SurfaceMode = 'material'

/** Development: compare surfaces. `glass` needs `startGlassTrial` and falls back to the material without it. */
export function setSurfaceMode(next: SurfaceMode): void {
  mode = next
}

/** Development: hand in `nitro-ui-glass`'s view (when the device supports it) and switch to it. */
export function startGlassTrial(view: GlassView, supported: boolean): void {
  LiquidGlassView = view
  if (supported) mode = 'glass'
}

export function isGlassTrial(): boolean {
  return mode === 'glass' && LiquidGlassView !== undefined
}

/** Whether floating controls draw a surface at all (the flat design had bare icons). */
export function surfaceMode(): SurfaceMode {
  return isGlassTrial() ? 'glass' : mode === 'glass' ? 'material' : mode
}

export interface GlassSurfaceProps {
  readonly children?: ReactNode
  readonly layout?: ViewProps['layout']
  readonly kind: MaterialKind
  readonly cornerRadius: number
  readonly gestureRecognizers?: ViewProps['gestureRecognizers']
  /** Round only these corners (the sheet's top). */
  readonly maskedCorners?: readonly ('topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight')[]
  /** The material's hairline edge (controls; light draws it on every material shape). */
  readonly edge?: boolean
}

/** A menu, sheet or control surface in the app's material (or a development alternative). */
export function GlassSurface({ children, layout, kind, cornerRadius, gestureRecognizers, maskedCorners, edge = false }: GlassSurfaceProps) {
  const corners = maskedCorners === undefined ? {} : { maskedCorners: [...maskedCorners] }
  const touch = gestureRecognizers === undefined ? {} : { gestureRecognizers }
  const current = surfaceMode()
  const material = useMaterial()
  if (current === 'glass' && LiquidGlassView !== undefined) {
    return (
      <LiquidGlassView effect="regular" colorScheme="system" layout={layout} style={{ cornerRadius, cornerCurve: 'continuous', ...corners }} {...touch}>
        {children}
      </LiquidGlassView>
    )
  }
  if (current === 'flat') {
    return (
      <View layout={layout} style={{ background: material[kind].tint, cornerRadius, cornerCurve: 'continuous', ...corners }} {...touch}>
        {children}
      </View>
    )
  }
  return (
    <Material kind={kind} cornerRadius={cornerRadius} edge={edge} {...(layout === undefined ? {} : { layout })} {...corners} {...touch}>
      {children}
    </Material>
  )
}
