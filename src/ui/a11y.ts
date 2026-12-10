// Screen-reader props. NitroUI 0.4.0 has no accessibility API (DESIGN-SYSTEM.md section 3). The kit describes each
// control with an `A11y` and passes `a11yProps(a11y)` to the host view it draws; MotionKit declares those props on
// every host view (`ViewPropsExtension`) and applies them natively (`Modules/MotionKit/src/accessibility.ts`,
// docs/ui-kit.md "Accessibility").

import type { AccessibilityAction, AccessibilityHostProps, AccessibilityRole } from 'app-motionkit'

export type A11yRole = AccessibilityRole

export interface A11yState {
  readonly selected?: boolean
  readonly checked?: boolean
  readonly disabled?: boolean
  readonly busy?: boolean
  readonly expanded?: boolean
}

/** What a component tells the screen reader. Labels name the purpose, never the picture (section 12). */
export interface A11y {
  readonly label?: string
  readonly role?: A11yRole
  readonly state?: A11yState
  /** Spoken value, e.g. "4 of 18". */
  readonly value?: string
  /** Read after a pause, rarely needed. */
  readonly hint?: string
  /** Hide this view and its subtree from the screen reader. */
  readonly hidden?: boolean
  /** Traps screen-reader focus inside this view (sheets). */
  readonly modal?: boolean
  /** Announce changes politely (snackbar). Live transcript announcements stay off (section 12). */
  readonly live?: 'polite' | 'off'
  /** The focus box also covers the next `span - 1` sibling views: a word drawn one box per character reads as one. */
  readonly span?: number
  /** Custom actions: VoiceOver's Actions rotor, TalkBack's actions menu (a finished chunk's words, "Look up 牛奶"). */
  readonly actions?: readonly AccessibilityAction[]
}

export type A11yHostProps = AccessibilityHostProps

const NONE: A11yHostProps = {}

/**
 * Host-view props for `a11y`: the one place the kit maps its accessibility model onto view props. Returns a shared
 * empty object when there is nothing to set.
 */
export function a11yProps(a11y: A11y | undefined): A11yHostProps {
  if (a11y === undefined) return NONE
  if (a11y.hidden === true) return { accessibilityElementsHidden: true }
  return {
    // A modal container is never one element: its controls must stay reachable inside it. Its label names the group.
    accessible: a11y.modal !== true && (a11y.label !== undefined || a11y.role !== undefined) ? true : undefined,
    accessibilityLabel: a11y.label,
    accessibilityRole: a11y.role,
    accessibilityState: a11y.state,
    accessibilityValue: a11y.value,
    accessibilityHint: a11y.hint,
    accessibilityViewIsModal: a11y.modal,
    accessibilityLiveRegion: a11y.live,
    accessibilitySpan: a11y.span,
    accessibilityActions: a11y.actions,
  }
}
