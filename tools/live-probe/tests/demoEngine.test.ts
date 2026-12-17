import { expect, test } from 'bun:test'
import { DemoLiveEngine } from '../../../src/live/demoEngine'
import { DEMO_SCRIPT } from '../../../src/live/demoScript'
import { percentile, summarize } from '../../../src/live/stats'
import { DEFAULT_LIVE_CONFIG, type LiveEvent } from '../../../src/live/types'

test('nearest-rank percentiles match the native LatencyStats', () => {
  const values = Array.from({ length: 50 }, (_, i) => i + 51)
  expect(percentile(values, 50)).toBe(75)
  expect(percentile(values, 95)).toBe(98)
  expect(summarize([{ capture: 40, model: 1900, playout: 250, lag: 2190 }]).lag).toEqual({ p50: 2190, p95: 2190 })
})

test('demo engine replays the conversation with the measured event order', async () => {
  const engine = new DemoLiveEngine({ timeScale: 0.02, loop: false })
  const events: LiveEvent[] = []
  engine.subscribe((event) => events.push(event))
  await engine.start({ ...DEFAULT_LIVE_CONFIG, apiKey: '' })
  await Bun.sleep(40_000 * 0.02 + 300)
  await engine.stop()
  const states = events.flatMap((e) => (e.type === 'state' ? [e.event.state] : []))
  expect(states).toEqual(['connecting', 'listening', 'idle'])
  const finals = events.flatMap((e) => (e.type === 'transcript' && e.event.isFinal ? [e.event] : []))
  const first = DEMO_SCRIPT[0]!
  const firstSource = finals.find((e) => e.utteranceId === 'demo-1' && e.role === 'source')
  const firstTranslation = finals.find((e) => e.utteranceId === 'demo-1' && e.role === 'translation')
  expect(firstSource?.text).toBe(first.source.join('').trim())
  expect(firstSource?.session).toBe('zh-Hans')
  expect(firstTranslation?.text).toBe(first.translation.join('').trim())
  expect(firstTranslation?.language).toBe('en')
  // Source text comes with its script segments; translations carry none.
  expect(firstSource?.segments?.map((segment) => segment.text).join('')).toBe(firstSource?.text)
  expect(firstSource?.segments?.[0]?.language).toBe('zh')
  expect(firstSource?.segments?.[0]?.units).toBe([...first.source.join('')].filter((c) => /\p{Script=Han}/u.test(c)).length)
  expect(firstTranslation?.segments).toBeUndefined()
  // Partials grow before the final arrives, and the translation lags the source.
  const partials = events.flatMap((e) => (e.type === 'transcript' && e.event.utteranceId === 'demo-1' ? [e.event] : []))
  expect(partials.filter((e) => e.role === 'source' && !e.isFinal).length).toBe(first.source.length)
  const timings = events.flatMap((e) => (e.type === 'timing' ? [e.event] : []))
  expect(timings.length).toBeGreaterThanOrEqual(3)
  expect(timings[0]!.lagMs).toBeGreaterThan(2000 * 0.02 * 0.9)
  const levels = events.filter((e) => e.type === 'level').length
  expect(levels).toBeGreaterThan(10)
  expect(engine.getLatencySummary().samples).toBe(timings.length)
})

test('demo engine plays the places as the native engine does, and reports them in the route', async () => {
  const engine = new DemoLiveEngine({ timeScale: 0.001, loop: false })
  const routes: LiveEvent[] = []
  engine.subscribe((event) => { if (event.type === 'route') routes.push(event) })
  await engine.start({ ...DEFAULT_LIVE_CONFIG, apiKey: '', chinesePlace: 'leftEar', englishPlace: 'phone' })
  let route = engine.getRoute()
  expect([route.activeMode, route.englishPlaying, route.chinesePlaying, route.inputSource]).toEqual(['earsAndSpeaker', 'phone', 'leftEar', 'phone'])
  expect(route.earbudsConnected && route.airpodsMicAvailable).toBe(true)
  engine.setPlaces('bothEars', 'none', 'airpods')
  route = engine.getRoute()
  expect([route.activeMode, route.englishPlaying, route.chinesePlaying, route.inputSource, route.isModeGuess]).toEqual(['bothEars', 'bothEars', 'none', 'airpods', false])
  engine.setPlaces('phone', 'none', 'airpods')
  route = engine.getRoute()
  expect([route.activeMode, route.englishPlaying, route.inputSource, route.isModeGuess]).toEqual(['earsAndSpeaker', 'bothEars', 'phone', true])
  expect(route.modeReason).toContain("can't play")
  engine.setPlaces('auto', 'auto', 'phone')
  route = engine.getRoute()
  expect([route.activeMode, route.englishPlaying, route.chinesePlaying, route.modeReason?.includes("can't")]).toEqual(['earsAndSpeaker', 'bothEars', 'phone', false])
  expect(routes.length).toBe(4)
  await engine.stop()
})
