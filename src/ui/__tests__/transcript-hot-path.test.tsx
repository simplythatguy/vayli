// Verifies the caption hot path without a device: the real TranscriptLine / Word components run under
// React's own reconciler with a host config that records every native view created and every prop update
// (NitroUI's host config calls the same two hooks, createInstance and commitUpdate). The NitroUI native
// modules are replaced with plain host types, since bun cannot load the native runtime.
//
// What it proves: when a word is appended, revised, finalised or changes state, no earlier word's native
// views receive any update or any motion call, and a word's box keeps its locked width after its aid hides.
// Motion (docs/MOTION.md): a word arriving in a live line carries the shared caption entrance; a saved
// line's words carry none; finalising and state changes cross-fade that word only.

import { beforeAll, describe, expect, mock, test } from 'bun:test'
import { createRequire } from 'node:module'
import type { ComponentType } from 'react'
import type { LineWord } from '../transcript/types'

// ---- NitroUI stand-ins ---------------------------------------------------------------------------

class StubRecognizer {
  isEnabled = true
  state = 0
  minimumPressDuration = 0.5
  allowableMovement = 10
  onTap?: unknown
  onLongPress?: unknown
  onPan?: unknown
  gestureRecognizerShouldBegin?: unknown
  dispose() {}
}

mock.module('nitro-ui-renderer', () => ({
  View: 'View',
  Text: 'Text',
  Image: 'Image',
  MaskedView: 'MaskedView',
  ScrollView: 'ScrollView',
  ScrollViewContent: 'ScrollViewContent',
  TextInput: 'TextInput',
  TapGestureRecognizer: StubRecognizer,
  LongPressGestureRecognizer: StubRecognizer,
  PanGestureRecognizer: StubRecognizer,
  GestureRecognizerState: { Possible: 0, Began: 1, Changed: 2, Ended: 3, Cancelled: 4, Failed: 5 },
  AnimationCurve: { Linear: 0, EaseIn: 1, EaseOut: 2, EaseInOut: 3 },
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  useKeyboardInset: () => 0,
}))
mock.module('nitro-ui-renderer/hybrids', () => ({ ImageFactory: { loadFromSymbol: () => ({}) } }))
mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' } }))
;(globalThis as { __DEV__?: boolean }).__DEV__ = false

// ---- A counting host renderer --------------------------------------------------------------------

interface Host {
  type: string
  props: Record<string, unknown>
  parent: Host | null
  children: Host[]
  updates: number
}

const LOCKED_WIDTH = 123
const log = { created: 0, updated: [] as Host[], motion: [] as { host: Host; call: string }[] }

function makeRenderer() {
  // react-reconciler is the renderer's own dependency: resolve it from there (same React instance).
  const fromApp = createRequire(import.meta.url)
  const fromRenderer = createRequire(fromApp.resolve('nitro-ui-renderer/package.json'))
  const createReconciler = fromRenderer('react-reconciler') as (config: unknown) => any
  let priority = 32 // DefaultEventPriority
  const append = (parent: Host, child: Host) => {
    child.parent = parent
    parent.children.push(child)
  }
  const remove = (parent: Host, child: Host) => {
    parent.children.splice(parent.children.indexOf(child), 1)
    child.parent = null
  }
  const config = {
    supportsMutation: true,
    supportsPersistence: false,
    supportsHydration: false,
    supportsMicrotasks: true,
    isPrimaryRenderer: true,
    noTimeout: -1,
    createInstance(type: string, props: Record<string, unknown>): Host {
      log.created++
      const host = {
        type,
        props,
        parent: null,
        children: [],
        updates: 0,
        // The width a native layout pass would report; Word locks to it.
        getFrame: () => ({ x: 0, y: 0, width: LOCKED_WIDTH, height: 65 }),
      } as Host & Record<string, unknown>
      if (type === 'MotionView') {
        // The native motion view's methods, recorded so the test sees every motion call and its target.
        for (const call of ['setLook', 'animateLook', 'crossfade', 'setWave']) {
          host[call] = () => log.motion.push({ host, call })
        }
      }
      return host
    },
    createTextInstance() {
      throw new Error('text instances are never used')
    },
    shouldSetTextContent: (type: string) => type === 'Text',
    appendInitialChild: append,
    appendChild: append,
    appendChildToContainer: append,
    insertBefore(parent: Host, child: Host, before: Host) {
      child.parent = parent
      const at = parent.children.indexOf(before)
      parent.children.splice(at, 0, child)
    },
    insertInContainerBefore(parent: Host, child: Host, before: Host) {
      config.insertBefore(parent, child, before)
    },
    removeChild: remove,
    removeChildFromContainer: remove,
    clearContainer(container: Host) {
      container.children = []
    },
    commitUpdate(instance: Host, _type: string, _prev: unknown, next: Record<string, unknown>) {
      instance.props = next
      instance.updates++
      log.updated.push(instance)
    },
    commitTextUpdate() {},
    finalizeInitialChildren: () => false,
    getRootHostContext: () => ({}),
    getChildHostContext: (parent: unknown) => parent,
    getPublicInstance: (instance: Host) => instance,
    prepareForCommit: () => null,
    resetAfterCommit() {},
    preparePortalMount() {},
    scheduleTimeout: setTimeout,
    cancelTimeout: clearTimeout,
    scheduleMicrotask: queueMicrotask,
    setCurrentUpdatePriority(p: number) {
      priority = p
    },
    getCurrentUpdatePriority: () => priority,
    resolveUpdatePriority: () => priority,
    shouldAttemptEagerTransition: () => false,
    trackSchedulerEvent() {},
    resolveEventType: () => null,
    resolveEventTimeStamp: () => performance.now(),
    requestPostPaintCallback() {},
    maySuspendCommit: () => false,
    preloadInstance: () => false,
    startSuspendingCommit() {},
    suspendInstance() {},
    waitForCommitToBeReady: () => null,
    detachDeletedInstance() {},
    hideInstance() {},
    unhideInstance() {},
    resetFormInstance() {},
    NotPendingTransition: null,
    HostTransitionContext: { $$typeof: Symbol.for('react.context'), Provider: null, Consumer: null, _currentValue: null, _currentValue2: null, _threadCount: 0 },
    getInstanceFromNode: () => null,
    beforeActiveInstanceBlur() {},
    afterActiveInstanceBlur() {},
    prepareScopeUpdate() {},
    getInstanceFromScope: () => null,
  }
  const reconciler = createReconciler(config)
  const root: Host = { type: 'root', props: {}, parent: null, children: [], updates: 0 }
  const container = reconciler.createContainer(root, 0, null, false, null, '', console.error, console.error, console.error, () => {}, null)
  return {
    root,
    render(element: unknown) {
      reconciler.updateContainerSync(element, container, null, null)
      reconciler.flushSyncWork()
    },
  }
}

