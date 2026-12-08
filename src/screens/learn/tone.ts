// Tone practice: the recorder the speaking card needs, a development fake, and the pure scoring and
// wording of a result. The native recorder is Platform's TonePractice (docs/platform.md §10), adapted in
// src/platform/toneRecorder.ts and registered at startup by installToneRecorder.
//
// What the recogniser can honestly say (platform.md §10.3): it almost never calls a right tone wrong, and it
// catches only a minority of wrong ones; on real conversation only about 7 % of right attempts are strong matches
// (round 4 review). So words are kept for strong evidence: every tone a strong match (`SURE_MATCH`), or a tone
// clearly different. Anything weaker says nothing in words: the card draws the owner's pitch over each syllable's
// target and the owner grades from the picture. An unclear syllable is never shown or graded as a mistake.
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

/** The recogniser's own call on one syllable, when it gives one (the native recorder does). */
export type ToneVerdict = 'match' | 'mismatch' | 'unclear' | 'silent'

export interface SyllableResult {
  /** The tone the owner produced; `null` when nothing usable was heard for this syllable. */
  readonly detected: Tone | null
  /** The owner's pitch over the syllable, for drawing; empty when nothing was heard. */
  readonly contour: Contour
  /** 0–1: how sure the recogniser is. */
  readonly confidence: number
  /** `unclear` / `silent`: heard too weakly to judge; neither right nor wrong. Absent: judged from `detected`. */
  readonly verdict?: ToneVerdict
}

export interface AttemptResult {
  readonly syllables: readonly SyllableResult[]
  /** 0–1 overall tone score from the recogniser (tone shape only). */
  readonly score: number
  /** Far more or fewer syllables than the phrase: no syllable could be judged. */
  readonly countMismatch?: boolean
  /** No speech at all. Absent: nothing detected on any syllable. */
  readonly nothingHeard?: boolean
}

export interface RecordingAttempt {
  /** Stops recording and resolves with the analysis. Rejects if recording failed. */
  finish(): Promise<AttemptResult>
  /** Stops and discards (the card left the screen). */
  cancel(): void
  /** Resolves true once live listening was paused to lend this attempt the microphone (false: nothing was paused). */
  readonly livePaused?: Promise<boolean>
}

export interface ToneRecorder {
  readonly kind: 'native' | 'fake'
  /**
   * Starts recording the owner saying `expected`. `onTrace` receives each syllable's pitch as it is
   * heard, so the card can draw the owner's line over the target while they speak.
   */
  recordAttempt(expected: readonly ExpectedSyllable[], onTrace?: (trace: SyllableTrace) => void): RecordingAttempt
  /**
   * The current attempt stopped recording by itself (the owner finished and fell silent, or said nothing). The card
   * then calls `finish()` as if stop had been tapped. Returns unsubscribe.
   */
  onAutoStop?(listener: () => void): () => void
}

let registered: ToneRecorder | undefined

/** Startup code registers the native recorder here once it exists. */
export function setToneRecorder(recorder: ToneRecorder | undefined): void {
  registered = recorder
}

declare const __DEV__: boolean | undefined
const isDev = (): boolean => typeof __DEV__ !== 'undefined' && __DEV__ === true

let fake: ToneRecorder | undefined

/** The development fake, one per app: fixtures use it even when the native recorder is registered (no microphone). */
export function fakeToneRecorder(): ToneRecorder {
  fake ??= createFakeToneRecorder()
  return fake
}

