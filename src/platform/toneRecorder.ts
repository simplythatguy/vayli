// The speaking card's `ToneRecorder` (src/screens/learn/tone.ts) on the native TonePractice
// (Modules/Platform): records the owner's attempt, sends each syllable's pitch while they speak, and
// returns one result per syllable. It judges tone shape only, never full pronunciation
// (docs/platform.md, "Tone practice").
//
// The microphone belongs to live listening while it runs. An attempt asks `pauseLive` first (the app
// pauses listening and gets a function that resumes it), then resumes it when the attempt ends.

import { TonePractice, type ToneAttempt, type ToneStopReason, type ToneVerdict } from 'app-platform'
import type { AttemptResult, ExpectedSyllable, RecordingAttempt, SyllableResult, SyllableTrace, Tone, ToneRecorder } from '../screens/learn/tone'

export type NativeTonePractice = Pick<TonePractice, 'start' | 'finish' | 'cancel' | 'addOnTraceListener' | 'addOnStopListener'>

/** A syllable's result with what the card does not need yet but should use (see docs/platform.md). */
export interface PlatformSyllableResult extends SyllableResult {
  readonly expected: Tone
  /** `unclear`: heard, but too weak to judge; the card should not count it as wrong. */
  readonly verdict: ToneVerdict
  /** The classifier's most likely tone whatever the verdict, for diagnostics. */
  readonly best: Tone | null
}

export interface PlatformAttemptResult extends AttemptResult {
  readonly syllables: readonly PlatformSyllableResult[]
  /** Far more or fewer syllables than the phrase: nothing was judged. */
  readonly countMismatch: boolean
  readonly nothingHeard: boolean
  /** Stop to result, measured natively. */
  readonly analysisMs: number
  readonly stopReason: ToneStopReason
}

export interface PlatformRecordingAttempt extends RecordingAttempt {
  finish(): Promise<PlatformAttemptResult>
}

export interface PlatformToneRecorder extends ToneRecorder {
  recordAttempt(expected: readonly ExpectedSyllable[], onTrace?: (trace: SyllableTrace) => void): PlatformRecordingAttempt
  /**
   * The current attempt stopped recording by itself (trailing silence, no speech, length limit), or could not record
   * (a refused start, a failure, an interruption: `finish()` then rejects with why). The card should then call
   * `finish()` as if the owner had tapped stop. Returns unsubscribe.
   */
  onAutoStop(listener: (reason: ToneStopReason) => void): () => void
}

export interface PlatformToneRecorderOptions {
  /** Defaults to a new native TonePractice. */
  readonly native?: NativeTonePractice
  /**
   * Called before each attempt. When live listening holds the microphone, pause it and resolve with
   * a function that resumes it; otherwise resolve undefined. Without it, an attempt made while live
   * listening runs fails (the card shows its retry line).
   */
  readonly pauseLive?: () => Promise<(() => void) | undefined>
  /** Stop on trailing silence. Default true. */
  readonly autoStop?: boolean
  /** Testing input: a WAV fed in place of the microphone. */
  readonly sourceFile?: () => string | undefined
}

const TONES: readonly Tone[] = [1, 2, 3, 4, 5]
const asTone = (n: number): Tone | null => (TONES.includes(n as Tone) ? (n as Tone) : null)

export function toAttemptResult(raw: ToneAttempt): PlatformAttemptResult {
  return {
    syllables: raw.syllables.map((s) => ({
      expected: asTone(s.expected) ?? 5,
      verdict: s.verdict,
      best: asTone(s.best),
      // The card's decision: the expected tone on a match, the tone heard on a mismatch, nothing otherwise.
      detected: s.verdict === 'match' || s.verdict === 'mismatch' ? asTone(s.detected) : null,
      contour: s.contour,
      confidence: s.confidence,
    })),
    score: raw.score,
    countMismatch: raw.countMismatch,
    nothingHeard: raw.nothingHeard,
    analysisMs: raw.analysisMs,
    stopReason: raw.stopReason,
  }
}

export function createPlatformToneRecorder(options: PlatformToneRecorderOptions = {}): PlatformToneRecorder {
  const native = options.native ?? new TonePractice()
  const stopListeners = new Set<(reason: ToneStopReason) => void>()
  let current: { onTrace?: (trace: SyllableTrace) => void } | undefined

  native.addOnTraceListener((trace) => current?.onTrace?.({ index: trace.index, contour: trace.contour }))
  native.addOnStopListener((reason) => {
    if (current === undefined) return
    for (const listener of [...stopListeners]) listener(reason)
  })

  return {
    kind: 'native',
    onAutoStop(listener) {
      stopListeners.add(listener)
      return () => stopListeners.delete(listener)
    },
    recordAttempt(expected, onTrace) {
      const attempt = { onTrace }
      current = attempt
      let resume: (() => void) | undefined
      let ended = false
      let lent: (paused: boolean) => void = () => {}
      const livePaused = new Promise<boolean>((resolve) => {
        lent = resolve
      })
      const end = () => {
        if (ended) return
        ended = true
        if (current === attempt) current = undefined
        resume?.()
        resume = undefined
      }
      const started = (async () => {
        const resumeLive = (await options.pauseLive?.()) ?? undefined
        lent(resumeLive !== undefined && !ended)
        if (ended) {
          resumeLive?.()
          throw new Error('Cancelled')
        }
        resume = resumeLive
        await native.start(
          expected.map((s) => s.tone),
          { autoStop: options.autoStop ?? true, sourceFile: options.sourceFile?.() },
        )
      })()
      // A refused start reaches the card at once, as a stop (its finish() rejects with why); the microphone hold goes
      // back now, not when the card asks. Never an unhandled rejection.
      started.catch(() => {
        lent(false)
        if (ended) return
        end()
        for (const listener of [...stopListeners]) listener('finish')
      })
      return {
        livePaused,
        async finish() {
          try {
            await started
            return toAttemptResult(await native.finish())
          } finally {
            end()
          }
        },
        cancel() {
          if (ended) return
          started.then(
            () => native.cancel(),
            () => {},
          )
          end()
        },
      }
    },
  }
}