// ---- Helpers --------------------------------------------------------------------------------------

function texts(host: Host, out: Host[] = []): Host[] {
  if (host.type === 'Text') out.push(host)
  for (const c of host.children) texts(c, out)
  return out
}

/** The Word's outer box: the nearest ancestor with the word-box hit padding. */
function wordBox(root: Host, glyphs: string): Host {
  const text = texts(root).find((t) => t.props.children === glyphs)
  if (text === undefined) throw new Error(`no Text "${glyphs}"`)
  let h: Host | null = text
  while (h !== null && !(h.type === 'View' && (h.props.layout as { paddingHorizontal?: number } | undefined)?.paddingHorizontal === 3)) {
    h = h.parent
  }
  if (h === null) throw new Error(`no word box for "${glyphs}"`)
  return h
}

function subtree(host: Host, out: Set<Host> = new Set()): Set<Host> {
  out.add(host)
  for (const c of host.children) subtree(c, out)
  return out
}

function w(id: string, text: string, state: LineWord['state'], isPartial = false, withAid = false): LineWord {
  return {
    id,
    text,
    state,
    isPartial,
    aid: withAid
      ? [...text].map((_, i) => ({ respelling: i === 0 ? 'bing' : 'shyahng', pinyin: i === 0 ? 'bīng' : 'xiāng', tone: 1 }))
      : undefined,
  }
}

// ---- Tests ----------------------------------------------------------------------------------------

let TranscriptLine: ComponentType<{ words: readonly LineWord[]; mode: 'soundItOut' | 'pinyin' | 'both' | 'none'; live?: boolean }>
let createElement: typeof import('react').createElement

beforeAll(async () => {
  ;({ TranscriptLine } = (await import('../transcript/TranscriptLine')) as never)
  ;({ createElement } = await import('react'))
})

