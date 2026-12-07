// Mounts every development state of Learn, the review session, Phrases and Search under React's own
// reconciler with NitroUI's native modules replaced by plain host objects (the kit's hot-path test does
// the same). It proves each state renders without throwing and shows the words its mockup shows. It
// says nothing about native layout or pixels: the coordinator's simulator screenshots do that.

import { beforeAll, describe, expect, mock, test } from 'bun:test'
import { createRequire } from 'node:module'
import type { ComponentType } from 'react'
import { createElement } from 'react'
import { createLearningCore, createMemoryStorage, loadDictionary } from '../../../core'
import { createStubSpeech } from '../../../app/speech'
import { DEFAULT_SETTINGS } from '../../../app/settings'

class StubRecognizer {
  isEnabled = true
  state = 0
  minimumPressDuration = 0.5
  onTap?: unknown
  onLongPress?: unknown
  onPan?: unknown
  gestureRecognizerShouldBegin?: unknown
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
  Keyboard: { dismiss: () => Promise.resolve() },
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
  useKeyboardInset: () => 0,
}))
mock.module('nitro-ui-renderer/hybrids', () => ({ ImageFactory: { loadFromSymbol: () => ({}) } }))
mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' } }))
mock.module('app-motionkit', () => ({
  MotionViewHost: 'MotionViewHost',
  MotionBackdropHost: 'MotionBackdropHost',
  MotionKit: class {
    isReduceMotionEnabled() {
      return false
    }
    setReduceMotionListener() {}
  },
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
      this.map.delete(key)
    }
    getAllKeys() {
      return [...this.map.keys()]
    }
  },
}))
const navigation = {
  goBack: () => {},
  navigate: () => {},
  addListener: () => () => {},
}
mock.module('nitro-ui-navigation', () => ({ useNavigation: () => navigation, useRoute: () => ({ params: undefined }) }))
const appCore = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage() })
mock.module('../../../app/services', () => ({
  core: appCore,
  speech: createStubSpeech(),
  settings: { get: () => DEFAULT_SETTINGS, set() {}, subscribe: () => () => {} },
  useSetting: (key: keyof typeof DEFAULT_SETTINGS) => DEFAULT_SETTINGS[key],
  useSettings: () => DEFAULT_SETTINGS,
}))
;(globalThis as { __DEV__?: boolean }).__DEV__ = true

interface Host {
  type: string
  props: Record<string, unknown>
  parent: Host | null
  children: Host[]
}

function host(type: string, props: Record<string, unknown>): Host {
  const h = {
    type,
    props,
    parent: null,
    children: [],
    opacity: 1,
    cornerRadius: 0,
    getFrame: () => ({ x: 0, y: 0, width: 350, height: 60 }),
    getFrameInWindow: () => ({ x: 0, y: 400, width: 390, height: 60 }),
    setTranslation() {},
    setScale() {},
    setBackgroundColor() {},
    animate: () => ({ startAnimation() {} }),
    animateSpring: () => ({ startAnimation() {} }),
    focus: () => true,
    blur: () => true,
    setText() {},
  }
  // Any other native method (motion steps, looks) is a no-op that returns another no-op.
  const noop: unknown = new Proxy(() => noop, { get: (_, key) => (key === 'then' ? undefined : noop) })
  return new Proxy(h, { get: (target, key) => (key in target ? (target as Record<string | symbol, unknown>)[key] : noop) }) as unknown as Host
}

