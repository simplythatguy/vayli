// The native step for screen-reader props (docs/ui-kit.md, "Accessibility"). NitroUI 0.4.0 has no accessibility API.
// These props are declared on every host view through the renderer's `ViewPropsExtension`, and their setters are
// registered with `registerViewPropsExtension` (added to the renderer by `patches/nitro-ui-renderer@0.4.0.patch`), so
// every component takes them, including the renderer's own. A view's props are gathered during a commit and handed
// to the native applier once per view, after the commit.

import { registerViewPropsExtension } from 'nitro-ui-renderer'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { MotionView } from './MotionView.nitro'
import { Accessibility, type AccessibilityLive, type AccessibilityProps, type AccessibilityRole } from './Accessibility.nitro'

/** One custom action of an element: its name as the screen reader says it, and what picking it does. */
export interface AccessibilityAction {
  readonly name: string
  readonly onActivate: () => void
}

export interface AccessibilityState {
  readonly selected?: boolean
  readonly checked?: boolean
  readonly disabled?: boolean
  readonly busy?: boolean
  readonly expanded?: boolean
}

/** The screen-reader props every host view takes. */
export interface AccessibilityHostProps {
  /** Treat this view as one screen-reader element. */
  accessible?: boolean
  accessibilityLabel?: string
  accessibilityRole?: AccessibilityRole
  accessibilityState?: AccessibilityState
  accessibilityValue?: string
  accessibilityHint?: string
  accessibilityElementsHidden?: boolean
  accessibilityViewIsModal?: boolean
  accessibilityLiveRegion?: AccessibilityLive
  /** The element's focus box also covers the next `span - 1` sibling views (a word drawn one box per character). */
  accessibilitySpan?: number
  /** Custom actions (VoiceOver's Actions rotor, TalkBack's actions menu). */
  accessibilityActions?: readonly AccessibilityAction[]
}

declare module 'nitro-ui-renderer' {
  interface ViewPropsExtension extends AccessibilityHostProps {}
}

export const accessibility = new Accessibility()

type Key = keyof AccessibilityHostProps

/** Each view's screen-reader props as the renderer last set them. */
const current = new WeakMap<View, AccessibilityHostProps>()
/** Views whose props changed in this commit. */
const dirty = new Set<View>()
let scheduled = false

function nativeProps(props: AccessibilityHostProps): AccessibilityProps {
  const state = props.accessibilityState
  return {
    accessible: props.accessible,
    label: props.accessibilityLabel,
    role: props.accessibilityRole,
    value: props.accessibilityValue,
    hint: props.accessibilityHint,
    selected: state?.selected,
    checked: state?.checked,
    disabled: state?.disabled,
    busy: state?.busy,
    expanded: state?.expanded,
    hidden: props.accessibilityElementsHidden,
    modal: props.accessibilityViewIsModal,
    live: props.accessibilityLiveRegion,
    span: props.accessibilitySpan,
  }
}

/** Each view's actions as last set (read when one is picked, so a new handler needs no native call). */
const actions = new WeakMap<View, readonly AccessibilityAction[]>()
/** The action names last sent for each view. */
const sentNames = new WeakMap<View, string>()

function flush(): void {
  scheduled = false
  for (const view of dirty) {
    const props = current.get(view) ?? {}
    accessibility.apply(view, nativeProps(props))
    const list = props.accessibilityActions ?? []
    actions.set(view, list)
    const names = list.map((action) => action.name)
    const key = names.join('\u0000')
    if ((sentNames.get(view) ?? '') !== key) {
      sentNames.set(view, key)
      accessibility.setActions(view, names, (index) => actions.get(view)?.[index]?.onActivate())
    }
  }
  dirty.clear()
}

function sameState(a: AccessibilityState | undefined, b: AccessibilityState | undefined): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined) return false
  return a.selected === b.selected && a.checked === b.checked && a.disabled === b.disabled && a.busy === b.busy && a.expanded === b.expanded
}

function setter<K extends Key>(key: K) {
  return (view: View, value: AccessibilityHostProps[K]) => {
    let props = current.get(view)
    if (props === undefined) {
      props = {}
      current.set(view, props)
    }
    // A state object made anew on every render with the same fields is no change.
    if (key === 'accessibilityState' && sameState(props.accessibilityState, value as AccessibilityState | undefined)) return
    // New handlers with the same names are no change for the native side; the latest are read when one is picked.
    if (key === 'accessibilityActions') {
      const before = props.accessibilityActions ?? []
      const after = (value as readonly AccessibilityAction[] | undefined) ?? []
      if (before.length === after.length && before.every((action, i) => action.name === after[i]!.name)) {
        props.accessibilityActions = after
        actions.set(view, after)
        return
      }
    }
    props[key] = value
    dirty.add(view)
    if (!scheduled) {
      scheduled = true
      queueMicrotask(flush)
    }
  }
}

let installed = false

/** Registers the setters. Call once, before the first render. */
export function installAccessibility(): void {
  if (installed) return
  installed = true
  registerViewPropsExtension({
    accessible: setter('accessible'),
    accessibilityLabel: setter('accessibilityLabel'),
    accessibilityRole: setter('accessibilityRole'),
    accessibilityState: setter('accessibilityState'),
    accessibilityValue: setter('accessibilityValue'),
    accessibilityHint: setter('accessibilityHint'),
    accessibilityElementsHidden: setter('accessibilityElementsHidden'),
    accessibilityViewIsModal: setter('accessibilityViewIsModal'),
    accessibilityLiveRegion: setter('accessibilityLiveRegion'),
    accessibilitySpan: setter('accessibilitySpan'),
    accessibilityActions: setter('accessibilityActions'),
  })
}

/** A sheet or menu opened: screen-reader focus moves into it, and what had focus is remembered. */
export function focusModal(view: View): void {
  accessibility.focusModal(view)
}

/** VoiceOver's escape (two-finger scrub) inside `view` runs `onEscape`; `undefined` removes it. */
export function setEscape(view: MotionView, onEscape: (() => void) | undefined): void {
  accessibility.setEscape(view, onEscape)
}

/** The sheet or menu closed: focus goes back to what had it before (the word that was tapped). */
export function restoreFocus(): void {
  accessibility.restoreFocus()
}