describe('caption hot path', () => {
  const FINAL = [w('1', '冰箱', 'new', false, true), w('2', '里', 'known'), w('3', '的', null), w('4', '牛奶', 'heard'), w('5', '是', 'practising')]

  test('appending a word creates only that word and updates no earlier word', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    const earlier = new Set<Host>()
    for (const g of ['冰箱', '里', '的', '牛奶', '是']) for (const h of subtree(wordBox(r.root, g))) earlier.add(h)

    log.created = 0
    log.updated = []
    r.render(createElement(TranscriptLine, { words: [...FINAL.map((x) => ({ ...x })), w('6', '谁', 'practising', true)], mode: 'soundItOut' }))

    expect(log.updated.filter((h) => earlier.has(h)).length).toBe(0)
    // One word: box, motion body, column, band, glyph wrapper, glyph Text.
    expect(log.created).toBe(6)
  })

  test('revising the partial tail touches only the tail word', () => {
    const r = makeRenderer()
    const first = [...FINAL, w('6', '打', 'new', true, true)]
    r.render(createElement(TranscriptLine, { words: first, mode: 'soundItOut' }))
    const earlier = new Set<Host>()
    for (const g of ['冰箱', '里', '的', '牛奶', '是']) for (const h of subtree(wordBox(r.root, g))) earlier.add(h)

    log.updated = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', true, true)], mode: 'soundItOut' }))
    expect(log.updated.filter((h) => earlier.has(h)).length).toBe(0)
    expect(texts(r.root).some((t) => t.props.children === '打扫')).toBe(true)

    // Final: colour and aid arrive; still nothing earlier changes.
    log.updated = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', false, true)], mode: 'soundItOut' }))
    expect(log.updated.filter((h) => earlier.has(h)).length).toBe(0)
    expect(log.updated.length).toBeGreaterThan(0)
  })

  test('a word state change updates only that word, and its box keeps the locked width', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    const target = wordBox(r.root, '冰箱')
    const others = new Set<Host>()
    for (const g of ['里', '的', '牛奶', '是']) for (const h of subtree(wordBox(r.root, g))) others.add(h)
    // The new word reserved its aid, so it has a band child holding the aid stack.
    expect(texts(target).some((t) => t.props.children === 'bing')).toBe(true)

    log.updated = []
    r.render(createElement(TranscriptLine, { words: [{ ...FINAL[0]!, state: 'known' }, ...FINAL.slice(1)], mode: 'soundItOut' }))

    expect(log.updated.filter((h) => others.has(h)).length).toBe(0)
    const box = wordBox(r.root, '冰箱')
    expect(box === target).toBe(true) // same native view, not remounted
    // The lock sits on the glyph-and-aid column, so punctuation after the word keeps its place too.
    const column = [...subtree(box)].find((h) => h.type === 'View' && (h.props.layout as { flexDirection?: string } | undefined)?.flexDirection === 'column')!
    expect((column.props.layout as { minWidth?: number }).minWidth).toBe(LOCKED_WIDTH)
    expect(texts(box).some((t) => t.props.children === 'bing')).toBe(false) // aid hidden, width held
  })

  test('re-rendering with equal but new word objects updates nothing at all', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    log.updated = []
    log.created = 0
    r.render(createElement(TranscriptLine, { words: FINAL.map((x) => ({ ...x, aid: x.aid?.map((s) => ({ ...s })) })), mode: 'soundItOut' }))
    expect(log.updated.length).toBe(0)
    expect(log.created).toBe(0)
  })

  test('changing the reading-aid mode re-lays out the line once (owner asked for it)', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    log.updated = []
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'both' }))
    expect(log.updated.length).toBeGreaterThan(0)
    expect(texts(r.root).some((t) => t.props.children === 'bīngxiāng')).toBe(true)
  })

  test('a word arriving in a live line resolves in; earlier words get no motion call', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut', live: true }))
    const earlier = new Set<Host>()
    for (const g of ['冰箱', '里', '的', '牛奶', '是']) for (const h of subtree(wordBox(r.root, g))) earlier.add(h)

    log.motion = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '谁', 'practising', true)], mode: 'soundItOut', live: true }))
    const body = [...subtree(wordBox(r.root, '谁'))].find((h) => h.type === 'MotionView')!
    const entrance = body.props.entrance as { from: { blur: number; opacity: number }; timing: { duration: number } }
    expect(entrance.from.blur).toBe(4)
    expect(entrance.from.opacity).toBe(0.2)
    expect(entrance.timing.duration).toBe(0.2)
    // Every arriving word shares one entrance object: no allocation per word.
    const first = [...subtree(wordBox(r.root, '冰箱'))].find((h) => h.type === 'MotionView')!
    expect(first.props.entrance === body.props.entrance).toBe(true)
    expect(log.motion.filter((m) => earlier.has(m.host)).length).toBe(0)
  })

  test('words of a saved line simply are there: no entrance', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    const bodies = [...subtree(r.root)].filter((h) => h.type === 'MotionView' && h.parent?.type === 'View')
    expect(bodies.length).toBeGreaterThan(0)
    expect(bodies.every((h) => h.props.entrance === undefined)).toBe(true)
  })

  test('finalising and changing state cross-fade that word only', () => {
    const r = makeRenderer()
    const partial = [...FINAL, w('6', '打扫', 'new', true, true)]
    r.render(createElement(TranscriptLine, { words: partial, mode: 'soundItOut', live: true }))
    const others = new Set<Host>()
    for (const g of ['冰箱', '里', '的', '牛奶', '是']) for (const h of subtree(wordBox(r.root, g))) others.add(h)
    const tail = subtree(wordBox(r.root, '打扫'))

    log.motion = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', false, true)], mode: 'soundItOut', live: true }))
    expect(log.motion.some((m) => m.call === 'crossfade' && tail.has(m.host))).toBe(true)
    expect(log.motion.filter((m) => others.has(m.host)).length).toBe(0)

    log.motion = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'known', false, true)], mode: 'soundItOut', live: true }))
    expect(log.motion.some((m) => m.call === 'crossfade' && subtree(wordBox(r.root, '打扫')).has(m.host))).toBe(true)
    expect(log.motion.filter((m) => others.has(m.host)).length).toBe(0)
  })
})
