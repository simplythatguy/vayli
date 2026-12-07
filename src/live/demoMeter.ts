// The demo conversation's meter: a plausible MeterEvent track for one scripted line, so the listen
// control moves with the line's syllables and loudness and rests between lines. Each Han character is a
// syllable; English words count their vowel groups. Commas pause briefly (the bars dip, voice stays);
// sentence ends pause long enough for the dots to settle. Syllables that start with a hiss ("s", "sh",
// "x", "f"…) light the outer bars first. Every value is shaped like the native meter's (§4g): five bars
// in display order, the same attack and release, voice with a 250 ms hangover.
import type { DemoLine } from './demoScript'

/** One meter frame of the track: bars in display order (gated by voice), level, voice. */
export type MeterFrame = { readonly bands: readonly number[]; readonly level: number; readonly isVoice: boolean }

export const METER_FRAME_MS = 1000 / 30

const LEAD_MS = 80
const COMMA_MS = 200
const STOP_MS = 480
const HANGOVER_MS = 250
const ATTACK_MS = 12
const RELEASE_MS = 120
const GATE_ATTACK_MS = 15
const GATE_RELEASE_MS = 90
// Bar shapes in display order (1.4–3 kHz, 250–600, 90–250, 600–1400, 3–7 kHz).
const VOWEL = [0.42, 0.88, 1, 0.68, 0.22] as const
const HISS = [0.85, 0.18, 0.08, 0.32, 1] as const
const HISS_SHARE = 0.28
const CLOSURE_SHARE = 0.18
const HISS_STARTS = /^(s|sh|ch|th|f|z|x|j|c[eiy])/i
const PAUSE = /[，、,;；:：]/u
const STOP = /[。？！.?!]/u

type Syllable = { weight: number; hiss: boolean; stress: number; pauseAfterMs: number }

/** A small deterministic generator, so a line looks the same in tests and differs between repeats. */
function random(seed: number): () => number {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

function syllables(text: string, rand: () => number): Syllable[] {
  const out: Syllable[] = []
  const pause = (ms: number) => {
    const last = out.at(-1)
    if (last !== undefined) last.pauseAfterMs = Math.max(last.pauseAfterMs, ms)
  }
  for (const token of text.match(/\p{Script=Han}|[A-Za-z']+|[^\s\p{Script=Han}A-Za-z']/gu) ?? []) {
    if (/\p{Script=Han}/u.test(token)) {
      // About four in ten Mandarin syllables open with a hiss (x, s, sh, z, zh, c, ch, q, j, f, h).
      out.push({ weight: 1, hiss: rand() < 0.4, stress: 0.8 + 0.2 * rand(), pauseAfterMs: 0 })
    } else if (/[A-Za-z]/.test(token)) {
      const groups = token.toLowerCase().replace(/e$/, '').match(/[aeiouy]+/g)?.length ?? 1
      const count = Math.max(1, groups)
      for (let i = 0; i < count; i++) {
        const hiss = i === 0 ? HISS_STARTS.test(token) : rand() < 0.2
        out.push({ weight: 0.85 + 0.3 * rand(), hiss, stress: i === 0 ? 0.9 + 0.1 * rand() : 0.65 + 0.2 * rand(), pauseAfterMs: 0 })
      }
      pause(30)
    } else if (STOP.test(token)) {
      pause(STOP_MS)
    } else if (PAUSE.test(token)) {
      pause(COMMA_MS)
    }
  }
  const last = out.at(-1)
  if (last !== undefined) last.pauseAfterMs = 0
  return out
}

/**
 * Meter frames for `line` spoken over `speechMs`, every `METER_FRAME_MS`, ending once the bars have
 * settled after the last syllable. `seed` varies the details between repeats of the script.
 */
export function lineMeter(line: DemoLine, speechMs: number, seed: number): MeterFrame[] {
  const rand = random(seed * 7919 + line.source.join('').length)
  const parts = syllables(line.source.join(''), rand)
  const pauses = parts.reduce((sum, part) => sum + part.pauseAfterMs, 0)
  const weights = parts.reduce((sum, part) => sum + part.weight, 0)
  const unitMs = Math.max(60, (speechMs - LEAD_MS - pauses) / Math.max(1, weights))
  const loudness = 0.78 + 0.14 * rand()

  // Syllable spans with their target shape.
  type Span = { from: number; to: number; part: Syllable; tilt: number[] }
  const spans: Span[] = []
  let at = LEAD_MS
  parts.forEach((part, index) => {
    const length = unitMs * part.weight
    const tilt = VOWEL.map(() => 0.85 + 0.3 * rand())
    spans.push({ from: at, to: at + length, part, tilt })
    at += length + part.pauseAfterMs
    // Declination: a sentence starts louder than it ends.
    part.stress *= 1 - 0.2 * (index / Math.max(1, parts.length - 1))
  })
  const end = at + HANGOVER_MS + 400

  const frames: MeterFrame[] = []
  const value = [0, 0, 0, 0, 0]
  let gate = 0
  let lastVoicedMs = -Infinity
  let span = 0
  for (let t = 0; t <= end; t += METER_FRAME_MS) {
    while (span < spans.length - 1 && t >= spans[span]!.to) span += 1
    const current = spans[span]
    const inside = current !== undefined && t >= current.from && t < current.to
    const target = [0, 0, 0, 0, 0]
    if (inside) {
      // A syllable: an optional hiss, then the vowel's rise and fall, then a short closure before the next.
      const u = (t - current.from) / (current.to - current.from)
      const hissing = current.part.hiss && u < HISS_SHARE
      const shape = hissing ? HISS : VOWEL
      const start = current.part.hiss ? HISS_SHARE : 0
      const vowel = Math.min(1, Math.max(0, (u - start) / (1 - CLOSURE_SHARE - start)))
      const envelope = hissing ? 0.7 : Math.sin(Math.PI * vowel)
      for (let i = 0; i < 5; i++) target[i] = Math.min(1, loudness * current.part.stress * envelope * shape[i]! * current.tilt[i]!)
      lastVoicedMs = t
    }
    const isVoice = t - lastVoicedMs <= HANGOVER_MS
    gate += ((isVoice ? 1 : 0) - gate) * (1 - Math.exp(-METER_FRAME_MS / (isVoice ? GATE_ATTACK_MS : GATE_RELEASE_MS)))
    for (let i = 0; i < 5; i++) {
      const tc = target[i]! > value[i]! ? ATTACK_MS : RELEASE_MS
      value[i] = value[i]! + (target[i]! - value[i]!) * (1 - Math.exp(-METER_FRAME_MS / tc))
      if (value[i]! < 0.001) value[i] = 0
    }
    const bands = value.map((v) => round(v * gate))
    frames.push({ bands, level: round(Math.max(...value) * 0.92), isVoice })
  }
  return frames
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}
