// Mounts every History and Settings screen with its dev fixture under React's own reconciler, the way
// src/ui/__tests__/transcript-hot-path.test.tsx does: NitroUI's native modules are plain host types and
// List renders every item. It proves each screen and state mounts, reads its data through the real core,
// History store and settings store, and shows the text the mockup shows. It proves nothing about layout,
// colour or frame time on a device.

import { beforeAll, describe, expect, mock, test } from 'bun:test'
import { createRequire } from 'node:module'
import { createElement, useSyncExternalStore, type ComponentType } from 'react'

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

interface FakeSource {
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

function List({ dataSource, renderers }: { dataSource: FakeSource; renderers: Record<string, (info: unknown) => unknown> }) {
  const items = useSyncExternalStore(dataSource.subscribe, () => dataSource.items)
  return createElement(
    'View',
    null,
    items.map((item, index) => createElement('View', { key: `${item.type}:${item.key}` }, renderers[item.type]!({ item, index }) as never)),
  )
}

const pushes: { name: string; params: unknown }[] = []
const navigation = {
  push: (name: string, params: unknown) => void pushes.push({ name, params }),
  goBack: () => {},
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
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
  useKeyboardInset: () => 0,
}))
mock.module('nitro-ui-renderer/hybrids', () => ({ ImageFactory: { loadFromSymbol: () => ({}) } }))
mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' }, Linking: { openURL: () => Promise.resolve() } }))
mock.module('nitro-ui-navigation', () => ({ useNavigation: () => navigation }))
mock.module('nitro-mmkv', () => ({
  MMKV: class {
    private map = new Map<string, string>()
    getString(k: string) {
      return this.map.get(k)
    }
    set(k: string, v: string) {
      this.map.set(k, v)
    }
    remove(k: string) {
      return this.map.delete(k)
    }
  },
}))
// The app's services start the native engine; every screen here gets fixture dependencies instead.
mock.module(new URL('../../../app/services.ts', import.meta.url).pathname, () => ({ core: null, engine: null, settings: null, speech: null }))
;(globalThis as { __DEV__?: boolean }).__DEV__ = true
;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0)
;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = (id: number) => clearTimeout(id)

interface Host {
  type: string
  props: Record<string, unknown>
  children: Host[]
  parent: Host | null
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
    createInstance: (type: string, props: Record<string, unknown>) =>
      ({
        type,
        props,
        children: [],
        parent: null,
        getFrame: () => ({ x: 0, y: 0, width: 390, height: 844 }),
        setTranslation() {},
        setScale() {},
        setBackgroundColor() {},
        focus() {},
        animate: () => ({ startAnimation() {} }),
        animateSpring: () => ({ startAnimation() {} }),
      }) as unknown as Host,
    createTextInstance() {
      throw new Error('text instances are never used')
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
  const root: Host = { type: 'root', props: {}, children: [], parent: null }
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
  }
}

function allText(host: Host, out: string[] = []): string[] {
  if (host.type === 'Text') {
    const c = host.props.children ?? host.props.text
    out.push(Array.isArray(c) ? c.join('') : String(c))
  }
  if (host.type === 'TextInput' && typeof host.props.placeholder === 'string') out.push(`[${host.props.placeholder}]`)
  for (const child of host.children) allText(child, out)
  return out
}

/** Text runs joined as they read: English is one Text per word, Chinese one per word too. */
const flat = (text: string) => text.split(' | ').join('')

const settle = () => new Promise<void>((resolve) => setTimeout(() => resolve(), 250))

let routes: Record<string, ComponentType<any>> = {}

beforeAll(async () => {
  const history = (await import('../routes')).historyRoutes
  const settings = (await import('../../settings/routes')).settingsRoutes
  routes = Object.fromEntries([...history, ...settings].map((r) => [r.name, r.component]))
})

async function mount(name: string, params: Record<string, unknown>): Promise<string> {
  const r = makeRenderer()
  r.render(createElement(routes[name]!, { route: { params } }))
  await settle()
  r.render(createElement(routes[name]!, { route: { params } }))
  expect(r.errors).toEqual([])
  return allText(r.root).join(' | ')
}

describe('History screens mount with every fixture state', () => {
  test('history-01: days with conversations, 12-hour times, who spoke and length', async () => {
    const text = await mount('History', { devState: 'populated' })
    for (const s of ['History', 'Today', 'Yesterday', '9:40 PM', '冰箱里的牛奶是谁的？', 'Speaker 2 and Lin, 8 min', '8:12 AM', 'Lin, 2 min']) {
      expect(text).toContain(s)
    }
  })

  test('history-04: the empty state', async () => {
    const text = await mount('History', { devState: 'empty' })
    expect(text).toContain('No conversations yet')
    expect(text).not.toContain('Today')
  })

  test('history-03: search for 牛奶 with the count and the matched word as its own run', async () => {
    const text = await mount('History', { devState: 'search' })
    expect(text).toContain('Cancel')
    expect(text).toMatch(/\d+ lines/)
    expect(text).toContain('Today, 9:40 PM')
    expect(text).toContain('| 牛奶 |')
    expect(flat(text)).toContain('Whose milk is in the fridge?')
  })

  test('history-03: no results', async () => {
    const text = await mount('History', { devState: 'searchNoResults' })
    expect(text).toContain('No lines with 饺子')
  })

  test('history-02: a conversation transcript with speakers, words and English', async () => {
    const id = pushesFor('History')
    const text = await mount('Conversation', { devState: 'populated', conversationId: id })
    expect(text).toMatch(/Today, 9:40 PM/)
    for (const s of ['Speaker 2', 'Lin', 'You', '冰箱', '牛奶', '红烧肉', 'wahn | - | shahng']) expect(text).toContain(s)
    for (const s of ['Whose milk is in the fridge?', "Sure, I'd love some. Thank you!", '红烧肉，做多了。']) expect(flat(text)).toContain(s)
  })
})

