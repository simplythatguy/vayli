// The engine's RotationRepeat (Modules/LiveInterpreter/ios/Core/RotationRepeat.swift), for the probe and the
// replay tool (repeat-replay.ts). A replacement output piece whose words or Han characters continue, or start, one
// contiguous run inside the tail of what the old connection said is only a possible repeat: it is held back with
// the audio that follows it until what follows shows which it is. It is dropped when the next piece continues the
// same run, or when the run reaches the end of what the old connection said (and the run is clearly long enough);
// it is delivered, in order, when the next piece diverges or nothing follows within `REPEAT_HOLD_MS`. The first
// piece that matches nothing ends the filter. Audio is cut only when it sits between two dropped pieces, or after
// a dropped piece that ends the old connection's words (less the last `VOICE_AHEAD_MS` of voice before the next
// piece, which may be the new words' voice running ahead of their text).

export const REPEAT_WINDOW_MS = 10_000
/** Output text arrives in batches about a second apart; the batch before the handle counts as said after it. */
export const REPEAT_BATCH_MS = 1000
export const MAX_TAIL_UNITS = 120
/** Longest a possible repeat waits for the next piece: output pieces come 1.0 s apart (p50), 1.33 s (p95) over 1,651 gaps in the probe runs. */
export const REPEAT_HOLD_MS = 1500
/** Voice of a piece can start before its text: by up to 830 ms in the probe runs (13 of 277 onsets). */
export const VOICE_AHEAD_MS = 850
const MIN_RUN_WORDS = 3
const MIN_RUN_HAN = 4

const HAN = /^[㐀-䶿一-鿿豈-﫿]$/

