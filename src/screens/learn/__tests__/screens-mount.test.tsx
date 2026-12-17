// Mounts every development state of Learn, the review session, Phrases and Search under React's own
// reconciler with NitroUI's native modules replaced by plain host objects (the kit's hot-path test does
// the same). It proves each state renders without throwing and shows the words its mockup shows. It
// says nothing about native layout or pixels: the coordinator's simulator screenshots do that.

// The shared native stubs first: they must be registered before anything reaches NitroUI.
import './nativeHarness'
import { useDevGlobals } from './nativeHarness'
import { beforeAll, describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'
import type { ComponentType } from 'react'
import { createElement } from 'react'

useDevGlobals()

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
  // The native English line (MotionText, src/ui/transcript/EnglishLine.tsx) carries its string as a prop.
  if (h.type === 'MotionText' && typeof h.props.text === 'string') out.push(h.props.text)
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
    // No count line under the wall: "Review N" and the wall already say it.
    expect(t).not.toMatch(/from this week/)
    expect(t).toMatch(/Review \d+/)
  })
  test('learn-01 queue: words on the wall are a full character apart, so a one-character word never joins its neighbour', async () => {
    const { zh } = await import('../../../theme/tokens')
    const r = makeRenderer()
    r.render(createElement(screens.Learn!, { route: { params: { fixture: 'queue' } } }))
    await settle()
    const walls: Host[] = []
    const visit = (h: Host) => {
      const layout = h.props.layout as { flexWrap?: string; columnGap?: number } | undefined
      if (h.type === 'View' && layout?.flexWrap === 'wrap' && h.children.some((child) => child.type === 'Text')) walls.push(h)
      h.children.forEach(visit)
    }
    visit(r.root)
    r.unmount()
    expect(walls).toHaveLength(1)
    expect((walls[0]!.props.layout as { columnGap: number }).columnGap).toBeGreaterThanOrEqual(zh.wall.size)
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
    const all = t.replaceAll(' | ', '')
    for (const s of ['我做了红烧肉，做多了。', 'I made braised pork, and made too much.', 'Again', 'Hard', 'Good', 'Easy']) expect(all).toContain(s)
    // The card's word is the spotlight, and its gloss line follows the English.
    expect(t).toContain('红烧肉 | hoong | - | shao | - | roh | red braised pork')
  })
  test('learn-04 the answer resolves as soon as the front is gone: the card waits out the front once', async () => {
    const { choreo } = await import('../../../theme/tokens')
    const r = makeRenderer()
    r.render(createElement(screens.ReviewSession!, { route: { params: { fixture: 'listenRevealed' } } }))
    await settle()
    const answer: { delay?: number }[] = []
    const visit = (h: Host) => {
      const entrance = h.props.entrance as { from: { blur?: number }; timing: { duration: number; delay?: number } } | undefined
      if (entrance !== undefined && entrance.timing.duration === choreo.answer.duration && entrance.from.blur === choreo.answer.look.blur) answer.push(entrance.timing)
      h.children.forEach(visit)
    }
    visit(r.root)
    r.unmount()
    // The sentence, the sound pair and the grade bar. `ListenCard` mounts them only once `leave` has finished, so a
    // delay of their own was a second wait on an empty card (0.22 s, M5).
    expect(answer).toHaveLength(3)
    for (const timing of answer) expect(timing.delay ?? 0).toBe(0)
  })
  test('learn-04 revealed: the play buttons say the sentence, not who said it when (round 9 U5)', async () => {
    const r = makeRenderer()
    r.render(createElement(screens.ReviewSession!, { route: { params: { fixture: 'listenRevealed' } } }))
    await settle()
    const labels: string[] = []
    const visit = (h: Host) => {
      const label = h.props.accessibilityLabel
      if (typeof label === 'string' && label.startsWith('Play ')) labels.push(label)
      h.children.forEach(visit)
    }
    visit(r.root)
    r.unmount()
    expect(labels).toEqual(['Play 我做了红烧肉，做多了。', 'Play 我做了红烧肉，做多了。 slowly'])
  })
  test('labels follow the system text size up to the cap, in place; the transcript keeps its own scale (round 9 I1)', async () => {
    const { setUiTextScale, UI_TEXT_SCALE } = await import('../../../ui/textSize')
    const { en } = await import('../../../theme/tokens')
    const sizes = (h: Host, out: Map<string, number[]> = new Map()) => {
      if (h.type === 'Text') {
        const c = h.props.children
        const text = Array.isArray(c) ? c.join('') : String(c ?? '')
        out.set(text, [...(out.get(text) ?? []), h.props.fontSize as number])
      }
      h.children.forEach((child) => sizes(child, out))
      return out
    }
    const r = makeRenderer()
    try {
      r.render(createElement(screens.ReviewSession!, { route: { params: { fixture: 'listenRevealed' } } }))
      await settle()
      const before = sizes(r.root)
      expect(before.get('Again')).toEqual([en.button.size])
      // A change redraws the mounted labels without a new render from above (a store subscription).
      setUiTextScale(1.4)
      await settle()
      const after = sizes(r.root)
      expect(after.get('Again')).toEqual([Math.round(en.button.size * 1.4 * 2) / 2])
      // The transcript turn's speaker line is sized by the transcript's own rule: the label scale adds nothing.
      const speaker = [...before.keys()].find((k) => k.startsWith('Lin, '))!
      expect(before.get(speaker)).toBeDefined()
      expect(after.get(speaker)).toEqual(before.get(speaker))
      // Past the cap the size stops.
      setUiTextScale(3.1)
      await settle()
      expect(sizes(r.root).get('Again')).toEqual([Math.round(en.button.size * UI_TEXT_SCALE.max * 2) / 2])
    } finally {
      setUiTextScale(1)
      r.unmount()
    }
  })
  test('learn-05 speaking card ready', async () => {
    const t = await mount('ReviewSession', { fixture: 'speak' })
    expect(t).toMatch(/9 of \d+/)
    // Respellings are plain letters; tone is drawn.
    expect(t).toContain('chur')
    for (const s of ['Lin asked', '你吃饭了吗？', 'Have you eaten?', '吃', '你', '呢', 'I have. And you?']) expect(t).toContain(s)
    expect(t).not.toContain('Again')
  })
  test('learn-06 recording: traces arrive; with the microphone lent by live listening, it says so', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakRecording' }, 900)
    expect(t).toContain('吃')
    expect(t).toContain('Listening paused')
  })
  test('learn-05 ready: no paused state before an attempt', async () => {
    const t = await mount('ReviewSession', { fixture: 'speak' })
    expect(t).not.toContain('Listening paused')
  })
  test('learn-07 result: one summary line, retry and Next', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakResult' })
    expect(t).toMatch(/\d of 4 tones sounded right/)
    expect(t).toContain('Next')
    // A result: retry is the quiet icon, not the labelled primary.
    expect(t).not.toMatch(/\| Try again \|/)
  })
  test('result with a syllable Ting could not tell beside one clearly different: only the fix in words, "you" under it', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakResultUnclear' })
    expect(t).toContain('吃 stays high and level.')
    expect(t).not.toMatch(/unclear|sounded right/)
    expect(t).toContain('| you |')
  })
  test('result on weak evidence only: the pitches against their targets, no sentence, the grade bar (round 4)', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakResultWeak' })
    expect(t).not.toMatch(/unclear|sounded right|couldn't tell|\| you \|/)
    expect(t).toContain('Good')
    expect(t).not.toContain('Next')
  })
  test('result with the wrong number of syllables: its own line, no per-syllable calls', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakResultCount' })
    expect(t).toContain('Say all 4 syllables once.')
    expect(t).not.toMatch(/\| unclear \|/)
    expect(t).not.toMatch(/\| you \|/)
  })
  test('result of a recording that failed: the reason once, no per-syllable calls, the owner grades', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakResultFailed' })
    expect(t).toContain('Recording stopped.')
    expect(t).not.toMatch(/\| unclear \|/)
    expect(t).toContain('Good')
    expect(t).not.toContain('Next')
    // Try again is the primary: a labelled pill, not the bare retry icon.
    expect(t).toMatch(/\| Try again \|/)
  })
  test('the wrong number of syllables is not graded automatically: the grade bar, not Next', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakResultCount' })
    expect(t).toContain('Again')
    expect(t).not.toContain('Next')
  })
  test('speaking card without a recorder: listen and self-grade', async () => {
    const t = await mount('ReviewSession', { fixture: 'speakSelfGrade' })
    expect(t).toContain('Good')
    expect(t).not.toContain('tones.')
  })
  test('learn-08 session end', async () => {
    const t = await mount('ReviewSession', { fixture: 'done' })
    // The numbers are their own labels so they can count up in place: "You know | 4 | 4 | more words".
    for (const s of ['You know  | 4 | 4 |  more words', '红烧肉', '冰箱', '14 | 14 |  more reviewed. Next review on Tuesday', 'Done']) expect(t).toContain(s)
    // The fixture runs on the wall clock: late in the day the next review is more than a week out and gains its date.
    expect(t).toMatch(/Next review on Tuesday(\.|, \d+ [A-Z][a-z]+\.)/)
  })
  test('phrases-01 list', async () => {
    const t = await mount('Phrases', { fixture: 'list' })
    expect(t).toContain('Phrases')
    expect(t).toContain('做多了')
    // Rows keep the phrase, its reading and meaning; where it was heard and the literal meaning are in the sheet.
    expect(t).not.toMatch(/Heard from /)
    expect(t).not.toContain('literally')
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
