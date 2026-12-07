// Screen-reader props. NitroUI 0.4.0 has no accessibility API (DESIGN-SYSTEM.md section 3), so the kit
// declares the props through NitroUI's own extension point, `ViewPropsExtension` (declaration merging,
// "Props other packages add to every component"), and passes them to every host view it draws.
// The renderer ignores a prop that has no setter, so these cost nothing until a native step adds the
// setters. docs/ui-kit.md, "Accessibility", says exactly what that step must add.

export type A11yRole =
  | 'button'
  | 'toggle'
  | 'header'
  | 'text'
  | 'image'
  | 'link'
  | 'adjustable'
  | 'progress'
  | 'switch'
  | 'search'
  | 'tab'
  | 'none'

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
}

declare module 'nitro-ui-renderer' {
  interface ViewPropsExtension {
    /** Treat this view as one screen-reader element. */
    accessible?: boolean
    accessibilityLabel?: string
    accessibilityRole?: A11yRole
    accessibilityState?: A11yState
    accessibilityValue?: string
    accessibilityHint?: string
    accessibilityElementsHidden?: boolean
    accessibilityViewIsModal?: boolean
    accessibilityLiveRegion?: 'polite' | 'off'
  }
}

export interface A11yHostProps {
  accessible?: boolean
  accessibilityLabel?: string
  accessibilityRole?: A11yRole
  accessibilityState?: A11yState
  accessibilityValue?: string
  accessibilityHint?: string
  accessibilityElementsHidden?: boolean
  accessibilityViewIsModal?: boolean
  accessibilityLiveRegion?: 'polite' | 'off'
}

const NONE: A11yHostProps = {}

/**
 * Host-view props for `a11y`. The one place the kit maps its accessibility model onto view props, so
 * the native step wires exactly these names. Returns a shared empty object when there is nothing to set.
 */
export function a11yProps(a11y: A11y | undefined): A11yHostProps {
  if (a11y === undefined) return NONE
  if (a11y.hidden === true) return { accessibilityElementsHidden: true }
  return {
    accessible: a11y.label !== undefined || a11y.role !== undefined ? true : undefined,
    accessibilityLabel: a11y.label,
    accessibilityRole: a11y.role,
    accessibilityState: a11y.state,
    accessibilityValue: a11y.value,
    accessibilityHint: a11y.hint,
    accessibilityViewIsModal: a11y.modal,
    accessibilityLiveRegion: a11y.live,
  }
}
