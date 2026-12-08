// Mounts every History and Settings screen with its dev fixture under React's own reconciler, the way
// src/ui/__tests__/transcript-hot-path.test.tsx does: NitroUI's native modules are plain host types and
// List renders every item. It proves each screen and state mounts, reads its data through the real core,
// History store and settings store, and shows the text the mockup shows. It proves nothing about layout,
// colour or frame time on a device.

// The shared native stubs first (src/screens/learn/__tests__/nativeHarness.ts): one superset for every
// screen mount test, so no test file sees another's partial stubs.
import '../../learn/__tests__/nativeHarness'
import { pushes, useDevGlobals } from '../../learn/__tests__/nativeHarness'
import { beforeAll, describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'
import { createElement, type ComponentType } from 'react'

useDevGlobals()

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
        getFrameInWindow: () => ({ x: 0, y: 400, width: 390, height: 72 }),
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
  // The native English line (MotionText, src/ui/transcript/EnglishLine.tsx) carries its string as a prop.
  if (host.type === 'MotionText' && typeof host.props.text === 'string') out.push(host.props.text)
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

  test('history-03: search for 牛奶, no count line, the matched word as its own run', async () => {
    const text = await mount('History', { devState: 'search' })
    expect(text).toContain('Cancel')
    expect(text).not.toMatch(/\d+ lines?/)
    expect(text).toContain('Today, 9:40 PM')
    expect(text).toContain('| 牛奶 |')
    expect(flat(text)).toContain('Whose milk is in the fridge?')
  })

  test('history-03: no results', async () => {
    const text = await mount('History', { devState: 'searchNoResults' })
    expect(text).toContain('No lines with 饺子')
  })

  test('history-02: the calm transcript: names by the rule, plain Chinese, a gloss per spotlight, no "You"', async () => {
    const id = pushesFor('History')
    const text = await mount('Conversation', { devState: 'populated', conversationId: id })
    expect(text).toMatch(/Today, 9:40 PM/)
    const all = flat(text)
    for (const s of ['Speaker 2', 'Lin', '冰箱里的牛奶是谁的？', '我做了红烧肉，做多了。', 'Are you eating at home tonight?']) expect(all).toContain(s)
    // Each spotlight's gloss line: the word, how it sounds, its meaning here.
    expect(text).toContain('红烧肉 | hoong | - | shao | - | roh | red braised pork')
    expect(text).not.toContain('| You |')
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
  test('settings-01 main list: the one-AirPod case has no ear choices', async () => {
    const text = await mount('Settings', { devState: 'populated' })
    for (const s of ['Gemini key', '•••• 7Qx', 'Speakers', 'Words you know', 'HSK 2', 'Spelling', 'Sound it out', 'Data and privacy', 'Latency', '0.62 s behind', 'About']) {
      expect(text).toContain(s)
    }
    expect(text).toMatch(/Speakers \| 2/)
    expect(text).not.toContain('Your ear')
    expect(text).not.toContain('Output')
    // Once two AirPods have been in use, the ear choices appear.
    const two = await mount('Settings', { devState: 'twoBuds' })
    for (const s of ['Your ear', 'Left', 'Right', 'Output', 'Automatic']) expect(two).toContain(s)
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
    expect(ok).toContain('Automatic')
    // The engine's own reason stays visible on a refused mode.
    const refused = await mount('SettingsOutput', { devState: 'routeSpeakerRefused' })
    expect(refused).toContain('This phone would not switch to its speaker (route refused): English plays in the earbud; Chinese is captions only.')
    const switching = await mount('SettingsOutput', { devState: 'routeSpeakerSwitching' })
    expect(switching).toContain('so the sound switches between them.')
    const guess = await mount('SettingsOutput', { devState: 'routeAutoGuess' })
    expect(guess).toContain('Now: AirPods and speaker, a guess')
    expect(guess).toContain('AirPods connected; how many are in is unknown, so one is assumed.')
    expect(await mount('SettingsOutput', { devState: 'routeMono' })).toContain("Mono Audio is on, so the ears can't be split.")
    expect(await mount('SettingsOutput', { devState: 'noHeadphones' })).toContain("AirPods aren't connected.")
  })

  test('settings-07 reading aid: three spellings, no "None"', async () => {
    const text = await mount('SettingsReadingAid', { devState: 'populated' })
    for (const s of ['Sound it out', 'Pinyin', 'Both', 'xièxie', ' / xièxie']) expect(text).toContain(s)
    expect(text).not.toContain('None')
  })

  test('settings-03 speakers', async () => {
    const text = await mount('SettingsSpeakers', { devState: 'populated' })
    expect(text).toContain('Lin')
    expect(text).toContain('Speaker 2')
    expect(text).toContain('Heard today')
  })

  test('settings-03 speakers from the learned voices: the owner first as "You", provisional voices not listed', async () => {
    const owner = await mount('SettingsSpeakers', { devState: 'voicesOwner' })
    expect(owner.indexOf('You')).toBeGreaterThanOrEqual(0)
    expect(owner.indexOf('You')).toBeLessThan(owner.indexOf('Lin'))
    expect(owner).toContain('Speaker 2')
    expect(owner).not.toContain('Speaker 3')
    const confirmed = await mount('SettingsSpeakers', { devState: 'voicesConfirmed' })
    expect(confirmed).toContain('Speaker 3')
    expect(confirmed).not.toContain('You')
    expect(await mount('SettingsSpeakers', { devState: 'voicesProvisional' })).toContain('No speakers yet')
    expect(await mount('SettingsSpeakers', { devState: 'voicesUnknown' })).toContain('No speakers yet')
  })

  test('settings-05 with speaker recognition: voices, Forget voices, and the boundary says voices stay on the iPhone as numbers', async () => {
    const text = await mount('SettingsData', { devState: 'voicesOwner' })
    for (const s of ['Voices', 'Forget voices', 'Voices Ting learns are kept on this iPhone as numbers and never sent.']) expect(text).toContain(s)
    const plain = await mount('SettingsData', { devState: 'populated' })
    expect(plain).not.toContain('Forget voices')
  })

  test('settings-04 words you know', async () => {
    const text = await mount('SettingsWords', { devState: 'populated' })
    for (const s of ['None', 'HSK 1', 'HSK 6']) expect(text).toContain(s)
    expect(text).toMatch(/HSK 6 \| \d{1,2},\d{3}/)
  })

  test('settings-05 / 08 data and privacy, the confirm sheet and the undo snackbar', async () => {
    const text = await mount('SettingsData', { devState: 'populated' })
    for (const s of ['Save audio clips', 'Saved clips', '4.2 MB', 'Delete clips', 'Conversations', 'Delete all conversations', 'Google receives the audio while Ting listens, and the text of conversations and searches for translations, meanings and replies.', 'On a key without billing, Google may use it to improve its products, and reviewers may read it.']) {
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
