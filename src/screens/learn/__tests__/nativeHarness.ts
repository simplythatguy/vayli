// The native stubs every screen mount test shares (Learn, Phrases, Search here; History and Settings in
// src/screens/history/__tests__/screens-render.test.tsx). Import it first, before anything that reaches
// NitroUI or the app's services.
//
// Why one file: `mock.module` is global to the test process. When two test files registered different
// stubs for the same package, whichever loaded first decided what the other saw (Learn's partial stub of
// `app/services` broke History's, History's renderer stub lacked `Keyboard`). Now the stubs are one
// superset, registered once, and only native packages are stubbed: the app's own modules, including
// `app/services`, load for real on top of them, so no test can see another's half-mocked app module.

import { beforeEach, mock } from 'bun:test'
import { createElement, useSyncExternalStore } from 'react'

class StubRecognizer {
  isEnabled = true
  state = 0
  minimumPressDuration = 0.5
  numberOfTapsRequired = 1
  onTap?: unknown
  onLongPress?: unknown
  onPan?: unknown
  gestureRecognizerShouldBegin?: unknown
  dispose() {}
}

export interface FakeSource {
  items: readonly { type: string; key: string; data: unknown }[]
  replaceData(next: readonly { type: string; key: string; data: unknown }[]): void
  subscribe(listener: () => void): () => void
}

function createListDataSource(): FakeSource {
  const listeners = new Set<() => void>()
  const source: FakeSource = {
    items: [],
    replaceData(next) {
      source.items = next
      for (const l of [...listeners]) l()
    },
    subscribe(l) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
  }
  return source
}

/** Renders every item (no recycling), so a test sees each row. */
function List({ dataSource, renderers }: { dataSource: FakeSource; renderers: Record<string, (info: unknown) => unknown> }) {
  const items = useSyncExternalStore(dataSource.subscribe, () => dataSource.items)
  return createElement(
    'View',
    null,
    items.map((item, index) => createElement('View', { key: `${item.type}:${item.key}` }, renderers[item.type]!({ item, index }) as never)),
  )
}

/** Every push and navigate a screen made, newest last. */
export const pushes: { name: string; params: unknown }[] = []

export const navigation = {
  push: (name: string, params?: unknown) => void pushes.push({ name, params }),
  navigate: (name: string, params?: unknown) => void pushes.push({ name, params }),
  goBack: () => {},
  setOptions: () => {},
  addListener: () => () => {},
}

mock.module('nitro-ui-renderer', () => ({
  View: 'View',
  Text: 'Text',
  Image: 'Image',
  MaskedView: 'MaskedView',
  ScrollView: 'ScrollView',
  ScrollViewContent: 'ScrollViewContent',
  TextInput: 'TextInput',
  List,
  createListDataSource,
  TapGestureRecognizer: StubRecognizer,
  LongPressGestureRecognizer: StubRecognizer,
  PanGestureRecognizer: StubRecognizer,
  GestureRecognizerState: { Possible: 0, Began: 1, Changed: 2, Ended: 3, Cancelled: 4, Failed: 5 },
  AnimationCurve: { Linear: 0, EaseIn: 1, EaseOut: 2, EaseInOut: 3 },
  Appearance: { setColorScheme() {} },
  Keyboard: { dismiss: () => Promise.resolve() },
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
  useKeyboardInset: () => 0,
}))
mock.module('nitro-ui-renderer/hybrids', () => ({ ImageFactory: { loadFromSymbol: () => ({}) } }))
mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' }, Linking: { openURL: () => Promise.resolve() } }))
mock.module('nitro-ui-navigation', () => ({
  useNavigation: () => navigation,
  useRoute: () => ({ params: undefined }),
  SharedElement: 'SharedElement',
}))
// The host names are the module's own (Modules/MotionKit/src/bun.ts): the kit's hot-path test, which registers no
// stub of its own, matches hosts by these names, and runs after this file in one process.
mock.module('app-motionkit', () => ({
  MotionViewHost: 'MotionView',
  MotionBackdropHost: 'MotionBackdrop',
  MotionRevealHost: 'MotionReveal',
  MotionTextHost: 'MotionText',
  MotionKit: class {
    isReduceMotionEnabled() {
      return false
    }
    setReduceMotionListener() {}
  },
  // Screen-reader props (Modules/MotionKit/src/accessibility.ts): no native view to tell.
  installAccessibility() {},
  focusModal() {},
  restoreFocus() {},
  setEscape() {},
}))
mock.module('app-liveinterpreter', () => ({
  // The app's services build the demo engine until a key is set; the native engine is never started here.
  LiveInterpreter: class {},
}))
mock.module('nitro-mmkv', () => ({
  MMKV: class {
    private readonly map = new Map<string, string>()
    getString(key: string) {
      return this.map.get(key)
    }
    set(key: string, value: string) {
      this.map.set(key, value)
    }
    remove(key: string) {
      return this.map.delete(key)
    }
    getAllKeys() {
      return [...this.map.keys()]
    }
    clearAll() {
      this.map.clear()
    }
    trim() {}
  },
}))

function setGlobals(): void {
  ;(globalThis as { __DEV__?: boolean }).__DEV__ = true
  ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 0)
  ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = (id: number) => clearTimeout(id)
}
setGlobals()

/**
 * Call at the top of each test file. Other test files set these globals too (the kit's hot-path test sets
 * `__DEV__` false), and files run interleaved in one process, so each test sets them again before it runs.
 */
export function useDevGlobals(): void {
  beforeEach(setGlobals)
}
