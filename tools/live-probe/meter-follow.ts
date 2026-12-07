// Lines up the meter feed logged on the simulator (Meter.ios.harness.tsx) with the clip it heard.
//   bun tools/live-probe/meter-follow.ts results/simulator-….json clips/conversation.wav [--rows FROM_S TO_S]
// Prints: how well the feed's level follows the clip's own loudness (correlation at the best lag),
// whether `isVoice` is on during the clip's speech and off in its pauses, and the event rate.
import { readFileSync } from 'node:fs'
import { readWav } from './wav'

type Logged = { t: number; ts: number; b: number[]; l: number; v: boolean; p: boolean }

const [resultPath, clipPath] = process.argv.slice(2)
if (resultPath === undefined || clipPath === undefined) {
  console.error('usage: bun tools/live-probe/meter-follow.ts <result.json> <clip.wav> [--rows FROM_S TO_S]')
  process.exit(2)
}
const result = JSON.parse(readFileSync(resultPath, 'utf8')) as { events: Logged[]; arrivalGapMs: Record<string, number> }
const clip = readWav(readFileSync(clipPath))
const STEP_MS = 1000 / 30

// The clip's loudness every 33 ms (dBFS) and whether it is speech (above -45 dBFS).
const step = Math.round((clip.sampleRate * STEP_MS) / 1000)
const loudness: number[] = []
for (let start = 0; start + step <= clip.samples.length; start += step) {
  let energy = 0
  for (let i = start; i < start + step; i++) energy += (clip.samples[i]! / 32768) ** 2
  loudness.push(10 * Math.log10(energy / step + 1e-12))
}
const speech = loudness.map((db) => db > -45)

// The feed resampled on the same 33 ms grid, by native timestamp from the first event.
const events = result.events
const origin = events[0]!.ts
const feed = (lagMs: number, pick: (event: Logged) => number): number[] => {
  const out: number[] = []
  let index = 0
  for (let k = 0; k < loudness.length; k++) {
    const at = origin + k * STEP_MS + lagMs
    while (index < events.length - 1 && events[index + 1]!.ts <= at) index++
    out.push(pick(events[index]!))
  }
  return out
}
const correlation = (a: number[], b: number[]) => {
  const n = Math.min(a.length, b.length)
  const ma = a.slice(0, n).reduce((s, x) => s + x, 0) / n
  const mb = b.slice(0, n).reduce((s, x) => s + x, 0) / n
  let num = 0, da = 0, db = 0
  for (let i = 0; i < n; i++) {
    num += (a[i]! - ma) * (b[i]! - mb)
    da += (a[i]! - ma) ** 2
    db += (b[i]! - mb) ** 2
  }
  return num / Math.sqrt(da * db)
}
// The first event arrives when audio starts; find the lag (clip time → feed time) that fits best.
const clipDb = loudness.map((db) => Math.max(-70, db))
let best = { lagMs: 0, r: -1 }
for (let lag = -300; lag <= 1500; lag += 10) {
  const r = correlation(clipDb, feed(lag, (event) => event.l))
  if (r > best.r) best = { lagMs: lag, r }
}
const bars = feed(best.lagMs, (event) => Math.max(...event.b))
const voice = feed(best.lagMs, (event) => (event.v ? 1 : 0))
const inSpeech = speech.filter(Boolean).length
const voiceInSpeech = speech.filter((s, i) => s && voice[i] === 1).length
// Pauses: frames at least 300 ms into a stretch of non-speech (after the hangover and release).
const settled = speech.map((s, i) => !s && speech.slice(Math.max(0, i - 9), i + 1).every((x) => !x))
const settledCount = settled.filter(Boolean).length
const stillInPause = settled.filter((s, i) => s && voice[i] === 0 && bars[i] === 0).length
const durationS = (events.at(-1)!.ts - origin) / 1000

console.log(`events ${events.length} over ${durationS.toFixed(1)} s; arrival gap p50 ${result.arrivalGapMs.p50?.toFixed(1)} ms, p95 ${result.arrivalGapMs.p95?.toFixed(1)} ms`)
console.log(`level follows the clip's loudness: r = ${best.r.toFixed(3)} at ${best.lagMs} ms`)
console.log(`bars follow the clip's loudness: r = ${correlation(clipDb, bars).toFixed(3)}`)
console.log(`voice on during the clip's speech: ${((voiceInSpeech / inSpeech) * 100).toFixed(1)} % of ${inSpeech} frames`)
console.log(`still dots in the clip's pauses (≥ 300 ms in): ${((stillInPause / Math.max(1, settledCount)) * 100).toFixed(1)} % of ${settledCount} frames`)

const rows = process.argv.indexOf('--rows')
if (rows > 0) {
  const from = Number(process.argv[rows + 1]) * 30
  const to = Number(process.argv[rows + 2]) * 30
  const feedBars = (k: number) => {
    const at = origin + k * STEP_MS + best.lagMs
    return events.findLast((event) => event.ts <= at) ?? events[0]!
  }
  for (let k = from; k < Math.min(to, loudness.length); k++) {
    const event = feedBars(k)
    const clipBar = '#'.repeat(Math.max(0, Math.round((loudness[k]! + 60) / 6))).padEnd(10)
    const meter = event.b.map((v) => '#'.repeat(Math.round(v * 8)).padEnd(8)).join('|')
    console.log(`${(k * STEP_MS / 1000).toFixed(2).padStart(6)} clip ${clipBar} meter ${meter} ${event.v ? 'voice' : '     '}`)
  }
}
