// The engine's RotationRepeat (Modules/LiveInterpreter/ios/Core/RotationRepeat.swift), for the probe and the
// replay tool (repeat-replay.ts). A replacement output piece that starts one contiguous run of what the old connection
// said (anywhere, if the piece is itself two words or three Han characters; else only within `REPEAT_REACH_UNITS` of
// the end, and not a lone Han character), or continues the run, is only a possible repeat: it is held back with the
// audio that follows it. Every held piece stays provisional until the run is confirmed as a replay, by reaching the end
// of what the old connection said (at least three words or four Han characters) or by being long (five words or nine
// Han characters said again in order): then all of them are dropped. When a piece diverges, or the oldest held item
// has waited `REPEAT_HOLD_MS`, everything held is delivered in order, so fresh words are heard whole however the model
// batched them. The first piece that matches nothing ends the filter. Audio is cut only between dropped pieces, or after
// a dropped piece that ends the run (less the last `VOICE_AHEAD_MS` of voice before the next piece, which may be the new
// words' voice running ahead of their text). A run is confirmed only while the replacement's own input transcript
// shares no run of two words or two Han characters with what the old connection heard (since `REPEAT_HEARD_LEAD_MS`
// before the handle): a replay translates audio the replacement never transcribes, while new words that match the old
// ones come from the speaker saying them again, which the replacement transcribes before it translates (council round 6,
// Sol 3). Once it does, everything held is delivered and the filter ends.

export const REPEAT_WINDOW_MS = 10_000
/** Output text arrives in batches about a second apart; the batch before the handle counts as said after it. */
export const REPEAT_BATCH_MS = 1000
export const MAX_TAIL_UNITS = 120
/** Longest any held item waits, counted from the oldest: output pieces come 1.0 s apart (p50), 1.33 s (p95) over 1,651 gaps in the probe runs. */
export const REPEAT_HOLD_MS = 1500
/**
 * A short piece starts a possible run only this close to the end of the old connection's words (units after it): one
 * more output piece, which carries at most 5 words or 6 Han units at p95 (979 and 864 pieces of the probe runs), is all
 * that arrives within `REPEAT_HOLD_MS` to take the run to the end.
 */
export const REPEAT_REACH_UNITS = 6
/** Voice of a piece can start before its text: by up to 830 ms in the probe runs (13 of 277 onsets). */
export const VOICE_AHEAD_MS = 850
/** The old connection's input since this long before the handle is what its output since the handle translates (a translation piece came 1.25-2.5 s after its source piece on the recorded rotations). */
export const REPEAT_HEARD_LEAD_MS = 4000

const HAN = /^[㐀-䶿一-鿿豈-﫿]$/

