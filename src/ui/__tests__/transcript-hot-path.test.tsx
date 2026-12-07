// Verifies the caption hot path without a device: the real TranscriptLine / Word components run under
// React's own reconciler with a host config that records every native view created and every prop update
// (NitroUI's host config calls the same two hooks, createInstance and commitUpdate). The NitroUI native
// modules are replaced with plain host types, since bun cannot load the native runtime.
//
// What it proves (calm transcript): the line draws only characters, one box each; when a word is appended,
// revised, finalised or becomes the spotlight, no earlier word's native views receive any update or any
// motion call, and no box changes size. Motion (docs/MOTION.md): a character arriving in a live line carries
// the shared caption entrance; a saved line's carry none; finalising and the spotlight cross-fade that word only.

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
        // What a native layout pass would report (the peek measures rows with it).
        getFrame: () => ({ x: 0, y: 0, width: 24, height: 34 }),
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

/** A word's character boxes (the MotionView around each glyph Text). */
function wordBoxes(root: Host, glyphs: string): Host[] {
  const all = texts(root)
  return [...glyphs].map((ch) => {
    const text = all.find((t) => t.props.children === ch)
    if (text === undefined || text.parent === null) throw new Error(`no Text "${ch}"`)
    return text.parent
  })
}

function subtree(host: Host, out: Set<Host> = new Set()): Set<Host> {
  out.add(host)
  for (const c of host.children) subtree(c, out)
  return out
}

function hostsOf(root: Host, words: readonly string[]): Set<Host> {
  const out = new Set<Host>()
  for (const g of words) for (const box of wordBoxes(root, g)) subtree(box, out)
  return out
}

function w(id: string, text: string, state: LineWord['state'], isPartial = false, extra: Partial<LineWord> = {}): LineWord {
  return {
    id,
    text,
    state,
    isPartial,
    aid: [...text].map((_, i) => ({ respelling: i === 0 ? 'bing' : 'shyahng', pinyin: i === 0 ? 'bīng' : 'xiāng', tone: 1 })),
    ...extra,
  }
}

// ---- Tests ----------------------------------------------------------------------------------------

let TranscriptLine: ComponentType<{ words: readonly LineWord[]; mode: 'soundItOut' | 'pinyin' | 'both' | 'none'; live?: boolean }>
let createElement: typeof import('react').createElement

beforeAll(async () => {
  ;({ TranscriptLine } = (await import('../transcript/TranscriptLine')) as never)
  ;({ createElement } = await import('react'))
})