function makeRenderer() {
  const fromApp = createRequire(import.meta.url)
  const fromRenderer = createRequire(fromApp.resolve('nitro-ui-renderer/package.json'))
  const createReconciler = fromRenderer('react-reconciler') as (config: unknown) => any
  let priority = 32
  const append = (parent: Host, child: Host) => {
    child.parent = parent
    parent.children.push(child)
  }
  const remove = (parent: Host, child: Host) => {
    parent.children.splice(parent.children.indexOf(child), 1)
  }
  const config = {
    supportsMutation: true,
    supportsPersistence: false,
    supportsHydration: false,
    supportsMicrotasks: true,
    isPrimaryRenderer: true,
    noTimeout: -1,
    createInstance: (type: string, props: Record<string, unknown>) => host(type, props),
    createTextInstance() {
      throw new Error('text outside <Text>')
    },
    shouldSetTextContent: (type: string) => type === 'Text',
    appendInitialChild: append,
    appendChild: append,
    appendChildToContainer: append,
    insertBefore(parent: Host, child: Host, before: Host) {
      child.parent = parent
      parent.children.splice(parent.children.indexOf(before), 0, child)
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
  const root = host('root', {})
  const errors: unknown[] = []
  const onError = (e: unknown) => errors.push(e)
  const container = reconciler.createContainer(root, 0, null, false, null, '', onError, onError, onError, () => {}, null)
  return {
    root,
    errors,
    render(element: unknown) {
      reconciler.updateContainerSync(element, container, null, null)
      reconciler.flushSyncWork()
    },
    unmount() {
      reconciler.updateContainerSync(null, container, null, null)
      reconciler.flushSyncWork()
    },
  }
}

function allText(h: Host, out: string[] = []): string[] {
  if (h.type === 'Text') {
    const c = h.props.children
    out.push(Array.isArray(c) ? c.join('') : String(c ?? h.props.text ?? ''))
  }
  for (const child of h.children) allText(child, out)
  return out
}

let screens: Record<string, ComponentType<any>>

beforeAll(async () => {
  screens = {
    Learn: (await import('../LearnScreen')).LearnScreen,
    ReviewSession: (await import('../ReviewSessionScreen')).ReviewSessionScreen,
    Phrases: (await import('../../phrases/PhrasesScreen')).PhrasesScreen,
    Search: (await import('../../search/SearchScreen')).SearchScreen,
  }
})

const settle = (ms = 30) => new Promise<void>((r) => setTimeout(() => r(), ms))

async function mount(screen: string, params: object | undefined, wait = 30): Promise<string> {
  const r = makeRenderer()
  r.render(createElement(screens[screen]!, { route: { params } }))
  await settle(wait)
  const text = allText(r.root).join(' | ')
  r.unmount()
  if (r.errors.length > 0) throw r.errors[0]
  return text
}

describe('every state mounts and shows what its mockup shows', () => {
  test('learn-01 queue', async () => {
    const t = await mount('Learn', { fixture: 'queue' })
    expect(t).toContain('Learn')
    expect(t).toContain('红烧肉')
    // The core's daily limit of 20 new cards decides how much of the fixture's 18 texts is due.
    expect(t).toMatch(/\d+ words and 3 phrases from this week/)
    expect(t).toMatch(/Review \d+/)
  })
  test('learn-02 nothing due', async () => {
    const t = await mount('Learn', { fixture: 'empty' })
    expect(t).toContain('Nothing due')
    expect(t).toContain('Practise speaking')
  })
  test('learn-02 with nothing to practise has no action', async () => {
    const t = await mount('Learn', { fixture: 'emptyNothingToPractise' })
    expect(t).toContain('Nothing due')
    expect(t).not.toContain('Practise speaking')
  })
  test('learn-03 listening card front', async () => {
    const t = await mount('ReviewSession', { fixture: 'listen' })
    expect(t).toMatch(/^4 of \d+ \|/)
    expect(t).toContain('Lin, ')
    expect(t).toContain('Show')
  })
  test('learn-04 revealed with grades', async () => {
    const t = await mount('ReviewSession', { fixture: 'listenRevealed' })
    for (const s of ['红烧肉', 'I made braised pork, and made too much.', 'Again', 'Hard', 'Good', 'Easy']) expect(t).toContain(s)
  })
  test('learn-05 speaking card ready', async () => {
    const t = await mount('ReviewSession', { fixture: 'speak' })
    expect(t).toMatch(/9 of \d+/)
    // Respellings are plain letters; tone is drawn.
    expect(t).toContain('chur')
    for (const s of ['Lin asked', '你吃饭了吗？', 'Have you eaten?', '吃', '你', '呢', 'I have. And you?']) expect(t).toContain(s)
    expect(t).not.toContain('Again')
  })
  test('learn-06 recording: traces arrive', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakRecording' }, 900)
    expect(t).toContain('吃')
  })
  test('learn-07 result: one summary line, retry and Next', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakResult' })
    expect(t).toMatch(/\d of 4 tones\./)
    expect(t).toContain('Next')
  })
  test('speaking card without a recorder: listen and self-grade', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakSelfGrade' })
    expect(t).toContain('Good')
    expect(t).not.toContain('tones.')
  })
  test('learn-08 session end', async () => {
    const t = await mount('ReviewSession', { fixture: 'done' })
    for (const s of ['You know 4 more words', '红烧肉', '冰箱', '14 more reviewed. Next review on Tuesday.', 'Done']) expect(t).toContain(s)
  })
  test('phrases-01 list', async () => {
    const t = await mount('Phrases', { fixture: 'list' })
    expect(t).toContain('Phrases')
    expect(t).toContain('做多了')
    expect(t).toMatch(/Heard from (Lin|Speaker 2), /)
  })
  test('phrases-02 empty', async () => {
    const t = await mount('Phrases', { fixture: 'empty' })
    expect(t).toContain('No phrases yet')
  })
  test('phrase sheet: Practise', async () => {
    const t = await mount('Phrases', { fixture: 'sheet' })
    expect(t).toMatch(/Practis(e|ing)/)
  })
  test('search-01 recent', async () => {
    const t = await mount('Search', { fixture: 'recent' })
    for (const s of ['Cancel', 'fridge', '红烧肉', 'where is the charger']) expect(t).toContain(s)
  })
  test('search-02 English', async () => {
    const t = await mount('Search', { fixture: 'english' })
    expect(t).toContain('冰箱')
  })
  test('search-03 Chinese', async () => {
    const t = await mount('Search', { fixture: 'chinese' })
    expect(t).toContain('牛奶')
  })
  test('search-04 how it sounds', async () => {
    const t = await mount('Search', { fixture: 'sound' })
    // What the core's search returns for "sheeyeh" today: single syllables (谢 写 鞋 …). The mockup also
    // shows 谢谢; that ranking is the core's (reported).
    for (const s of ['谢', '鞋', '写']) expect(t).toContain(s)
  })
  test('search-05 sentence: translated first', async () => {
    const t = await mount('Search', { fixture: 'sentence' }, 600)
    expect(t).toContain('充电器在哪里？')
    expect(t).toContain('Translated')
    expect(t).toContain('充电器')
  })
  test('search-06 no match', async () => {
    const t = await mount('Search', { fixture: 'noResult' }, 600)
    expect(t).toContain('No match for “qwzx”')
  })
  test('search-07 offline', async () => {
    const t = await mount('Search', { fixture: 'offline' }, 600)
    expect(t).toContain('Translating a sentence needs a connection.')
    expect(t).toContain('充电器')
  })
  test('search-08 word sheet over the results', async () => {
    const t = await mount('Search', { fixture: 'wordSheet' })
    expect(t).toContain('冰箱')
    expect(t).toMatch(/Save/)
  })
  test('search-09 sentence saved', async () => {
    const t = await mount('Search', { fixture: 'phraseSaved' }, 600)
    expect(t).toContain('Where is the charger?')
    expect(t).toContain('Saved')
  })
})
