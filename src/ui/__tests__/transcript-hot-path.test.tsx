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

// The screens' shared harness (src/screens/learn/__tests__/nativeHarness.ts) has the same list: `mock.module` is global
// to the test process, so when this file registers first the screen tests that run after it still render their rows.
// (Importing the harness itself would register its other stubs over this file's.)
interface StubSource {
  items: readonly { type: string; key: string; data: unknown }[]
  replaceData(next: readonly { type: string; key: string; data: unknown }[]): void
  subscribe(listener: () => void): () => void
}
function createListDataSource(): StubSource {
  const listeners = new Set<() => void>()
  const source: StubSource = {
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
function List({ dataSource, renderers }: { dataSource: StubSource; renderers: Record<string, (info: unknown) => unknown> }) {
  const react = createRequire(import.meta.url)('react') as typeof import('react')
  const items = react.useSyncExternalStore(dataSource.subscribe, () => dataSource.items)
  return react.createElement('View', null, items.map((item, index) => react.createElement('View', { key: `${item.type}:${item.key}` }, renderers[item.type]!({ item, index }) as never)))
}

mock.module('nitro-ui-renderer', () => ({
  View: 'View',
  Text: 'Text',
  Image: 'Image',
  MaskedView: 'MaskedView',
  ScrollView: 'ScrollView',
  ScrollViewContent: 'ScrollViewContent',
  TextInput: 'TextInput',
  // The shared harness's list, so a screen test that runs after this file in one process still renders its rows.
  List,
  createListDataSource,
  Appearance: { setColorScheme() {} },
  TapGestureRecognizer: StubRecognizer,
  LongPressGestureRecognizer: StubRecognizer,
  PanGestureRecognizer: StubRecognizer,
  GestureRecognizerState: { Possible: 0, Began: 1, Changed: 2, Ended: 3, Cancelled: 4, Failed: 5 },
  AnimationCurve: { Linear: 0, EaseIn: 1, EaseOut: 2, EaseInOut: 3 },
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  useKeyboardInset: () => 0,
  Keyboard: { dismiss: () => Promise.resolve() },
}))
mock.module('nitro-ui-renderer/hybrids', () => ({ ImageFactory: { loadFromSymbol: () => ({}) } }))
// The same stub as the screens' shared harness (src/screens/learn/__tests__/nativeHarness.ts): `mock.module` is global
// to the test process, so a narrower stub here broke the screen tests when the whole suite ran in one process.
mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' }, Linking: { openURL: () => Promise.resolve() } }))
;(globalThis as { __DEV__?: boolean }).__DEV__ = false

// ---- A counting host renderer --------------------------------------------------------------------

interface Host {
  type: string
  props: Record<string, unknown>
  parent: Host | null
  children: Host[]
  updates: number
}

const log = { created: 0, updated: [] as Host[], motion: [] as { host: Host; call: string }[], fronts: [] as { host: Host; call: string; args: number[] }[] }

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
      if (type === 'MotionReveal') {
        // The word reveal's calls: whether the line flows, and each word's boxes with their delay and duration.
        host.setFlow = (flow: boolean) => log.fronts.push({ host, call: 'setFlow', args: [flow ? 1 : 0] })
        host.reveal = (from: number, to: number, delay: number, duration: number) => log.fronts.push({ host, call: 'reveal', args: [from, to, delay, duration] })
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
    /** Runs updates React scheduled on its own (a store subscription such as the appearance). */
    async flush() {
      await Promise.resolve()
      reconciler.flushSyncWork()
    },
  }
}

// ---- Helpers --------------------------------------------------------------------------------------

function texts(host: Host, out: Host[] = []): Host[] {
  if (host.type === 'Text') out.push(host)
  // A native English line (MotionText) carries its whole string as a prop.
  if (host.type === 'MotionText') out.push({ ...host, props: { ...host.props, children: host.props.text } })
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

let TranscriptLine: ComponentType<{ words: readonly LineWord[]; mode: 'soundItOut' | 'pinyin' | 'both' | 'none'; reveal?: readonly number[] }>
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
    for (const box of after) expect((box.props.layout as { height: number }).height).toBe(46)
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

  test('words arrive whole, at their times (docs/MOTION.md): one reveal per word over its boxes, none for a word without a time', () => {
    const r = makeRenderer()
    log.fronts = []
    const at = performance.now() + 1000
    // FINAL is 5 words, 7 boxes; the stager has released the first four.
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut', reveal: [at, at + 300, at + 600, at + 900] }))
    const reveals = log.fronts.filter((f) => f.call === 'reveal')
    expect(log.fronts[0]!.call).toBe('setFlow')
    expect(log.fronts[0]!.args[0]).toBe(1)
    expect(reveals.length).toBe(4)
    // Each word's boxes together, in order, back to back; a word is never split.
    let end = 0
    for (const f of reveals) {
      expect(f.args[0]).toBe(end)
      expect(f.args[1]).toBeGreaterThan(f.args[0]!)
      end = f.args[1]!
    }
    expect(end).toBeLessThan(7)
    // Delays follow the times (seconds from now), evenly.
    expect(reveals[1]!.args[2]! - reveals[0]!.args[2]!).toBeCloseTo(0.3, 2)
    expect(reveals.every((f) => f.args[3]! > 0)).toBe(true)

    // A partial word laid out at the end: no entrance of its own, drawn in its final ink, and no reveal until it has a time.
    log.fronts = []
    log.motion = []
    const earlier = hostsOf(r.root, EARLIER)
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '谁', 'practising', true)], mode: 'soundItOut', reveal: [at, at + 300, at + 600, at + 900] }))
    const box = wordBoxes(r.root, '谁')[0]!
    expect(box.props.entrance).toBeUndefined()
    expect(log.fronts.filter((f) => f.call === 'reveal').length).toBe(0)
    expect(log.motion.filter((m) => earlier.has(m.host)).length).toBe(0)
    expect(box.children[0]!.props.color).toBe(wordBoxes(r.root, '是')[0]!.children[0]!.props.color)
  })

  test('characters of a saved line simply are there: no entrance, no flow', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    const boxes = EARLIER.flatMap((g) => wordBoxes(r.root, g))
    expect(boxes.every((h) => h.props.entrance === undefined)).toBe(true)
    expect(log.fronts.at(-1)!.call).toBe('setFlow')
    expect(log.fronts.at(-1)!.args[0]).toBe(0)
  })

  test('a word given its time is handed over once; the spotlight cross-fades that word only', () => {
    const r = makeRenderer()
    const at = performance.now()
    const times = [at, at, at, at, at]
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', true)], mode: 'soundItOut', reveal: times }))
    const others = hostsOf(r.root, EARLIER)
    const tail = () => hostsOf(r.root, ['打扫'])

    log.motion = []
    log.fronts = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', false)], mode: 'soundItOut', reveal: [...times, at + 300] }))
    // Only the new word goes to the native line: its two boxes.
    const reveals = log.fronts.filter((f) => f.call === 'reveal')
    expect(reveals.length).toBe(1)
    expect(reveals[0]!.args.slice(0, 2)).toEqual([7, 9])
    expect(log.motion.filter((m) => others.has(m.host)).length).toBe(0)

    log.motion = []
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '打扫', 'new', false, { spotlight: true })], mode: 'soundItOut', reveal: [...times, at + 300] }))
    expect(log.motion.some((m) => m.call === 'crossfade' && tail().has(m.host))).toBe(true)
    expect(log.motion.filter((m) => others.has(m.host)).length).toBe(0)
  })
  test('the next caption after a flip touches only the tail again', async () => {
    const { setScheme } = await import('../../theme/scheme')
    const r = makeRenderer()
    r.render(createElement(TranscriptLine, { words: FINAL, mode: 'soundItOut' }))
    setScheme('light')
    await r.flush()
    const earlier = hostsOf(r.root, EARLIER)
    log.updated = []
    log.created = 0
    r.render(createElement(TranscriptLine, { words: [...FINAL, w('6', '谁', 'practising', true)], mode: 'soundItOut' }))
    expect(log.updated.filter((h) => earlier.has(h)).length).toBe(0)
    expect(log.created).toBe(2)
    setScheme('dark')
    await r.flush()
  })
})

