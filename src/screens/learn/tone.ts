// Tone practice: the recorder the speaking card needs, a development fake, and the pure scoring and
// wording of a result. The native recorder does not exist yet; docs/screens-learn.md, "What the native
// tone recorder must provide", is its contract.
//
// Which recorder a card gets (`getToneRecorder`):
// - the native one, once startup code registers it with `setToneRecorder`;
// - otherwise, in development builds only, `createFakeToneRecorder()`, so the card can be built and
//   screenshotted;
// - otherwise none, and the speaking card falls back to listen-and-self-grade. A release build never
//   shows a made-up tone result.

/** 1–4 the four tones, 5 neutral. */
export type Tone = 1 | 2 | 3 | 4 | 5

export interface ExpectedSyllable {
  /** The Chinese character. */
  readonly text: string
  /** Pinyin with its tone mark, for the recogniser's alignment ("nǐ"). */
  readonly pinyin: string
  /** Spoken tone in this sentence (after tone changes). */
  readonly tone: Tone
}

/** Pitch heights from the start to the end of one syllable, 0 = the owner's lowest, 1 = highest. */
export type Contour = readonly number[]

export interface SyllableTrace {
  readonly index: number
  readonly contour: Contour
}

export interface SyllableResult {
  /** The tone the owner produced; `null` when nothing usable was heard for this syllable. */
  readonly detected: Tone | null
  /** The owner's pitch over the syllable, for drawing; empty when nothing was heard. */
  readonly contour: Contour
  /** 0–1: how sure the recogniser is. */
  readonly confidence: number
}

export interface AttemptResult {
  readonly syllables: readonly SyllableResult[]
  /** 0–1 overall pronunciation score from the recogniser. */
  readonly score: number
}

export interface RecordingAttempt {
  /** Stops recording and resolves with the analysis. Rejects if recording failed. */
  finish(): Promise<AttemptResult>
  /** Stops and discards (the card left the screen). */
  cancel(): void
}

export interface ToneRecorder {
  readonly kind: 'native' | 'fake'
  /**
   * Starts recording the owner saying `expected`. `onTrace` receives each syllable's pitch as it is
   * heard, so the card can draw the owner's line over the target while they speak.
   */
  recordAttempt(expected: readonly ExpectedSyllable[], onTrace?: (trace: SyllableTrace) => void): RecordingAttempt
}

let registered: ToneRecorder | undefined

/** Startup code registers the native recorder here once it exists. */
export function setToneRecorder(recorder: ToneRecorder | undefined): void {
  registered = recorder
}

declare const __DEV__: boolean | undefined
const isDev = (): boolean => typeof __DEV__ !== 'undefined' && __DEV__ === true

let fake: ToneRecorder | undefined

/** The recorder a speaking card uses, or `null`: then the card is listen-and-self-grade. */
export function getToneRecorder(dev: boolean = isDev()): ToneRecorder | null {
  if (registered !== undefined) return registered
  if (!dev) return null
  fake ??= createFakeToneRecorder()
  return fake
}

// ---------------------------------------------------------------------------------------------
// Tone shapes. The same strokes the transcript's pitch lines draw (src/ui/transcript/layout.ts),
// as points in a unit box (x right, y down, 0 = top), so a contour and a target line up.

export const TONE_SHAPES: Readonly<Record<1 | 2 | 3 | 4, readonly (readonly [number, number])[]>> = {
  1: [[0, 0], [1, 0]],
  2: [[0, 1], [1, 0]],
  3: [[0, 0.4], [0.5, 1], [1, 0]],
  4: [[0, 0], [1, 1]],
}