/** Lower-cased words of letters and digits, and single Han characters. */
export function repeatUnits(text: string): string[] {
  return text.toLowerCase().replace(/’/g, "'").match(/[㐀-䶿一-鿿豈-﫿]|[\p{L}\p{N}']+/gu) ?? []
}

/** At least `words` words or `han` Han characters, or the same share of a mix. */
function atLeast(units: string[], words: number, han: number): boolean {
  const count = units.filter((unit) => HAN.test(unit)).length
  return (units.length - count) / words + count / han >= 1
}

/** The shortest run that is clearly the same words, when it reaches the end of the old words. */
const isClear = (units: string[]) => atLeast(units, 3, 4)
/**
 * A run this long is a replay wherever it ends: five words or nine Han characters said again in order. Four words would
 * drop the fresh "I will wash the" of "I will wash the clothes." after "I will wash the dishes." (Sol, round 4), seven
 * characters the fresh 我今天早上买了 of 我今天早上买了面包。 after 我今天早上买了牛奶和鸡蛋。.
 */
const isLong = (units: string[]) => atLeast(units, 5, 9)
/** A piece distinctive enough to start a run anywhere in the old words: two words or three Han characters. */
const isFarStart = (units: string[]) => atLeast(units, 2, 3)
/** The least that starts a run near their end: a word, or two Han characters (one alone is too common). */
const isStart = (units: string[]) => atLeast(units, 1, 2)

/** `heard` contains a run of two units (two words or two Han characters) that `old` contains. */
export function sharesRun(heard: string[], old: string[]): boolean {
  const pairs = new Set(old.slice(1).map((unit, index) => `${old[index]} ${unit}`))
  return heard.slice(1).some((unit, index) => pairs.has(`${heard[index]} ${unit}`))
}

export type ReplacementEvent = { kind: 'output'; text: string } | { kind: 'input'; text: string } | { kind: 'audio'; voicedMs: number } | { kind: 'other' }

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
  /** What the old connection heard and what the replacement has heard since the switch, as units. */
  private heardOld: string[] = []
  private heardNew: string[] = []
  /** The replacement heard again words the old connection heard: nothing can be confirmed as a replay any more. */
  heardAgain = false

  constructor(readonly switchedAt: number, oldSaid: string[], oldHeard: string[] = []) {
    for (const text of oldSaid) this.oldSaid(text)
    for (const text of oldHeard) this.oldHeard(text)
  }

  /** More input transcript from the old connection (it transcribes what it heard before the switch while it drains). */
  oldHeard(text: string): void {
    this.heardOld.push(...repeatUnits(text))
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
    if (event.kind === 'input') {
      this.heardNew.push(...repeatUnits(event.text))
      if (sharesRun(this.heardNew, this.heardOld)) {
        this.heardAgain = true
        out.push(...this.releaseAll())
        this.state = 'done'
      }
      return [...out, item]
    }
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
      this.hold(at)
      return out
    }
    this.sawText = true
    const step = this.extendRun(units)
    if (step === 'none') {
      out.push(...this.releaseAll())
      this.state = 'done'
      return [...out, item]
    }
    if (step === 'passed') {
      // Words the old connection said, but not where a replay of its last words could start: delivered.
      out.push(...this.releaseAll())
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
    this.hold(at)
    if (!this.heardAgain && isClear(this.runUnits) && (this.runEnds.includes(this.tail.length) || isLong(this.runUnits))) {
      // The run reaches the end of what the old connection said, or is long: all of it is a replay. Its last piece's
      // audio waits for what comes next, at most `REPEAT_HOLD_MS` from now.
      const last = this.pending.pop()!
      this.drop([...this.pending.splice(0), { before: last.before, text: last.text, after: [] }])
      this.trailing = last.after
      this.heldSince = at
    }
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
    // What carries no voice before that (silence, punctuation) is the dropped piece's.
    while (split < audio.length && voicedMs(audio[split]!) === 0) split += 1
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
    this.heldSince = Infinity
    return pieces.flatMap((piece) => [...piece.before, ...(piece.text === undefined ? [] : [piece.text]), ...piece.after].map((held) => held.item))
  }

  private startsAt(index: number, units: string[]): boolean {
    return index >= 0 && index + units.length <= this.tail.length && units.every((unit, offset) => this.tail[index + offset] === unit)
  }

  /**
   * Continues the run where it ended in the tail, or starts it again where the piece occurs whole near the end of the
   * old words. `passed`: the piece occurs in the old words, but not where a run may start (a new run is not held).
   */
  private extendRun(units: string[]): 'continued' | 'restarted' | 'passed' | 'none' {
    const continued = this.runEnds.filter((end) => this.startsAt(end, units))
    if (continued.length > 0) {
      this.runEnds = continued.map((end) => end + units.length)
      this.runUnits = [...this.runUnits, ...units]
      return 'continued'
    }
    const starts = this.tail.map((_, index) => index).filter((index) => this.startsAt(index, units))
    if (starts.length === 0) return 'none'
    // Near the end of the old words any piece may start a run; further back only a piece that is itself distinctive.
    const near = isFarStart(units) ? starts : starts.filter((start) => this.tail.length - (start + units.length) <= REPEAT_REACH_UNITS)
    if (near.length === 0 || !isStart(units)) {
      this.runEnds = []
      this.runUnits = []
      return 'passed'
    }
    const restarted = this.pending.some((piece) => piece.text !== undefined)
    this.runEnds = near.map((start) => start + units.length)
    this.runUnits = units
    return restarted ? 'restarted' : 'continued'
  }
}