/** The recorder a speaking card uses, or `null`: then the card is listen-and-self-grade. */
export function getToneRecorder(dev: boolean = isDev()): ToneRecorder | null {
  if (registered !== undefined) return registered
  if (!dev) return null
  return fakeToneRecorder()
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

/** What the card says about one syllable: it sounded right, it was clearly a different tone, or Ting could not tell. */
export type SyllableCall = 'right' | 'different' | 'unclear'

export interface ToneFeedback {
  readonly calls: readonly SyllableCall[]
  /** Every syllable sounded right on strong evidence (`SURE_MATCH`): Good can be given without the owner. */
  readonly sure: boolean
  /** Per syllable: it sounded right (`calls[i] === 'right'`). */
  readonly matched: readonly boolean[]
  /** Tones that sounded right on strong evidence (`SURE_MATCH`). */
  readonly right: number
  /**
   * Tones the recogniser matched on weak evidence: called unclear (no words; the drawn pitch over the target shows them),
   * never right; counted with the right ones only for Hard against Again when another tone was clearly different.
   */
  readonly weak: number
  readonly different: number
  /** Tones Ting could not tell, weak matches included. */
  readonly unclear: number
  readonly total: number
  /**
   * The one line under the reply, on strong evidence only: every tone sounded right, or the one tone to fix. Empty when
   * the evidence is weak (a weak match or an unclear syllable and nothing clearly different): no verdict in words.
   */
  readonly line: string
  /** Every syllable sounded right. */
  readonly allMatched: boolean
  readonly nothingHeard: boolean
  readonly countMismatch: boolean
}

const SHAPE_WORDS: Readonly<Record<Tone, string>> = {
  1: 'stays high and level',
  2: 'rises',
  3: 'dips, then rises',
  4: 'falls',
  5: 'is short and light',
}

/**
 * The least confidence (the recogniser's reliability × the expected tone's probability) at which a match counts as
 * strong evidence. The recogniser says "match" from a probability of 0.10, leaning towards the learner; that is
 * right for the words on the card ("sounded right") but too weak to grade Good. Chosen on the tone probe's own
 * runs (`tools/tone-probe/.build/tone-probe batch`, the core's verdict rule replayed with a syllable asked as each
 * other tone, docs/DESIGN-SYSTEM.md 14.5): on the synthetic set an attempt with one wrong tone was graded Good 68.1 %
 * of the time with every match accepted, 4.3 % at 0.3; right attempts stay Good automatically 76.2 % of the time
 * (98.3 % before), and the rest go to the owner's own grade.
 */
export const SURE_MATCH = 0.3

function matches(expected: Tone, detected: Tone | null): boolean {
  if (detected === null) return false
  return expected === 5 ? true : detected === expected
}

function callOf(expected: ExpectedSyllable, heard: SyllableResult | undefined, countMismatch: boolean): SyllableCall {
  if (heard === undefined || countMismatch) return 'unclear'
  if (heard.verdict !== undefined) return heard.verdict === 'match' ? 'right' : heard.verdict === 'mismatch' ? 'different' : 'unclear'
  if (heard.detected === null) return 'unclear'
  return matches(expected.tone, heard.detected) ? 'right' : 'different'
}

/** "3 of 4 tones sounded right, 1 unclear. 你 dips, then rises." */
export function toneFeedback(expected: readonly ExpectedSyllable[], result: AttemptResult): ToneFeedback {
  const countMismatch = result.countMismatch === true
  const heard = expected.map((s, i) => callOf(s, result.syllables[i], countMismatch))
  // A match on weak evidence is not "sounded right": Ting could not tell (round 3).
  const weakAt = heard.map((call, i) => call === 'right' && (result.syllables[i]?.confidence ?? 0) < SURE_MATCH)
  const calls = heard.map((call, i): SyllableCall => (weakAt[i] ? 'unclear' : call))
  const weak = weakAt.filter(Boolean).length
  const count = (call: SyllableCall) => calls.filter((c) => c === call).length
  const right = count('right')
  const different = count('different')
  const unclear = count('unclear')
  const total = expected.length
  const nothingHeard = result.nothingHeard ?? result.syllables.every((s) => s.detected === null && s.verdict === undefined)
  const allMatched = total > 0 && right === total
  const sure = allMatched
  const base = { calls, sure, matched: calls.map((c) => c === 'right'), right, weak, different, unclear, total, nothingHeard, countMismatch, allMatched }
  const miss = calls.indexOf('different')
  const fix = miss < 0 ? '' : `${expected[miss]!.text} ${SHAPE_WORDS[expected[miss]!.tone]}.`
  let line: string
  if (nothingHeard) line = 'Nothing heard. Hold the phone closer and try again.'
  else if (countMismatch) line = total === 1 ? `Say ${expected[0]!.text} once.` : `Say all ${total} syllables once.`
  // Weak evidence and nothing clearly different: the drawn pitches say it, not a sentence.
  else if (different === 0 && !allMatched) line = ''
  else if (total === 1) line = right === 1 ? 'That tone sounded right.' : fix
  // A tone to fix beside syllables it could not tell: only the fix, never a count that reads the rest as wrong.
  else if (unclear > 0) line = fix
  else line = `${right} of ${total} tones sounded right.${fix === '' ? '' : ` ${fix}`}`
  return { ...base, line }
}

/**
 * The grade a speaking attempt records with the scheduler, or `null` when the owner grades it. A tone clearly
 * different is strong evidence (the recogniser says so only when sure): at least half the judged tones right is Hard,
 * less is Again. Every tone a strong match (`sure`) is Good. Anything weaker (a match on weak evidence, an unclear
 * syllable, the wrong number of syllables, nothing heard, a recording that failed) is the owner's grade, as on a card
 * without a recorder. Easy is never given automatically.
 */
export function gradeFromFeedback(feedback: ToneFeedback): 1 | 2 | 3 | null {
  const judged = feedback.right + feedback.weak + feedback.different
  if (feedback.different > 0) return (feedback.right + feedback.weak) / judged >= 0.5 ? 2 : 1
  return feedback.sure ? 3 : null
}

/** A recording that never gave a result (refused, failed, interrupted): every syllable unclear, nothing judged. */
export function failedAttempt(expected: readonly ExpectedSyllable[]): AttemptResult {
  return { syllables: expected.map(() => ({ detected: null, contour: [], confidence: 0, verdict: 'unclear' })), score: 0, countMismatch: false, nothingHeard: false }
}

/** The line for a recording that failed: why, and how to fix it when the owner can. */
export function failureLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/microphone access is off/i.test(message)) return 'Microphone access is off. Turn it on in Settings.'
  // The bar's primary is Try again: the line says only what happened.
  return 'Recording stopped.'
}