/** Lower-cased words of letters and digits, and single Han characters. */
export function repeatUnits(text: string): string[] {
  return text.toLowerCase().replace(/’/g, "'").match(/[㐀-䶿一-鿿豈-﫿]|[\p{L}\p{N}']+/gu) ?? []
}

function isClear(units: string[]): boolean {
  const han = units.filter((unit) => HAN.test(unit)).length
  return (units.length - han) / MIN_RUN_WORDS + han / MIN_RUN_HAN >= 1
}

export type ReplacementEvent = { kind: 'output'; text: string } | { kind: 'audio'; voicedMs: number } | { kind: 'other' }

type Held<T> = { event: ReplacementEvent; item: T }
/** A possible repeat: voice before its text (none once text came), the output piece, and the audio after it. */
type Piece<T> = { before: Held<T>[]; text: Held<T> | undefined; after: Held<T>[] }

const voicedMs = (held: Held<unknown>) => (held.event.kind === 'audio' ? held.event.voicedMs : 0)

export class RotationRepeat<T = unknown> {
  state: 'undecided' | 'repeating' | 'done' = 'undecided'
  readonly dropped: string[] = []
  droppedVoicedMs = 0
  private tail: string[] = []
  private runEnds: number[] = []
  private runUnits: string[] = []
  /** The current run's pieces, oldest first, not yet decided; the last may still wait for its text. */
  private pending: Piece<T>[] = []
  /** Audio after a piece dropped because the run reached the end of the old connection's words, until the next text. */
  private trailing: Held<T>[] | undefined
  private heldSince = Infinity
  private sawText = false

  constructor(readonly switchedAt: number, oldSaid: string[]) {
    for (const text of oldSaid) this.oldSaid(text)
  }

  /** More output from the old connection (it keeps talking while it drains). */
  oldSaid(text: string): void {
    this.tail.push(...repeatUnits(text))
    const excess = this.tail.length - MAX_TAIL_UNITS
    if (excess <= 0) return
    this.tail.splice(0, excess)
    this.runEnds = this.runEnds.map((end) => end - excess).filter((end) => end >= 0)
  }

  get holding(): boolean {
    return this.pending.length > 0 || this.trailing !== undefined
  }

  /** When the held items must be decided at the latest. */
  get deadline(): number {
    return this.holding ? this.heldSince + REPEAT_HOLD_MS : Infinity
  }

  /**
   * One event of the replacement: `receivedAt` when it arrived (for the window), `at` when the filter sees it (held-back
   * events are seen when the drain ends). Returns the items to deliver now, in order.
   */
  deliver(event: ReplacementEvent, item: T, receivedAt: number, at: number = receivedAt): T[] {
    const out = this.flush(at)
    if (this.state !== 'done' && receivedAt - this.switchedAt > REPEAT_WINDOW_MS) {
      out.push(...this.releaseAll())
      this.state = 'done'
    }
    if (this.state === 'done' || event.kind === 'other') return [...out, item]
    const held = { event, item }
    if (event.kind === 'audio') {
      if (this.trailing !== undefined) this.trailing.push(held)
      else if (this.pending.length > 0) this.addAudio(held)
      else if (!this.sawText && event.voicedMs > 0 && this.tail.length > 0) this.pending.push({ before: [held], text: undefined, after: [] })
      else return [...out, item]
      this.hold(at)
      return out
    }
    const units = repeatUnits(event.text)
    if (units.length === 0) {
      if (this.trailing !== undefined) this.trailing.push(held)
      else if (this.pending.length > 0) this.addAudio(held)
      else return [...out, item]
      return out
    }
    this.sawText = true
    const step = this.extendRun(units)
    if (step === 'none') {
      out.push(...this.releaseAll())
      this.state = 'done'
      return [...out, item]
    }
    // Audio after a dropped final piece, followed by another possible repeat: the new piece's voice may have begun in it.
    const ahead = this.splitTrailing()
    if (step === 'restarted') out.push(...this.release())
    const open = this.pending.at(-1)
    if (open !== undefined && open.text === undefined) {
      open.before.push(...ahead)
      open.text = held
    } else {
      this.pending.push({ before: ahead, text: held, after: [] })
    }
    if (isClear(this.runUnits)) {
      if (this.runEnds.includes(this.tail.length)) {
        // The run reaches the end of what the old connection said: all of it is a replay. Its last piece's audio waits
        // for what comes next.
        const last = this.pending.pop()!
        this.drop([...this.pending.splice(0), { before: last.before, text: last.text, after: [] }])
        this.trailing = last.after
      } else if (this.pending.length > 1) {
        // Each piece but the newest is followed by a piece of the same run.
        this.drop(this.pending.splice(0, this.pending.length - 1))
      }
    }
    // The newest held piece waits for its own continuation.
    this.heldSince = this.holding ? at : Infinity
    return out
  }

  /** Delivers what has waited `REPEAT_HOLD_MS` with nothing following it. */
  flush(at: number): T[] {
    if (!this.holding || at < this.deadline) return []
    const out = this.releaseAll()
    this.runEnds = []
    this.runUnits = []
    return out
  }

  private hold(at: number) {
    if (this.heldSince === Infinity) this.heldSince = at
  }

  private addAudio(held: Held<T>) {
    const last = this.pending.at(-1)!
    if (last.text === undefined) last.before.push(held)
    else last.after.push(held)
  }

  private drop(pieces: Piece<T>[]) {
    for (const piece of pieces) {
      if (piece.text?.event.kind === 'output') this.dropped.push(piece.text.event.text)
      for (const held of [...piece.before, ...piece.after]) this.droppedVoicedMs += voicedMs(held)
    }
    this.state = 'repeating'
  }

  /** Splits the trailing audio: all but its last `VOICE_AHEAD_MS` of voice is the dropped piece's and is dropped; the rest is returned. */
  private splitTrailing(): Held<T>[] {
    const audio = this.trailing ?? []
    this.trailing = undefined
    let ahead = 0
    let split = audio.length
    while (split > 0 && ahead + voicedMs(audio[split - 1]!) <= VOICE_AHEAD_MS) {
      ahead += voicedMs(audio[split - 1]!)
      split -= 1
    }
    this.drop([{ before: audio.slice(0, split), text: undefined, after: [] }])
    return audio.slice(split)
  }

  /** Everything held, in order: the trailing audio's possible new voice, then the undecided pieces. */
  private releaseAll(): T[] {
    const ahead = this.splitTrailing().map((held) => held.item)
    return [...ahead, ...this.release()]
  }

  private release(): T[] {
    const pieces = this.pending
    this.pending = []
    if (this.trailing === undefined) this.heldSince = Infinity
    return pieces.flatMap((piece) => [...piece.before, ...(piece.text === undefined ? [] : [piece.text]), ...piece.after].map((held) => held.item))
  }

  private startsAt(index: number, units: string[]): boolean {
    return index >= 0 && index + units.length <= this.tail.length && units.every((unit, offset) => this.tail[index + offset] === unit)
  }

  /** Continues the run where it ended in the tail, or starts it again where the piece occurs whole. */
  private extendRun(units: string[]): 'continued' | 'restarted' | 'none' {
    const continued = this.runEnds.filter((end) => this.startsAt(end, units))
    if (continued.length > 0) {
      this.runEnds = continued.map((end) => end + units.length)
      this.runUnits = [...this.runUnits, ...units]
      return 'continued'
    }
    const starts = this.tail.map((_, index) => index).filter((index) => this.startsAt(index, units))
    if (starts.length === 0) return 'none'
    const restarted = this.pending.some((piece) => piece.text !== undefined)
    this.runEnds = starts.map((start) => start + units.length)
    this.runUnits = units
    return restarted ? 'restarted' : 'continued'
  }
}
