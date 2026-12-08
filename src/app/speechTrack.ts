// How long an utterance has been spoken, from the engine's voice activity (calm transcript 11.11, "Held only while
// short in speech"). The engine opens an utterance at a voice onset and closes it after 600 ms without voice
// (`VoiceActivity.hangoverFrames`); its transcript events carry the onset (`speechStartMs`) but not the end. The meter
// feed reports voice presence about 30 times a second with a 250 ms hangover (`MeterEvent.isVoice`); an engine without
// a meter reports the detector itself on its level events (600 ms hangover). Both are on the engine's monotonic clock,
// the same clock as `speechStartMs`.

/** Silence that ends an utterance in the engine (`VoiceActivity.hangoverFrames`, 60 frames of 10 ms). */
export const UTTERANCE_END_SILENCE_MS = 600

/** How far a voice onset seen on the meter may sit from an utterance's `speechStartMs` (detection, chunking, pacing). */
const ONSET_BEFORE_MS = 150
const ONSET_AFTER_MS = 400

/** Stretches kept (a minute or more of conversation). */
const KEPT = 96

interface Stretch {
  /** First reading with voice. */
  readonly on: number
  /** Last voiced moment: the first reading without voice, less the hangover. Undefined while voice continues. */
  end: number | undefined
  /** The phone's own voice gated the microphone during it: its end is not known. */
  gated: boolean
}

/** What is known of an utterance's speech at a moment. */
export interface SpeechSoFar {
  /** Its voice is heard now (within the reading's hangover). */
  readonly ongoing: boolean
  /** From its onset to its last voiced moment, or to now while it goes on. */
  readonly spokenMs: number
  /**
   * The phone's own voice gated the microphone while it was still being said: `spokenMs` is how long it had gone on by
   * then, and how long it went on after is not known.
   */
  readonly cut: boolean
}

export class SpeechTrack {
  private readonly stretches: Stretch[] = []
  private voice = false

  /**
   * One reading: voice present or not at `atMs`, with the source's hangover (how long after the last voiced moment the
   * reading still says voice). `gated`: the microphone is muted for the phone's own voice, so nothing is known.
   */
  note(voice: boolean, atMs: number, hangoverMs: number, gated = false): void {
    const open = this.stretches[this.stretches.length - 1]
    if (gated) {
      if (open !== undefined && open.end === undefined) {
        open.gated = true
        open.end = atMs
      }
      this.voice = false
      return
    }
    if (voice === this.voice) return
    this.voice = voice
    if (voice) {
      this.stretches.push({ on: atMs, end: undefined, gated: false })
      if (this.stretches.length > KEPT) this.stretches.shift()
    } else if (open !== undefined && open.end === undefined) {
      open.end = Math.max(open.on, atMs - hangoverMs)
    }
  }

  /**
   * The speech of the utterance whose voice began at `startMs`, as known at `atMs`: its stretches joined while the
   * silence between them is shorter than the engine's utterance end. Undefined when the track has no onset for it (no
   * meter readings, or the phone's voice gated the microphone before it began): nothing is known. `cut` when the phone's
   * voice gated it part-way.
   */
  of(startMs: number, atMs: number): SpeechSoFar | undefined {
    const first = this.stretches.findIndex((s) => s.on >= startMs - ONSET_BEFORE_MS && s.on <= startMs + ONSET_AFTER_MS)
    if (first < 0) return undefined
    let last = this.stretches[first]!
    for (let i = first + 1; i < this.stretches.length; i++) {
      const next = this.stretches[i]!
      if (last.end === undefined || next.on > atMs || next.on - last.end >= UTTERANCE_END_SILENCE_MS) break
      last = next
    }
    if (last.end === undefined) return { ongoing: true, spokenMs: Math.max(0, atMs - startMs), cut: false }
    return { ongoing: false, spokenMs: Math.max(0, last.end - startMs), cut: last.gated }
  }

  /**
   * Whether someone spoke again soon after the utterance that began at `startMs` ended: a new utterance's voice began
   * within `withinMs` of its end, by `atMs` (S4 on the voice clock: the holder went on). The engine needs 600 ms of
   * silence to start a new utterance, so the new voice is never the same utterance going on.
   */
  resumedAfter(startMs: number, atMs: number, withinMs: number): boolean {
    const speech = this.of(startMs, atMs)
    if (speech === undefined || speech.ongoing || speech.cut) return false
    const end = startMs + speech.spokenMs
    return this.stretches.some((s) => s.on - end >= UTTERANCE_END_SILENCE_MS && s.on - end <= withinMs && s.on <= atMs)
  }

  clear(): void {
    this.stretches.length = 0
    this.voice = false
  }
}
