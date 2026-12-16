// History's sentence sheet plays the line's own recording. Mounts the real Conversation screen over a real
// learning core, taps a line's English (the sentence sheet), taps Play or Play slowly in the sheet, and reads
// what the app's speech service asked the native sound player to do (the Bun stand-in of `app-platform`'s
// SoundPlayer, with its two play calls recorded). Proves which sound is chosen and at what rate; how it sounds
// on a phone is not proven here.

import '../../learn/__tests__/nativeHarness'
import { useDevGlobals } from '../../learn/__tests__/nativeHarness'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { createElement, type ComponentType } from 'react'
import { SoundPlayer, type PlaybackStart, type SpeechLanguage } from 'app-platform'
import type { Speech } from '../../../app/speech'
import { SLOW_RATE } from '../../../core/speech'
import type { DataDeps } from '../deps'
import { makeRenderer, type Host } from './render'

useDevGlobals()

type Call = { method: 'playFile'; path: string; rate: number } | { method: 'speak'; text: string; language: SpeechLanguage; rate: number }

/** What the native player was asked to play, in order. Files in `missing` are not on disk (playFile throws, as on iOS). */
const calls: Call[] = []
const missing = new Set<string>()
const proto = SoundPlayer.prototype
const original = { playFile: proto.playFile, speak: proto.speak }
let ids = 0

beforeAll(() => {
  proto.playFile = function (path: string, rate: number): PlaybackStart {
    calls.push({ method: 'playFile', path, rate })
    if (missing.has(path)) throw new Error(`The file "${path}" couldn't be opened`)
    return { id: ++ids, durationMs: 2000 / rate, estimated: false }
  }
  proto.speak = function (text: string, language: SpeechLanguage, rate: number): PlaybackStart {
    calls.push({ method: 'speak', text, language, rate })
    return { id: ++ids, durationMs: 1500 / rate, estimated: true }
  }
})

afterAll(() => {
  proto.playFile = original.playFile
  proto.speak = original.speak
})

const settle = (ms = 30) => new Promise<void>((resolve) => setTimeout(resolve, ms))

let speech: Speech
let DepsProvider: typeof import('../deps').DepsProvider
let createFixtureDeps: typeof import('../fixtures').createFixtureDeps
let Conversation: ComponentType<any>

beforeAll(async () => {
  speech = (await import('../../../app/services')).speech
  ;({ DepsProvider } = await import('../deps'))
  ;({ createFixtureDeps } = await import('../fixtures'))
  Conversation = (await import('../routes')).historyRoutes.find((r) => r.name === 'Conversation')!.component
})

afterEach(() => {
  speech.stop()
  calls.length = 0
  missing.clear()
})

interface Line {
  readonly id: string
  readonly speaker: string
  readonly language: 'zh' | 'en'
  readonly text: string
  readonly translation: string
  readonly audioPath?: string
}

const LINES: readonly Line[] = [
  { id: 'r1', speaker: 'S1', language: 'zh', text: '你要牛奶还是咖啡？', translation: 'Do you want milk or coffee?', audioPath: '/clips/r1.wav' },
  { id: 'o1', speaker: 'owner', language: 'zh', text: '咖啡，谢谢。', translation: 'Coffee, thanks.', audioPath: '/clips/o1.wav' },
  { id: 'r2', speaker: 'S1', language: 'zh', text: '冰箱里的牛奶是谁的？', translation: 'Whose milk is in the fridge?', audioPath: '/clips/r2.wav' },
  { id: 'r3', speaker: 'S1', language: 'zh', text: '我明天去买。', translation: "I'll buy some tomorrow.", audioPath: '/clips/gone.wav' },
  { id: 'o2', speaker: 'owner', language: 'en', text: 'See you tomorrow.', translation: '明天见。', audioPath: '/clips/o2.wav' },
]

/** A conversation of `LINES` on a real core, with r2's clip deleted the way Settings › Data deletes clips. */
function setup(): { deps: DataDeps; id: string } {
  const deps = createFixtureDeps('empty')
  const start = deps.now() - 10 * 60_000
  LINES.forEach((line, i) => deps.core.finalizeUtterance({ ...line, time: start + i * 30_000 }))
  deps.history.deleteClips(['r2'])
  deps.history.refresh()
  const day = deps.history.days()[0]!
  const id = deps.history.conversationsOn(day).find((c) => c.utteranceIds.includes('r1'))!.id
  return { deps, id }
}

function find(host: Host, match: (h: Host) => boolean): Host | undefined {
  if (match(host)) return host
  for (const child of host.children) {
    const hit = find(child, match)
    if (hit !== undefined) return hit
  }
  return undefined
}

type Recognizer = { onTap?: (r: unknown, view: unknown) => void; onLongPress?: (r: { state: number }, view: unknown) => void; minimumPressDuration?: number }