/** A tone's shape as pitch heights (1 = top) sampled at `n` points, the same form a recording gives. */
export function toneContour(tone: Tone, n = 8): number[] {
  if (tone === 5) return []
  const path = TONE_SHAPES[tone]
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : i / (n - 1)
    let k = 0
    while (k < path.length - 2 && x > path[k + 1]![0]) k++
    const [x0, y0] = path[k]!
    const [x1, y1] = path[k + 1]!
    const t = x1 === x0 ? 0 : (x - x0) / (x1 - x0)
    out.push(1 - (y0 + (y1 - y0) * t))
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Scoring and wording (pure).

export interface ToneFeedback {
  /** Per syllable: did the owner's tone match the target. Neutral targets match a neutral or any short tone. */
  readonly matched: readonly boolean[]
  readonly matchedCount: number
  readonly total: number
  /** The one line under the reply: known information first, new last. */
  readonly line: string
  readonly allMatched: boolean
  readonly nothingHeard: boolean
}

const SHAPE_WORDS: Readonly<Record<Tone, string>> = {
  1: 'stays high and level',
  2: 'rises',
  3: 'dips, then rises',
  4: 'falls',
  5: 'is short and light',
}

function matches(expected: Tone, detected: Tone | null): boolean {
  if (detected === null) return false
  return expected === 5 ? true : detected === expected
}

/** "3 of 4 tones. 你 dips, then rises." */
export function toneFeedback(expected: readonly ExpectedSyllable[], result: AttemptResult): ToneFeedback {
  const matched = expected.map((s, i) => matches(s.tone, result.syllables[i]?.detected ?? null))
  const matchedCount = matched.filter(Boolean).length
  const total = expected.length
  const nothingHeard = result.syllables.every((s) => s.detected === null)
  if (nothingHeard) {
    return { matched, matchedCount: 0, total, line: 'Nothing heard. Hold the phone closer and try again.', allMatched: false, nothingHeard }
  }
  const head = `${matchedCount} of ${total} tones.`
  const miss = matched.indexOf(false)
  if (miss === -1) return { matched, matchedCount, total, line: head, allMatched: true, nothingHeard }
  const syllable = expected[miss]!
  const heard = result.syllables[miss]?.detected ?? null
  const tail = heard === null ? `Ting didn't hear ${syllable.text}.` : `${syllable.text} ${SHAPE_WORDS[syllable.tone]}.`
  return { matched, matchedCount, total, line: `${head} ${tail}`, allMatched: false, nothingHeard }
}

/**
 * The grade a speaking attempt records with the scheduler: every tone right is Good, at least half
 * is Hard, less is Again. Easy is never given automatically; the owner can self-grade when there is
 * no recorder.
 */
export function gradeFromFeedback(feedback: ToneFeedback): 1 | 2 | 3 {
  if (feedback.allMatched) return 3
  if (feedback.total > 0 && feedback.matchedCount / feedback.total >= 0.5) return 2
  return 1
}

// ---------------------------------------------------------------------------------------------
// Development fake. Plausible, not random noise: it gets most tones right, mixes up the pairs learners
// mix up (2 with 3, 1 with 4), draws a wobbly line of the tone it "heard", and streams the syllables
// over the time they would take to say. Deterministic for the same sentence and attempt number, so
// screenshots are stable.

const MS_PER_SYLLABLE = 320
const CONFUSED: Readonly<Record<Tone, Tone>> = { 1: 4, 2: 3, 3: 2, 4: 1, 5: 5 }

function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

export function fakeAttempt(expected: readonly ExpectedSyllable[], attempt: number): AttemptResult {
  const random = seeded(hash(expected.map((s) => s.text).join('')) + attempt * 7919)
  // On a first try, about one syllable in four is off; later tries get better.
  const missRate = attempt === 0 ? 0.28 : 0.12
  const syllables = expected.map((s): SyllableResult => {
    const off = s.tone !== 5 && random() < missRate
    const detected: Tone = off ? CONFUSED[s.tone] : s.tone
    const contour = toneContour(detected === 5 ? 1 : detected).map((y) =>
      Math.min(1, Math.max(0, (detected === 5 ? 0.45 : y) + (random() - 0.5) * 0.12)),
    )
    return { detected, contour: detected === 5 ? contour.slice(0, 3) : contour, confidence: 0.6 + random() * 0.35 }
  })
  const right = syllables.filter((r, i) => matches(expected[i]!.tone, r.detected)).length
  return { syllables, score: expected.length === 0 ? 0 : right / expected.length }
}

export function createFakeToneRecorder(): ToneRecorder {
  const attempts = new Map<string, number>()
  return {
    kind: 'fake',
    recordAttempt(expected, onTrace) {
      const key = expected.map((s) => s.text).join('')
      const n = attempts.get(key) ?? 0
      attempts.set(key, n + 1)
      const result = fakeAttempt(expected, n)
      const timers: ReturnType<typeof setTimeout>[] = []
      result.syllables.forEach((s, index) => {
        timers.push(setTimeout(() => onTrace?.({ index, contour: s.contour }), (index + 1) * MS_PER_SYLLABLE))
      })
      const clear = () => {
        for (const t of timers) clearTimeout(t)
      }
      return {
        finish: () => {
          clear()
          return Promise.resolve(result)
        },
        cancel: clear,
      }
    },
  }
}
