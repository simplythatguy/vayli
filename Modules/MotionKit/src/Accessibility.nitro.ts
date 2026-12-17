import { Android, iOS, type HybridObject } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { MotionView } from './MotionView.nitro'

export * from '#nitro/Accessibility'

/** What a view is to the screen reader (docs/ui-kit.md, "Accessibility"). */
export type AccessibilityRole =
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

export type AccessibilityLive = 'polite' | 'off'

/** Everything the screen reader is told about one view. Missing: the platform's own default. */
export interface AccessibilityProps {
  /** One element: the screen reader reads it as a whole and skips what is inside. */
  accessible?: boolean
  label?: string
  role?: AccessibilityRole
  value?: string
  hint?: string
  selected?: boolean
  checked?: boolean
  disabled?: boolean
  busy?: boolean
  expanded?: boolean
  /** This view and everything inside it are hidden from the screen reader. */
  hidden?: boolean
  /** Only this view's subtree can be reached while it is on screen (sheets, menus). */
  modal?: boolean
  /** `polite`: the label is announced when the view shows and again when it changes; focus does not move. */
  live?: AccessibilityLive
  /**
   * The element's focus box also covers the next `span - 1` sibling views: a word drawn one box per character is one
   * element as wide as the word, its other boxes hidden. A double tap acts at this view.
   */
  span?: number
}

/**
 * Screen-reader semantics for the renderer's views (NitroUI 0.4.0 has none). The kit's props reach it through the
 * renderer's `ViewPropsExtension` setters (`src/ui/a11y.ts`); sheets and menus move focus with `focusModal`.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridAccessibility' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAccessibility' } })
export declare class Accessibility extends HybridObject {
  public constructor()
  /** Replaces everything the screen reader is told about `view`. */
  apply(view: View, props: AccessibilityProps): void
  /**
   * The element's custom actions, in order (VoiceOver's Actions rotor; TalkBack's actions menu): `onAction(index)` runs
   * when the user picks one. An empty list removes them.
   */
  setActions(view: View, names: string[], onAction: (index: number) => void): void
  /** A sheet or menu opened: screen-reader focus moves into `view`; what had focus is remembered. */
  focusModal(view: View): void
  /** The sheet or menu that `focusModal` was given closed: focus goes back to what had it before. */
  restoreFocus(): void
  /**
   * VoiceOver's escape (the two-finger scrub) while focus is anywhere inside `view` runs `onEscape`, which closes the
   * sheet or menu `view` holds; `undefined` removes it. Android: no such gesture (Back closes it), so nothing is kept.
   */
  setEscape(view: MotionView, onEscape?: () => void): void
  /** True while VoiceOver (iOS) or TalkBack (Android) is on. */
  isScreenReaderEnabled(): boolean
  /** Development: the screen reader's view of the key window, one element per line. */
  describeTree(): string
}
