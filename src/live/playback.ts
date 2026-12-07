// Reference playback policy for one translation stream: an adaptive jitter buffer.
// The native engines implement the same rules (ios/Core/JitterBuffer.swift, JitterBuffer.kt);
// tools/live-probe/replay-policy.ts replays recorded Gemini timelines through it.
//
// Measured stream shape (tools/live-probe): each session sends 250 ms chunks paced in real time,
// silence included, with arrival jitter of tens of ms and occasional longer stalls.
//
// Rules, per received chunk:
// - Queue empty and the chunk is speech: wait `cushionMs` before playing it. If the chunk before
//   it was speech too, that is an underrun (an audible hole mid-utterance): grow the cushion.
// - Speech keeps arriving on time: shrink the cushion slowly back toward the minimum.
// - A silent chunk while more than cushion + 100 ms is queued is dropped: it only shortens a
//   pause, so a backlog drains without losing words.
// - A backlog beyond the cushion is played faster, up to 1.25× (pitch kept), never slower.

export type JitterSettings = { startMs: number; minMs: number; maxMs: number; growMs: number; shrinkMs: number; shrinkAfter: number }

/**
 * Chosen with tools/live-probe/replay-policy.ts over 18.6 min of recorded Gemini audio: 400 ms
 * is the smallest cushion with no jitter holes; growing above it added lag without removing
 * holes on that link, so growth is off (see docs/live-engine.md).
 */
export const DEFAULT_JITTER: JitterSettings = { startMs: 400, minMs: 400, maxMs: 400, growMs: 0, shrinkMs: 0, shrinkAfter: Infinity }

/** The adaptive variant the tests exercise: grows on jitter holes, shrinks when steady. */
export const ADAPTIVE_JITTER: JitterSettings = { startMs: 120, minMs: 100, maxMs: 400, growMs: 80, shrinkMs: 10, shrinkAfter: 32 }

export const fixedJitter = (cushionMs: number): JitterSettings => ({
  startMs: cushionMs, minMs: cushionMs, maxMs: cushionMs, growMs: 0, shrinkMs: 0, shrinkAfter: Infinity,
})

export type JitterState = { cushionMs: number; steadyChunks: number; lastVoiced: boolean }

export type PlaybackDecision =
  | { action: 'drop' }
  | { action: 'play'; leadingMs: number; rate: number; underrun: boolean }

export function initialJitterState(settings: JitterSettings): JitterState {
  return { cushionMs: settings.startMs, steadyChunks: 0, lastVoiced: false }
}

export const DROP_MARGIN_MS = 100
/** Silence (queue empty) longer than this before speech starts a new turn. */
export const TURN_GAP_MS = 2000
/** Holes shorter than this are transport jitter; longer ones are the model pausing. */
export const JITTER_GAP_MS = 400
export const STRETCH_START_MS = 600
export const STRETCH_FULL_MS = 1500
export const MAX_STRETCH = 1.25

/** Playback rate for `excessMs` queued beyond the cushion, in 0.05 steps. */
export function stretchRate(excessMs: number): number {
  if (excessMs <= STRETCH_START_MS) return 1
  if (excessMs >= STRETCH_FULL_MS) return MAX_STRETCH
  const rate = 1 + ((excessMs - STRETCH_START_MS) / (STRETCH_FULL_MS - STRETCH_START_MS)) * (MAX_STRETCH - 1)
  return Math.round(rate * 20) / 20
}

/** Decides one chunk and updates `state` in place. `backlogMs` is audio queued ahead of it. */
export function decideChunk(
  state: JitterState, settings: JitterSettings, backlogMs: number, isVoiced: boolean, silenceMs = 0,
): PlaybackDecision {
  const dry = backlogMs <= 0
  // After a long silence the stream starts a new turn; the hole before it is not an underrun.
  if (silenceMs >= TURN_GAP_MS) state.lastVoiced = false
  if (!isVoiced && backlogMs > state.cushionMs + DROP_MARGIN_MS) {
    state.lastVoiced = false
    return { action: 'drop' }
  }
  const underrun = dry && isVoiced && state.lastVoiced
  if (underrun && silenceMs < JITTER_GAP_MS) {
    // A short hole is transport jitter, which a deeper cushion absorbs. A long one is the
    // interpreter pausing for more source words; growing the cushion would only add lag.
    state.cushionMs = Math.min(settings.maxMs, state.cushionMs + settings.growMs)
    state.steadyChunks = 0
  } else if (isVoiced && !dry) {
    state.steadyChunks += 1
    if (state.steadyChunks >= settings.shrinkAfter) {
      state.cushionMs = Math.max(settings.minMs, state.cushionMs - settings.shrinkMs)
      state.steadyChunks = 0
    }
  }
  const leadingMs = dry && isVoiced ? state.cushionMs : 0
  state.lastVoiced = isVoiced
  return { action: 'play', leadingMs, rate: stretchRate(Math.max(0, backlogMs - state.cushionMs)), underrun }
}