describe('appearance flip (docs/design/light-appearance.md): every colour changes once, in place, with no re-render in normal use', () => {
  let TranscriptTurn: ComponentType<Record<string, unknown>>
  let scheme: typeof import('../../theme/scheme')
  let tokens: typeof import('../../theme/tokens')
  beforeAll(async () => {
    ;({ TranscriptTurn } = (await import('../transcript/TranscriptTurn')) as never)
    scheme = await import('../../theme/scheme')
    tokens = await import('../../theme/tokens')
  })
  const SAID = [w('s1', '冰箱', 'new', false, { spotlight: true }), w('s2', '里', 'known'), w('s3', '是', 'practising', false, { dots: true, trailing: '。' })]
  const OPEN = [w('o1', '牛奶', 'known'), w('o2', '谁', 'new', true)]
  const line = {
    id: 't1',
    source: 'roommate',
    words: [...SAID, ...OPEN],
    english: '',
    startedAt: 0,
    chunks: [
      { id: 'c1', words: SAID, english: 'The fridge is.', closed: true },
      // Staged on Live: its said line is drawn (it has a time), so its still-arriving word is in its final ink.
      { id: 'c2', words: OPEN, english: 'Whose milk', closed: false, stage: { lead: [0], said: { at: 0, step: 0 } } },
    ],
  }
  const glyphColor = (root: Host, glyph: string) => wordBoxes(root, glyph)[0]!.children[0]!.props.color as number

  test('a flip re-renders the closed chunk once with the light roles, creates and remounts nothing, and animates no character', async () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptTurn, { line, mode: 'soundItOut' }))
    const boxes = hostsOf(r.root, ['冰箱', '里', '是', '牛奶'])
    const dark = tokens.colors.dark
    const light = tokens.colors.light
    expect(glyphColor(r.root, '冰')).toBe(dark.accent)
    // A roommate's Chinese is the secondary line (the English leads).
    expect(glyphColor(r.root, '里')).toBe(dark.inkSecondary)
    const dot = [...hostsOf(r.root, ['是'])].find((h) => h.type === 'View' && (h.props.style as { cornerRadius?: number } | undefined)?.cornerRadius === 1)!
    expect((dot.props.style as { background: number }).background).toBe(dark.ink)

    log.created = 0
    log.updated = []
    log.motion = []
    scheme.setScheme('light')
    await r.flush()
    // The same native views, recoloured: nothing was created, nothing remounted.
    expect(log.created).toBe(0)
    expect(hostsOf(r.root, ['冰箱', '里', '是', '牛奶'])).toEqual(boxes)
    expect(glyphColor(r.root, '冰')).toBe(light.accent)
    expect(glyphColor(r.root, '里')).toBe(light.inkSecondary)
    expect(glyphColor(r.root, '谁')).toBe(light.inkSecondary) // still arriving: already in its final ink
    expect((dot.props.style as { background: number }).background).toBe(light.ink)
    const english = texts(r.root).find((t) => t.props.children === 'The fridge is.')!
    expect(english.props.color).toBe(light.ink)
    // A colour change of unchanged glyphs: the window cross-fades it (MotionKit). No character box runs its own
    // mark or final cross-fade, which a role-blind comparison would have triggered on every box.
    expect(log.motion.length).toBe(0)
    // Each recoloured view is updated once.
    const counts = new Map<Host, number>()
    for (const h of log.updated) counts.set(h, (counts.get(h) ?? 0) + 1)
    expect(Math.max(...counts.values())).toBe(1)

    // Normal use afterwards: rendering the same turn again updates nothing.
    log.updated = []
    r.render(createElement(TranscriptTurn, { line, mode: 'soundItOut' }))
    expect(log.updated.length).toBe(0)

    // And back: the dark numbers return exactly.
    scheme.setScheme('dark')
    await r.flush()
    expect(glyphColor(r.root, '冰')).toBe(dark.accent)
    expect(glyphColor(r.root, '里')).toBe(dark.inkSecondary)
  })

  test('setting the same appearance again re-renders nothing', async () => {
    scheme.setScheme('dark')
    const r = makeRenderer()
    r.render(createElement(TranscriptTurn, { line, mode: 'soundItOut' }))
    log.updated = []
    scheme.setScheme('dark')
    await r.flush()
    expect(log.updated.length).toBe(0)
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

describe('chunk roles (owner, 2026-12-07): the translation leads, what was said is secondary', () => {
  let TranscriptTurn: ComponentType<Record<string, unknown>>
  let tokens: typeof import('../../theme/tokens')
  let types: typeof import('../transcript/types')
  beforeAll(async () => {
    ;({ TranscriptTurn } = (await import('../transcript/TranscriptTurn')) as never)
    tokens = await import('../../theme/tokens')
    types = await import('../transcript/types')
  })

  const MILK = [w('m1', '牛奶', 'new', false, { spotlight: true }), w('m2', '是', 'known'), w('m3', '谁', 'practising', false, { dots: true }), w('m4', '的', 'known', false, { trailing: '？' })]
  const YES = [w('y1', '对', 'known', false, { trailing: '，' }), w('y2', '我', 'known'), w('y3', '在家', 'known', false, { trailing: '。' })]
  const chunk = (id: string, words: readonly LineWord[], english: string, extra: Record<string, unknown> = {}) => ({ id, words, english, closed: true, ...extra })
  const turn = (source: 'roommate' | 'owner', chunks: readonly unknown[]) => ({
    id: `t-${source}`,
    source,
    words: (chunks as { words: readonly LineWord[] }[]).flatMap((c) => c.words),
    english: '',
    startedAt: 0,
    endedAt: 1,
    chunks,
  })
  const order = (root: Host) => texts(root).map((t) => ({ text: String(t.props.children), size: t.props.fontSize as number }))

  test("a roommate's chunk: their English leads at the lead size, their Chinese under it at the secondary size", () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptTurn, { line: turn('roommate', [chunk('c1', MILK, 'Whose milk is it?')]), mode: 'soundItOut' }))
    const shown = order(r.root)
    const firstChinese = shown.findIndex((t) => t.text === '牛')
    const english = shown.filter((t) => /[A-Za-z]/.test(t.text))
    expect(english.map((t) => t.text).join('').trim()).toBe('Whose milk is it?')
    expect(shown.findIndex((t) => t.text.startsWith('Whose'))).toBeLessThan(firstChinese)
    expect(new Set(english.map((t) => t.size))).toEqual(new Set([tokens.chunkLine.lead.en.size]))
    expect(shown[firstChinese]!.size).toBe(tokens.chunkLine.secondary.zh.size)
  })

  test("the owner's chunk: the Chinese said for them leads at the lead size, their English under it", () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptTurn, { line: turn('owner', [chunk('c1', YES, 'Yes, I am.')]), mode: 'soundItOut' }))
    const shown = order(r.root)
    const firstChinese = shown.findIndex((t) => t.text === '对')
    expect(firstChinese).toBe(0)
    expect(shown[0]!.size).toBe(tokens.chunkLine.lead.zh.size)
    const english = shown.filter((t) => /[A-Za-z]/.test(t.text))
    expect(new Set(english.map((t) => t.size))).toEqual(new Set([tokens.chunkLine.secondary.en.size]))
  })

  test('the closing punctuation hangs with its own width (an absolute child of a box that wide gets none)', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptTurn, { line: turn('owner', [chunk('c1', YES, 'Yes, I am.')]), mode: 'soundItOut' }))
    const stop = texts(r.root).find((t) => t.props.children === '。')!
    const layout = stop.props.layout as { position?: string; width?: number }
    expect(layout.position).toBe('absolute')
    expect(layout.width).toBe(tokens.chunkLine.lead.zh.size)
  })

  test('a line that has not arrived holds one line of its role, above what was said', () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptTurn, { line: turn('roommate', [chunk('c1', MILK, '', { closed: false, reserve: 'en' })]), mode: 'soundItOut' }))
    const chunkView = r.root.children[0]!.children[0]!.children.at(-1)!
    const held = chunkView.children[0]!
    expect((held.props.layout as { height?: number }).height).toBe(tokens.chunkLine.lead.en.lineHeight)
  })

  test('quick view: Word marks off plains the spotlight; What was said off drops the secondary line; a closed chunk re-renders once', () => {
    const r = makeRenderer()
    const line = turn('roommate', [chunk('c1', MILK, 'Whose milk is it?'), chunk('c2', YES, 'Yes.')])
    r.render(createElement(TranscriptTurn, { line, mode: 'soundItOut', view: types.DEFAULT_VIEW }))
    const spot = wordBoxes(r.root, '牛')[0]!.children[0]!
    expect(spot.props.color).toBe(tokens.colors.dark.accent)

    const plain = types.transcriptView({ sound: false, marks: false, said: true })
    log.updated.length = 0
    r.render(createElement(TranscriptTurn, { line, mode: 'soundItOut', view: plain }))
    expect(wordBoxes(r.root, '牛')[0]!.children[0]!.props.color).not.toBe(tokens.colors.dark.accent)
    // Only the marked words changed: the spotlight and the dotted word; nothing in the second chunk.
    const touched = new Set(log.updated)
    for (const host of hostsOf(r.root, ['对', '我', '在家'])) expect(touched.has(host)).toBe(false)

    log.updated.length = 0
    r.render(createElement(TranscriptTurn, { line, mode: 'soundItOut', view: plain }))
    expect(log.updated.length).toBe(0)

    r.render(createElement(TranscriptTurn, { line, mode: 'soundItOut', view: types.transcriptView({ sound: false, marks: true, said: false }) }))
    expect(texts(r.root).some((t) => t.props.children === '牛')).toBe(false)
  })

  // Round 7 (UX-3): the screen reader reads a chunk in the order it is drawn, the lead line first, on both sides.
  const element = (root: Host): Host | undefined => {
    if (root.props.accessible === true && typeof root.props.accessibilityLabel === 'string' && root.props.accessibilityRole === undefined) return root
    for (const c of root.children) {
      const found = element(c)
      if (found !== undefined) return found
    }
    return undefined
  }
  const drawnOrder = (root: Host, lines: readonly string[]) => {
    const shown = texts(root).map((t) => String(t.props.children)).join('')
    return [...lines].sort((a, b) => shown.indexOf(a.replace(/ /g, '').slice(0, 2)) - shown.indexOf(b.replace(/ /g, '').slice(0, 2)))
  }

  for (const side of ['roommate', 'owner'] as const) {
    test(`the screen reader reads ${side === 'owner' ? "the owner's" : "a roommate's"} chunk as drawn: the lead line, then what was said`, () => {
      const r = makeRenderer()
      const words = side === 'owner' ? YES : MILK
      const english = side === 'owner' ? 'Yes, I am.' : 'Whose milk is it?'
      r.render(createElement(TranscriptTurn, { line: turn(side, [chunk('c1', words, english)]), mode: 'soundItOut' }))
      const chinese = words.map((x) => x.text + (x.trailing ?? '')).join('')
      const label = element(r.root)?.props.accessibilityLabel as string
      expect(drawnOrder(r.root, [chinese, english])).toEqual(side === 'owner' ? [chinese, english] : [english, chinese])
      expect(label).toBe(drawnOrder(r.root, [chinese, english]).join(' '))
    })
  }

  test('a finished chunk offers each Chinese word as a custom action that opens what a tap opens; a streaming one offers none', () => {
    const r = makeRenderer()
    const pressed: string[] = []
    const onWordPress = (word: LineWord) => pressed.push(word.text)
    r.render(createElement(TranscriptTurn, { line: turn('roommate', [chunk('c1', MILK, 'Whose milk is it?')]), mode: 'soundItOut', onWordPress }))
    const actions = element(r.root)?.props.accessibilityActions as readonly { name: string; onActivate: () => void }[]
    expect(actions.map((a) => a.name)).toEqual(['Look up 牛奶', 'Look up 是', 'Look up 谁', 'Look up 的'])
    actions[0]!.onActivate()
    // The same handler a tap on 牛 calls.
    const tap = wordBoxes(r.root, '牛')[0]!.props.gestureRecognizers as { onTap?: () => void }[]
    tap[0]!.onTap?.()
    expect(pressed).toEqual(['牛奶', '牛奶'])

    const owner = makeRenderer()
    owner.render(createElement(TranscriptTurn, { line: turn('owner', [chunk('c1', YES, 'Yes, I am.')]), mode: 'soundItOut', onWordPress }))
    expect((element(owner.root)?.props.accessibilityActions as { name: string }[]).map((a) => a.name)).toEqual(['Look up 对', 'Look up 我', 'Look up 在家'])

    const streaming = makeRenderer()
    streaming.render(createElement(TranscriptTurn, { line: turn('roommate', [chunk('c1', MILK, 'Whose milk', { closed: false })]), mode: 'soundItOut', onWordPress }))
    expect(element(streaming.root)).toBeUndefined()
  })

  test("a word's focus box covers all its characters: the first box is the element and spans the word", () => {
    const r = makeRenderer()
    r.render(createElement(TranscriptTurn, { line: turn('roommate', [chunk('c1', MILK, 'Whose milk is it?')]), mode: 'soundItOut' }))
    const [first, second] = wordBoxes(r.root, '牛奶')
    expect(String(first!.props.accessibilityLabel).startsWith('牛奶')).toBe(true)
    expect(first!.props.accessibilitySpan).toBe(2)
    expect(second!.props.accessibilityElementsHidden).toBe(true)
    const [one] = wordBoxes(r.root, '是')
    expect(one!.props.accessibilitySpan).toBeUndefined()
  })
})
