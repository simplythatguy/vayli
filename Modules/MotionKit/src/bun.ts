// What `app-motionkit` exports under Bun (unit tests): Bun cannot load the native runtime, so the hosts
// are plain host names and the service does nothing. The app's bundler never selects this file; it takes
// the package's default export. Selected by the "bun" export condition in package.json.

import type { FrameStats, MotionEntrance, MotionLook, MotionTiming, MotionWave } from './MotionTypes'

export type { FrameStats, MotionEntrance, MotionLook, MotionTiming, MotionWave }

export const MotionViewHost = 'MotionView' as unknown as typeof import('./components').MotionViewHost
export const MotionBackdropHost = 'MotionBackdrop' as unknown as typeof import('./components').MotionBackdropHost
export const MotionRevealHost = 'MotionReveal' as unknown as typeof import('./components').MotionRevealHost
export const MotionTextHost = 'MotionText' as unknown as typeof import('./components').MotionTextHost
export type { MotionTextProps } from './components'
export type { MotionViewProps } from './components'
export type { MotionBackdropProps } from './components'
export type MotionView = import('./MotionView.nitro').MotionView
export type MotionBackdrop = import('./MotionBackdrop.nitro').MotionBackdrop
export type MotionReveal = import('./MotionReveal.nitro').MotionReveal
export type MotionText = import('./MotionText.nitro').MotionText

export class MotionKit {
  readonly blurSupported = false
  readonly backdropBlurSupported = false
  isReduceMotionEnabled(): boolean {
    return false
  }
  setReduceMotionListener(): void {}
  isReduceTransparencyEnabled(): boolean {
    return false
  }
  setReduceTransparencyListener(): void {}
  startFrameMeter(): void {}
  stopFrameMeter(): FrameStats {
    return { frames: 0, durationMs: 0, expectedMs: 0, hitches: 0, droppedFrames: 0, longestMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0 }
  }
  setAnimationSpeed(): void {}
  crossfadeWindow(): void {}
}

// Screen-reader props: under Bun there is no native view to tell, so the setters are never registered.
export type { AccessibilityHostProps, AccessibilityState } from './accessibility'
export type { AccessibilityLive, AccessibilityProps, AccessibilityRole } from './Accessibility.nitro'
export function installAccessibility(): void {}
export function focusModal(): void {}
export function restoreFocus(): void {}
export function setEscape(): void {}