describe('caption hot path (calm transcript: one box per character)', () => {
  const FINAL = [w('1', '冰箱', 'new'), w('2', '里', 'known'), w('3', '的', null), w('4', '牛奶', 'heard', false, { spotlight: true }), w('5', '是', 'practising', false, { dots: true })]
  const EARLIER = ['冰箱', '里', '的', '牛奶', '是']

  test('the line draws characters only: no reading aid, whatever the word state', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'both' }))
    const shown = texts(r.root).map((t) => t.props.children)
    expect(shown).toEqual(['冰', '箱', '里', '的', '牛', '奶', '是'])
  })

  test('appending a word creates only its character boxes and updates no earlier word', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    const earlier = hostsOf(r.root, EARLIER)

    log.created = 0
    log.updated = []
    r.render(createElement(TranscriptLine, { words: [...FINAL.map((x) => ({ ...x })), w('6', '谁', 'practising', true)], mode: 'soundItOut' }))

    expect(log.updated.filter((h) => earlier.has(h)).length).toBe(0)
    // One character: its motion box and its glyph Text.
    expect(log.created).toBe(2)
  })

  test('revising the partial tail touches only the tail word, and only its new character is created', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打', 'new', true)], mode: 'soundItOut' }))
    const earlier = hostsOf(r.root, EARLIER)

    log.updated = []
    log.created = 0
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', true)], mode: 'soundItOut' }))
    expect(log.updated.filter((h) => earlier.has(h)).length).toBe(0)
    expect(log.created).toBe(2)
    expect(texts(r.root).some((t) => t.props.children === '扫')).toBe(true)

    // Final: ink arrives; still nothing earlier changes.
    log.updated = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', false)], mode: 'soundItOut' }))
    expect(log.updated.filter((h) => earlier.has(h)).length).toBe(0)
    expect(log.updated.length).toBeGreaterThan(0)
  })

  test('the spotlight arriving updates only that word, in place, and no box changes size', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    const target = wordBoxes(r.root, '冰箱')
    const others = hostsOf(r.root, ['里', '的', '牛奶', '是'])

    log.updated = []
    r.render(createElement(TranscriptLine, { words: [{ ...FINAL[0]!, spotlight: true }, ...FINAL.slice(1)], mode: 'soundItOut' }))
    expect(log.updated.filter((h) => others.has(h)).length).toBe(0)
    const after = wordBoxes(r.root, '冰箱')
    expect(after[0] === target[0] && after[1] === target[1]).toBe(true) // same native views, not remounted
    for (const box of after) expect((box.props.layout as { height: number }).height).toBe(34)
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

  test('changing the spelling mode touches no word (the line shows no aid)', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    const words = hostsOf(r.root, EARLIER)
    log.updated = []
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'both' }))
    expect(log.updated.filter((h) => words.has(h)).length).toBe(0)
  })

  test('a word arriving in a live line resolves in; earlier words get no motion call', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut', live: true }))
    const earlier = hostsOf(r.root, EARLIER)

    log.motion = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '谁', 'practising', true)], mode: 'soundItOut', live: true }))
    const box = wordBoxes(r.root, '谁')[0]!
    expect(box.type).toBe('MotionView')
    const entrance = box.props.entrance as { from: { blur: number; opacity: number }; timing: { duration: number } }
    expect(entrance.from.blur).toBe(4)
    expect(entrance.from.opacity).toBe(0.2)
    expect(entrance.timing.duration).toBe(0.2)
    // Every arriving character shares one entrance object: no allocation per character.
    expect(wordBoxes(r.root, '冰箱')[0]!.props.entrance === box.props.entrance).toBe(true)
    expect(log.motion.filter((m) => earlier.has(m.host)).length).toBe(0)
  })

  test('characters of a saved line simply are there: no entrance', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    const boxes = EARLIER.flatMap((g) => wordBoxes(r.root, g))
    expect(boxes.every((h) => h.props.entrance === undefined)).toBe(true)
  })

  test('finalising and the spotlight arriving cross-fade that word only', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', true)], mode: 'soundItOut', live: true }))
    const others = hostsOf(r.root, EARLIER)
    const tail = () => hostsOf(r.root, ['打扫'])

    log.motion = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', false)], mode: 'soundItOut', live: true }))
    expect(log.motion.some((m) => m.call === 'crossfade' && tail().has(m.host))).toBe(true)
    expect(log.motion.filter((m) => others.has(m.host)).length).toBe(0)

    log.motion = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', false, { spotlight: true })], mode: 'soundItOut', live: true }))
    expect(log.motion.some((m) => m.call === 'crossfade' && tail().has(m.host))).toBe(true)
    expect(log.motion.filter((m) => others.has(m.host)).length).toBe(0)
  })
})

describe('Swap: strictly out, then in', () => {
  test('the new content is not mounted until the old one has gone out; never both at once', async () => {
    const { Swap } = (await import('../motion/Swap')) as { Swap: ComponentType<{ contentKey: string; children?: unknown }> }
    const r = makeRenderer()
    const textOf = () => texts(r.root).map((t) => t.props.children)
    r.render(createElement(Swap, { contentKey: 'a' }, createElement('Text', null, 'Old label')))
    expect(textOf()).toEqual(['Old label'])

    log.motion = []
    r.render(createElement(Swap, { contentKey: 'b' }, createElement('Text', null, 'New label')))
    // Going out: the old text is still the only text, and it is being animated out.
    expect(textOf()).toEqual(['Old label'])
    expect(log.motion.some((m) => m.call === 'animateLook')).toBe(true)

    await new Promise<void>((resolve) => setTimeout(() => resolve(), 260))
    r.render(createElement(Swap, { contentKey: 'b' }, createElement('Text', null, 'New label')))
    expect(textOf()).toEqual(['New label'])
  })
})
