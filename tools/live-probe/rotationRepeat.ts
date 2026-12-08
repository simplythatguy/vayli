// The engine's RotationRepeat (Modules/LiveInterpreter/ios/Core/RotationRepeat.swift), for the probe: a
// replacement output piece is a repeat only when its words or Han characters continue, or start, one
// contiguous run inside the tail of what the old connection said since the replacement's handle, and the run
// is clearly long enough. Anything else is delivered and ends the filter. Audio is cut only for matched
// pieces, at most the voice their units take at a fast pace, less voice already played since the last text.

export const REPEAT_WINDOW_MS = 10_000
/** Output text arrives in batches about a second apart; the batch before the handle counts as said after it. */
export const REPEAT_BATCH_MS = 1000
export const MAX_TAIL_UNITS = 120
const MIN_RUN_WORDS = 3
const MIN_RUN_HAN = 4
const FAST_MS_PER_WORD = 250
const FAST_MS_PER_HAN = 150

const HAN = /^[㐀-䶿一-鿿豈-﫿]$/

/** Lower-cased words of letters and digits, and single Han characters. */
export function repeatUnits(text: string): string[] {
  return text.toLowerCase().replace(/’/g, "'").match(/[㐀-䶿一-鿿豈-﫿]|[\p{L}\p{N}']+/gu) ?? []
}

function isClear(units: string[]): boolean {
  const han = units.filter((unit) => HAN.test(unit)).length
  return (units.length - han) / MIN_RUN_WORDS + han / MIN_RUN_HAN >= 1
}

function fastSpokenMs(units: string[]): number {
  const han = units.filter((unit) => HAN.test(unit)).length
  return (units.length - han) * FAST_MS_PER_WORD + han * FAST_MS_PER_HAN
}

export type ReplacementEvent = { kind: 'output'; text: string } | { kind: 'audio'; voicedMs: number } | { kind: 'other' }

export class RotationRepeat {
  state: 'undecided' | 'repeating' | 'done' = 'undecided'
  readonly dropped: string[] = []
  private tail: string[] = []
  private runEnds: number[] = []
  private runUnits: string[] = []
  private audioBudgetMs = 0
  private playedSinceTextMs = 0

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

  /** Whether to deliver this event of the replacement. */
  deliver(event: ReplacementEvent, at: number): boolean {
    if (this.state !== 'done' && at - this.switchedAt > REPEAT_WINDOW_MS) this.state = 'done'
    if (this.state === 'done') return true
    if (event.kind === 'audio') {
      if (event.voicedMs === 0) return true
      if (event.voicedMs <= this.audioBudgetMs) {
        this.audioBudgetMs -= event.voicedMs
        return false
      }
      this.audioBudgetMs = 0
      this.playedSinceTextMs += event.voicedMs
      return true
    }
    if (event.kind !== 'output') return true
    const units = repeatUnits(event.text)
    if (units.length === 0) return this.state !== 'repeating'
    const played = this.playedSinceTextMs
    this.playedSinceTextMs = 0
    if (!this.extendRun(units)) {
      this.state = 'done'
      return true
    }
    if (!isClear(this.runUnits)) {
      this.audioBudgetMs = 0
      return true
    }
    this.state = 'repeating'
    this.dropped.push(event.text)
    this.audioBudgetMs = Math.max(0, fastSpokenMs(units) - played)
    return false
  }

  private startsAt(index: number, units: string[]): boolean {
    return index >= 0 && index + units.length <= this.tail.length && units.every((unit, offset) => this.tail[index + offset] === unit)
  }

  /** Continues the run where it ended in the tail, or starts it again where the piece occurs whole. */
  private extendRun(units: string[]): boolean {
    const continued = this.runEnds.filter((end) => this.startsAt(end, units))
    if (continued.length > 0) {
      this.runEnds = continued.map((end) => end + units.length)
      this.runUnits = [...this.runUnits, ...units]
      return true
    }
    const starts = this.tail.map((_, index) => index).filter((index) => this.startsAt(index, units))
    if (starts.length === 0) return false
    this.runEnds = starts.map((start) => start + units.length)
    this.runUnits = units
    return true
  }
}
