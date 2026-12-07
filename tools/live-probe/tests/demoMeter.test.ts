import { expect, test } from 'bun:test'
import { DemoLiveEngine } from '../../../src/live/demoEngine'
import { lineMeter, METER_FRAME_MS } from '../../../src/live/demoMeter'
import { DEMO_SCRIPT } from '../../../src/live/demoScript'
import { DEFAULT_LIVE_CONFIG, type MeterEvent } from '../../../src/live/types'

const speechMs = (pieces: number) => Math.max(pieces, 2) * 1000

/** Local maxima of the centre bar that rise well above the dip before them: one per syllable, roughly. */
function peaks(values: number[]): number {
  let count = 0
  let low = Infinity
  for (let i = 1; i < values.length - 1; i++) {
    low = Math.min(low, values[i]!)
    if (values[i]! >= values[i - 1]! && values[i]! > values[i + 1]! && values[i]! - low > 0.12) {
      count += 1
      low = Infinity
    }
  }
  return count
}

test('each scripted line moves with its syllables and rests after it', () => {
  for (const [index, line] of DEMO_SCRIPT.entries()) {
    const ms = speechMs(line.source.length)
    const frames = lineMeter(line, ms, index + 1)
    const text = line.source.join('')
    const syllables = line.language === 'zh-Hans'
      ? [...text].filter((c) => /\p{Script=Han}/u.test(c)).length
      : text.split(/\s+/).filter(Boolean).length
    const centre = frames.map((frame) => frame.bands[2]!)
    // Syllables at 30 frames a second: most of them show as their own rise and fall.
    expect(peaks(centre)).toBeGreaterThan(syllables * 0.45)
    // Loudness: normal speech reaches most of the range without sitting at the top.
    const voiced = frames.filter((frame) => frame.isVoice).map((frame) => Math.max(...frame.bands)).sort((a, b) => a - b)
    expect(voiced[Math.floor(voiced.length / 2)]!).toBeGreaterThan(0.3)
    expect(voiced.at(-1)!).toBeLessThanOrEqual(1)
    // Silence before the first syllable and after the line: still dots.
    expect(frames[0]!.bands.every((band) => band === 0)).toBe(true)
    const last = frames.at(-1)!
    expect(last.isVoice).toBe(false)
    expect(last.bands.every((band) => band === 0)).toBe(true)
    expect(frames.length * METER_FRAME_MS).toBeGreaterThan(ms)
  }
})

test('a sentence end inside a line settles to dots; a comma does not', () => {
  const line = DEMO_SCRIPT[3]! // "Hey, did you finish the groceries? I bought milk and eggs this morning."
  const frames = lineMeter(line, speechMs(line.source.length), 1)
  const firstVoice = frames.findIndex((frame) => frame.isVoice)
  const lastVoice = frames.findLastIndex((frame) => frame.isVoice)
  const gaps = frames.slice(firstVoice, lastVoice).filter((frame) => !frame.isVoice).length
  expect(gaps).toBeGreaterThan(0) // after "groceries?"
  expect(gaps * METER_FRAME_MS).toBeLessThan(400)
})

test('never a constant loop: repeats of a line differ, and lines differ from each other', () => {
  const line = DEMO_SCRIPT[0]!
  const a = lineMeter(line, 5000, 1).map((frame) => frame.bands.join())
  const b = lineMeter(line, 5000, 6).map((frame) => frame.bands.join())
  expect(a).not.toEqual(b)
  const shapes = new Set(lineMeter(line, 5000, 1).filter((frame) => frame.isVoice).map((frame) => frame.bands.map((v) => v.toFixed(1)).join()))
  expect(shapes.size).toBeGreaterThan(20)
})

test('demo engine sends the meter on its own channel: syllables, still between lines, the phone speaking', async () => {
  const scale = 0.05
  const engine = new DemoLiveEngine({ timeScale: scale, loop: false })
  const meter: MeterEvent[] = []
  let general = 0
  engine.subscribe((event) => {
    if ((event.type as string) === 'meter') general += 1
  })
  const unsubscribe = engine.subscribeMeter((event) => meter.push(event))
  await engine.start({ ...DEFAULT_LIVE_CONFIG, apiKey: '' })
  // Through the first two lines and the phone's Chinese for the owner's line.
  await Bun.sleep(16_000 * scale + 100)
  await engine.stop()
  unsubscribe()
  expect(general).toBe(0)
  expect(meter.some((event) => event.isVoice && Math.max(...event.bands) > 0.4)).toBe(true)
  // A still reading is sent once, not repeated.
  for (let i = 1; i < meter.length; i++) {
    const still = (event: MeterEvent) => !event.isVoice && event.level === 0 && event.bands.every((band) => band === 0)
    if (still(meter[i]!) && still(meter[i - 1]!)) expect(meter[i]!.isPhoneSpeaking).not.toBe(meter[i - 1]!.isPhoneSpeaking)
  }
  // The owner's line is played in Chinese from the loudspeaker (demo route: earsAndSpeaker): flagged, bars still.
  const phone = meter.filter((event) => event.isPhoneSpeaking)
  expect(phone.length).toBeGreaterThan(0)
  expect(phone.every((event) => !event.isVoice && event.bands.every((band) => band === 0))).toBe(true)
  // Rate while speaking: about 30 a second of script time.
  const voiced = meter.filter((event) => event.isVoice)
  const spanMs = (voiced.at(-1)!.timestampMs - voiced[0]!.timestampMs) / scale
  expect(voiced.length / (spanMs / 1000)).toBeGreaterThan(10)
})