function recognizers(host: Host): Recognizer[] {
  return (host.props.gestureRecognizers as Recognizer[] | undefined) ?? []
}

/** A tap on the line's English: its nearest ancestor with a tap recognizer (the kit's PressableEnglish). */
function tapEnglish(root: Host, english: string): void {
  let host = find(root, (h) => h.type === 'MotionText' && h.props.text === english)
  expect(host).toBeDefined()
  while (host !== undefined && host !== null && !recognizers(host).some((r) => r.onTap !== undefined)) host = host.parent ?? undefined
  expect(host).toBeDefined()
  const tap = recognizers(host!).find((r) => r.onTap !== undefined)!
  tap.onTap!(tap, host)
}

/** A press on an IconButton (a hold recognizer: began, then ended). */
function press(root: Host, label: string): void {
  const host = find(root, (h) => h.props.accessibilityLabel === label)
  expect(host).toBeDefined()
  const hold = recognizers(host!).find((r) => r.onLongPress !== undefined)!
  hold.onLongPress!({ state: 1 }, host)
  hold.onLongPress!({ state: 3 }, host)
}

/** Opens line `id`'s sentence sheet and presses Play (or Play slowly); returns the native calls it made. */
async function playLine(lineId: string, slow: boolean): Promise<Call[]> {
  const { deps, id } = setup()
  const line = LINES.find((l) => l.id === lineId)!
  const r = makeRenderer()
  const element = createElement(DepsProvider, { value: deps }, createElement(Conversation, { route: { params: { conversationId: id } } }))
  r.render(element)
  await settle()
  r.render(element)
  expect(r.errors).toEqual([])
  tapEnglish(r.root, line.language === 'zh' ? line.translation : line.text)
  await settle()
  const sentence = line.language === 'zh' ? line.text : line.translation
  press(r.root, slow ? `Play ${sentence} slowly` : `Play ${sentence}`)
  await settle()
  // Still playing (the stand-in never ends a sound), so the sheet's button draws its playback line, fallback included.
  expect(speech.getPlaying()).toMatchObject({ slow, target: { text: sentence } })
  return [...calls]
}

describe('History: the sentence sheet plays the line', () => {
  test("a roommate's line plays its own recording", async () => {
    expect(await playLine('r1', false)).toEqual([{ method: 'playFile', path: '/clips/r1.wav', rate: 1 }])
  })

  test('slowly, the same recording plays at 0.65x (pitch kept by the native time-pitch unit)', async () => {
    expect(await playLine('r1', true)).toEqual([{ method: 'playFile', path: '/clips/r1.wav', rate: SLOW_RATE }])
  })

  test("the owner's own Chinese line plays the owner's recording", async () => {
    expect(await playLine('o1', false)).toEqual([{ method: 'playFile', path: '/clips/o1.wav', rate: 1 }])
    speech.stop()
    calls.length = 0
    expect(await playLine('o1', true)).toEqual([{ method: 'playFile', path: '/clips/o1.wav', rate: SLOW_RATE }])
  })

  test('a line whose clip was deleted (Settings › Data, Delete clips) speaks in the device voice', async () => {
    expect(await playLine('r2', false)).toEqual([{ method: 'speak', text: '冰箱里的牛奶是谁的？', language: 'zh-CN', rate: 1 }])
    speech.stop()
    calls.length = 0
    expect(await playLine('r2', true)).toEqual([{ method: 'speak', text: '冰箱里的牛奶是谁的？', language: 'zh-CN', rate: SLOW_RATE }])
  })

  test('a line whose clip file is gone from the phone falls back to the device voice, normal and slow', async () => {
    missing.add('/clips/gone.wav')
    // The player reports the file it could not open (console.warn in the app); kept out of the test output.
    const warned: unknown[] = []
    const warn = console.warn
    console.warn = (...args: unknown[]) => void warned.push(args)
    try {
      await goneFallsBack()
    } finally {
      console.warn = warn
    }
    expect(warned).toHaveLength(2)
  })

  async function goneFallsBack(): Promise<void> {
    expect(await playLine('r3', false)).toEqual([
      { method: 'playFile', path: '/clips/gone.wav', rate: 1 },
      { method: 'speak', text: '我明天去买。', language: 'zh-CN', rate: 1 },
    ])
    speech.stop()
    calls.length = 0
    expect(await playLine('r3', true)).toEqual([
      { method: 'playFile', path: '/clips/gone.wav', rate: SLOW_RATE },
      { method: 'speak', text: '我明天去买。', language: 'zh-CN', rate: SLOW_RATE },
    ])
  }

  test("the owner's English line: the sheet shows its Chinese translation, which the English recording does not hold, so the voice speaks the Chinese", async () => {
    expect(await playLine('o2', false)).toEqual([{ method: 'speak', text: '明天见。', language: 'zh-CN', rate: 1 }])
  })
})