export interface AttemptOutcome {
  readonly result: AttemptResult
  /** The recording failed (refused, interrupted): why, in place of the summary line. */
  readonly failure?: string
}

/**
 * One attempt from start to result. It ends when the owner taps stop, or when the recorder stops by itself (silence,
 * no speech, a refused start, a failure or an interruption: the native recorder sends a stop for each), and reports
 * exactly once; a failure reports as an unclear result with the reason. `cancel` (the card left) reports nothing.
 */
export function runAttempt(
  recorder: ToneRecorder,
  expected: readonly ExpectedSyllable[],
  onTrace: ((trace: SyllableTrace) => void) | undefined,
  onDone: (outcome: AttemptOutcome) => void,
): { stop(): void; cancel(): void; readonly livePaused: Promise<boolean> } {
  let done = false
  const attempt = recorder.recordAttempt(expected, onTrace)
  let unsubscribe: (() => void) | undefined
  const stop = () => {
    if (done) return
    done = true
    unsubscribe?.()
    attempt.finish().then(
      (result) => onDone({ result }),
      (error: unknown) => onDone({ result: failedAttempt(expected), failure: failureLine(error) }),
    )
  }
  unsubscribe = recorder.onAutoStop?.(stop)
  return {
    livePaused: attempt.livePaused ?? Promise.resolve(false),
    stop,
    cancel() {
      if (done) return
      done = true
      unsubscribe?.()
      attempt.cancel()
    },
  }
}

/** Fixed results for the development fixtures (learn-07 and its unclear and count states). */
export function fixtureAttempt(expected: readonly ExpectedSyllable[], kind: 'unclear' | 'count' | 'weak'): AttemptResult {
  // `weak`: every tone matched on weak evidence (the common case on real speech), each pitch near its target but not on it.
  if (kind === 'weak') {
    const syllables = expected.map((s, i): SyllableResult => {
      const shape = toneContour(s.tone === 5 ? 1 : s.tone).map((y, k) => (s.tone === 5 ? 0.45 : Math.max(0, Math.min(1, y * 0.8 + 0.1 + (k % 2 === 0 ? 0.04 : -0.03) * (i % 2 === 0 ? 1 : -1)))))
      return { detected: s.tone, contour: s.tone === 5 ? shape.slice(0, 3) : shape, confidence: 0.12, verdict: 'match' }
    })
    return { syllables, score: 0.4, countMismatch: false, nothingHeard: false }
  }
  // The last full tone is one Ting could not tell, the first other full tone is clearly different, the rest sounded right.
  const full = expected.flatMap((s, i) => (s.tone === 5 ? [] : [i]))
  const unclearAt = full[full.length - 1]
  const differentAt = full.length > 1 ? full[0] : undefined
  const syllables = expected.map((s, i): SyllableResult => {
    const shape = toneContour(s.tone === 5 ? 1 : s.tone).map((y) => (s.tone === 5 ? 0.45 : y))
    if (kind === 'count') return { detected: null, contour: shape.slice(0, 4), confidence: 0.2, verdict: 'unclear' }
    const role = i === unclearAt ? 'unclear' : i === differentAt ? 'different' : 'right'
    if (role === 'unclear') return { detected: null, contour: shape.map((y) => Math.min(1, y * 0.6 + 0.25)), confidence: 0.3, verdict: 'unclear' }
    if (role === 'different' && s.tone !== 5) {
      const heard = CONFUSED[s.tone]
      return { detected: heard, contour: toneContour(heard), confidence: 0.8, verdict: 'mismatch' }
    }
    return { detected: s.tone, contour: s.tone === 5 ? shape.slice(0, 3) : shape, confidence: 0.85, verdict: 'match' }
  })
  return { syllables, score: 0.5, countMismatch: kind === 'count', nothingHeard: false }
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

/** The fake stops by itself this long after its last syllable, as the native recorder does after trailing silence. */
const FAKE_TRAILING_SILENCE_MS = 650

export function createFakeToneRecorder(): ToneRecorder {
  const attempts = new Map<string, number>()
  const stopListeners = new Set<() => void>()
  return {
    kind: 'fake',
    onAutoStop(listener) {
      stopListeners.add(listener)
      return () => {
        stopListeners.delete(listener)
      }
    },
    recordAttempt(expected, onTrace) {
      const key = expected.map((s) => s.text).join('')
      const n = attempts.get(key) ?? 0
      attempts.set(key, n + 1)
      const result = fakeAttempt(expected, n)
      const timers: ReturnType<typeof setTimeout>[] = []
      result.syllables.forEach((s, index) => {
        timers.push(setTimeout(() => onTrace?.({ index, contour: s.contour }), (index + 1) * MS_PER_SYLLABLE))
      })
      timers.push(
        setTimeout(() => {
          for (const listener of [...stopListeners]) listener()
        }, expected.length * MS_PER_SYLLABLE + FAKE_TRAILING_SILENCE_MS),
      )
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