/** The fixture's 9:40 PM conversation id: `<today>/fx<n>`, found through the fixture itself. */
function pushesFor(_: string): string {
  const d = new Date()
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${day}/fx12`
}

describe('Settings screens mount with every fixture state', () => {
  test('settings-01 main list', async () => {
    const text = await mount('Settings', { devState: 'populated' })
    for (const s of ['Gemini key', '•••• 7Qx', 'Your ear', 'Left', 'Right', 'Output', 'One AirPod each', 'Speakers', 'Words you know', 'HSK 2', 'Reading aid', 'Sound it out', 'Data and privacy', 'Latency', '0.62 s behind', 'About']) {
      expect(text).toContain(s)
    }
    expect(text).toMatch(/Speakers \| 2/)
  })

  test('settings-02 key: set, checking, rejected, offline, no clipboard, none', async () => {
    expect(await mount('SettingsKey', { devState: 'populated' })).toContain('[AIzaSyD4••••••••••••••7Qx]')
    expect(await mount('SettingsKey', { devState: 'keyChecking' })).toContain('Checking')
    expect(await mount('SettingsKey', { devState: 'keyRejected' })).toContain('Google rejected this key. Paste a new one.')
    expect(await mount('SettingsKey', { devState: 'keyOffline' })).toContain("No internet. The key is saved and will be checked when you're online.")
    expect(await mount('SettingsKey', { devState: 'keyNoClipboard' })).toContain('The clipboard has no key.')
    const none = await mount('SettingsKey', { devState: 'noKey' })
    expect(none).toContain('[API key]')
    expect(none).not.toContain('Remove key')
    expect(none).toContain('Stored only on this iPhone.')
  })

  test('output modes with their real availability', async () => {
    const ok = await mount('SettingsOutput', { devState: 'populated' })
    expect(ok).toContain('English in your left ear, Chinese in the right')
    const refused = await mount('SettingsOutput', { devState: 'routeSpeakerRefused' })
    expect(refused).toContain("This iPhone won't play the AirPods and its speaker together.")
    expect(await mount('SettingsOutput', { devState: 'routeMono' })).toContain("Mono Audio is on, so the ears can't be split.")
    expect(await mount('SettingsOutput', { devState: 'noHeadphones' })).toContain("AirPods aren't connected.")
  })

  test('settings-07 reading aid: the sample line and each option', async () => {
    const text = await mount('SettingsReadingAid', { devState: 'populated' })
    for (const s of ['Sound it out', 'Pinyin', 'Both', 'None', '谢谢', 'xièxie', ' / xièxie']) expect(text).toContain(s)
  })

  test('settings-03 speakers', async () => {
    const text = await mount('SettingsSpeakers', { devState: 'populated' })
    expect(text).toContain('Lin')
    expect(text).toContain('Speaker 2')
    expect(text).toContain('Heard today')
  })

  test('settings-04 words you know', async () => {
    const text = await mount('SettingsWords', { devState: 'populated' })
    for (const s of ['None', 'HSK 1', 'HSK 6']) expect(text).toContain(s)
    expect(text).toMatch(/HSK 6 \| \d{1,2},\d{3}/)
  })

  test('settings-05 / 08 data and privacy, the confirm sheet and the undo snackbar', async () => {
    const text = await mount('SettingsData', { devState: 'populated' })
    for (const s of ['Save audio clips', 'Saved clips', '4.2 MB', 'Delete clips', 'Conversations', 'Delete all conversations', 'Audio goes to Google only while Ting is listening.']) {
      expect(text).toContain(s)
    }
    const confirm = await mount('SettingsData', { devState: 'deleteConfirm' })
    expect(confirm).toContain('Delete all conversations?')
    expect(confirm).toContain("5 conversations and their clips will be deleted. This can't be undone.")
    expect(confirm).toContain('Cancel')
    const undo = await mount('SettingsData', { devState: 'clipsDeleted' })
    expect(undo).toContain('Clips deleted')
    expect(undo).toContain('Undo')
  })

  test('settings-06 latency, measured and not yet', async () => {
    const text = await mount('SettingsLatency', { devState: 'populated' })
    for (const s of ['0.62 s', 'behind the speaker, last 42 lines', 'Slowest 5%', '1.04 s', 'Microphone to Google', '0.11 s', 'Gaps in the audio', '0.4 per min']) {
      expect(text).toContain(s)
    }
    expect(await mount('SettingsLatency', { devState: 'latencyEmpty' })).toContain('Nothing measured yet')
  })

  test('about: the licence attribution', async () => {
    const text = await mount('SettingsAbout', { devState: 'populated' })
    expect(text).toContain('Dictionary: CC-CEDICT (MDBG), CC BY-SA 4.0.')
    expect(text).toContain('CC BY-SA 4.0')
  })
})
