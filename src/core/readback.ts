/**
 * Read-back text (live-engine 4d): a translation session that should stay silent sometimes speaks the speaker's own
 * words back in the same language ("我明天要去机场接我妈妈。几点？" in ZH's stream, where 几点？ is what the roommate had just
 * said). The engine drops that audio but not the text. This finds it from the streams alone, with no word list: a
 * clause of a translation stream that copies, in the same language, a clause someone said in the last few seconds.
 * A real translation that merely shares words with what was said is kept: the copy must be a whole clause of the
 * translation, start where a clause of the said text starts, and (when short) be that whole clause, made almost only
 * of the said clause's own words, and arrive within `READBACK_RULES.windowMs` after it.
 * See docs/learning-core.md, "Read-back text".
 */
import type { Language } from './log'

export const READBACK_RULES = {
  /** A copy arrives at most this long after the said text it copies (measured 0.4–3.3 s; a phrase reused 4.4 s later was a real translation). */
  windowMs: 4000,
  /** …and at most this long before it (the two sessions' texts arrive about 100 ms apart). */
  earlyMs: 500,
  /** The fewest units (Han characters or words) of a copied clause; a shorter clause is a copy only when it continues one. */
  minUnits: 2,
  /** A copy shorter than this many units must be a whole said clause, not the start of one. */
  wholeBelow: 4,
  /** At least this share of a copy's units are the said clause's own (the rest stand for a word of the other script). */
  literalShare: 0.6,
  /** A run of the other script in the said text ("酱油" in English, "Costco" in Chinese) stands for at most this many units. */
  wildcardUnits: 3,
  /**
   * The stream must already have translated the line's own speech in the other language that came before the copied
   * text, to within this share of its expected length: until then a clause that matches said text is more likely the
   * translation still owed ("so tired" → 累死了 while the speaker also says 累死了; "Okay." → 好的 after a roommate's 好的).
   */
  owedShare: 0.5,
} as const

/** A said text the filter compares translations with: a live line's said stream, or a short utterance. */
export interface HeardSource {
  readonly key: string
  /** What was said so far. */
  text(): string
  /** When the character at an offset arrived (engine clock). */
  at(offset: number): number | undefined
  /** When its newest text arrived. */
  lastAt(): number
}

const NONE: HeardSource[] = []

/** The said texts of the last few seconds, from every live line and every utterance the acknowledgement detector saw. */
export class RecentSaid {
  /** Newest last (by when each was last noted), with which scripts each holds, scanned once as it grows. */
  private readonly entries: { source: HeardSource; length: number; zh: boolean; en: boolean }[] = []

  note(source: HeardSource): void {
    const entries = this.entries
    let index = entries.length - 1
    while (index >= 0 && entries[index]!.source.key !== source.key) index--
    let entry = index >= 0 ? entries[index]! : undefined
    if (entry === undefined) {
      entry = { source, length: 0, zh: false, en: false }
      entries.push(entry)
      if (entries.length > 64) entries.shift()
    } else {
      entry.source = source
      if (index !== entries.length - 1) {
        entries.splice(index, 1)
        entries.push(entry)
      }
    }
    const text = source.text()
    if (entry.length > text.length) entry.length = 0
    // Which scripts it holds: only the new characters are looked at, once.
    for (let i = entry.length; i < text.length && !(entry.zh && entry.en); i++) {
      const code = text.charCodeAt(i)
      if (isHan(code)) entry.zh = true
      else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) entry.en = true
    }
    entry.length = text.length
    const at = source.lastAt()
    if (entry.zh && at > this.newest.zh) this.newest.zh = at
    if (entry.en && at > this.newest.en) this.newest.en = at
  }

  /** A short utterance (no per-character times): all of it arrived at `at`. */
  noteText(key: string, text: string, at: number): void {
    this.note({ key, text: () => text, at: () => at, lastAt: () => at })
  }

  /** When a source holding each script was last noted. */
  private readonly newest = { zh: Number.NEGATIVE_INFINITY, en: Number.NEGATIVE_INFINITY }

  /** Sources noted at or after `since` that hold text in `language`, newest first. */
  since(since: number, language: Language): HeardSource[] {
    if (this.newest[language] < since) return NONE
    const out: HeardSource[] = []
    for (let index = this.entries.length - 1; index >= 0; index--) {
      const entry = this.entries[index]!
      if (entry.source.lastAt() < since) break
      if (entry[language]) out.push(entry.source)
    }
    return out
  }
}

interface Unit {
  readonly text: string
  /** Offset just after the unit in its text. */
  readonly end: number
  readonly script: Language
}

const isHan = (code: number) => (code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff)
const isLatinOrDigit = (ch: string) => /[A-Za-z0-9À-ɏ]/.test(ch)
/** Marks that end a clause. An ASCII mark ends one only when it is not inside a number ("3.50", "7:30"). */
const CLAUSE_MARKS = '。？！；，、：…!?;,.:'

function units(text: string, from: number, to: number): Unit[] {
  const out: Unit[] = []
  let i = from
  while (i < to) {
    const code = text.charCodeAt(i)
    if (isHan(code)) {
      out.push({ text: text.charAt(i), end: i + 1, script: 'zh' })
      i++
    } else if (isLatinOrDigit(text.charAt(i))) {
      let j = i + 1
      while (j < to && (isLatinOrDigit(text.charAt(j)) || ((text.charAt(j) === "'" || text.charAt(j) === '’') && isLatinOrDigit(text.charAt(j + 1))))) j++
      out.push({ text: text.slice(i, j).toLowerCase().replace('’', "'"), end: j, script: /^\d+$/.test(text.slice(i, j)) && i > 0 && isHan(text.charCodeAt(i - 1)) ? 'zh' : 'en' })
      i = j
    } else i++
  }
  return out
}

/** Clause ends in a text: the offset after each clause's mark (and the spaces after it). */
function clauseEnds(text: string, from: number, to: number): number[] {
  const out: number[] = []
  for (let i = from; i < to; i++) {
    const ch = text.charAt(i)
    if (!CLAUSE_MARKS.includes(ch)) continue
    if ('.,:'.includes(ch) && /\d/.test(text.charAt(i - 1)) && (i + 1 >= to || /\d/.test(text.charAt(i + 1)))) continue
    let end = i + 1
    while (end < to && (CLAUSE_MARKS.includes(text.charAt(end)) || /[\s”"’）)」』]/.test(text.charAt(end)))) end++
    out.push(end)
    i = end - 1
  }
  return out
}

interface SaidClause {
  readonly units: readonly Unit[]
  /** Index into `units` where each said clause starts. */
  readonly starts: ReadonlySet<number>
  readonly ends: ReadonlySet<number>
  readonly source: HeardSource
}

function saidClauses(source: HeardSource): SaidClause {
  const text = source.text()
  const all = units(text, 0, text.length)
  const starts = new Set<number>([0])
  const ends = new Set<number>([all.length])
  let u = 0
  for (const end of clauseEnds(text, 0, text.length)) {
    while (u < all.length && all[u]!.end <= end) u++
    starts.add(u)
    ends.add(u)
  }
  // A change of script starts a clause too ("我刚下班， so tired").
  for (let k = 1; k < all.length; k++)
    if (all[k]!.script !== all[k - 1]!.script) {
      starts.add(k)
      ends.add(k)
    }
  return { units: all, starts, ends, source }
}

/** Where a translation clause copies said text: the said units it covers, or null. `prefix`: the clause may still grow. */
function matchClause(clause: readonly Unit[], said: SaidClause, from: number, prefix: boolean, continuing: boolean): { end: number; literal: number } | null {
  const s = said.units
  const script = clause[0]?.script
  // Walk said units from `from`, matching each clause unit; a run of the other script in the said text stands for 1–3 units.
  const walk = (c: number, k: number, literal: number): { end: number; literal: number } | null => {
    if (c === clause.length) {
      if (prefix || continuing || clause.length >= READBACK_RULES.wholeBelow || said.ends.has(k)) return { end: k, literal }
      return null
    }
    if (k >= s.length) return prefix ? { end: k, literal } : null
    const unit = s[k]!
    if (unit.script === script) return unit.text === clause[c]!.text ? walk(c + 1, k + 1, literal + 1) : null
    // The other script: skip its whole run as a stand-in for 1–3 of the clause's units.
    let runEnd = k
    while (runEnd < s.length && s[runEnd]!.script !== script) runEnd++
    for (let n = 1; n <= READBACK_RULES.wildcardUnits && c + n <= clause.length; n++) {
      const found = walk(c + n, runEnd, literal)
      if (found !== null) return found
    }
    return null
  }
  const found = walk(0, from, 0)
  if (found === null) return null
  if (!prefix && found.literal < READBACK_RULES.literalShare * clause.length) return null
  return found
}

/**
 * Keeps a translation stream minus what reads back said text. The kept text only grows: a clause is decided once it
 * is complete; the clause still arriving is held back while it could still turn out to be a copy, and passed on as
 * soon as it cannot.
 */
export class ReadBackFilter {
  readonly language: Language
  private readonly recent: RecentSaid
  private raw = ''
  private kept = ''
  private dropped = ''
  /** Raw offset up to which every clause is decided. */
  private decided = 0
  /** The clause in progress was already passed on: keep the rest of it too. */
  private passing = false
  /** Arrival of raw text, per delivery. */
  private readonly arrivals: { from: number; at: number }[] = []
  /** The last copy: which said text, and where in it the copy ended (a short clause right after may continue it). */
  private last: { source: string; end: number; until: number } | null = null

  /**
   * Expected length (Han characters for Chinese, letters for English) of the translation this stream owes for the
   * line's own speech in the other language: what was said before `before` (an offset of the line's own said text),
   * or what had arrived by `at`.
   */
  private readonly owed: (at: number, before?: number) => number
  /** The key of the line's own said text in `RecentSaid`. */
  private readonly self: string | undefined

  constructor(language: Language, recent: RecentSaid, owed: (at: number, before?: number) => number = () => 0, self?: string) {
    this.language = language
    this.recent = recent
    this.owed = owed
    this.self = self
  }

  /** The kept text (what is a translation). */
  get text(): string {
    return this.kept
  }

  /** What was dropped as read-back, joined. */
  get readBack(): string {
    return this.dropped
  }

  /** Feeds the whole raw stream so far. Returns the kept text. */
  update(raw: string, at: number, final: boolean): string {
    if (raw === this.raw && !final) return this.kept
    // Nothing was ever dropped or held: the kept text is the stream itself (the common case, kept cheap).
    const whole = this.kept === this.raw
    if (whole ? !raw.startsWith(this.raw) : !raw.startsWith(this.raw.slice(0, this.decided))) {
      // Revised before what was decided (the engine appends; this is rare): start over, keeping the text as given.
      this.raw = raw
      this.kept = raw
      this.decided = raw.length
      this.passing = false
      this.arrivals.length = 0
      return this.kept
    }
    const sources = this.recent.since(at - READBACK_RULES.windowMs - READBACK_RULES.earlyMs, this.language)
    if (sources.length === 0 && whole) {
      // Nothing said in this language lately: everything is translation.
      this.raw = raw
      this.kept = raw
      this.decided = raw.length
      return raw
    }
    if (whole) {
      // Leaving the common case: was the clause in progress already passed on?
      const before = this.raw.trimEnd()
      this.passing = before.length > 0 && !(CLAUSE_MARKS.includes(before.charAt(before.length - 1)) && clauseEnds(before, before.length - 1, before.length).length > 0)
      this.arrivals.length = 0
    }
    if (raw.length > this.raw.length) {
      // Only text not yet decided needs its arrival.
      while (this.arrivals.length > 1 && this.arrivals[1]!.from <= this.decided) this.arrivals.shift()
      this.arrivals.push({ from: this.raw.length, at })
    }
    this.raw = raw
    if (sources.length === 0) {
      this.pass(raw.length)
      return this.kept
    }
    const said = sources.map(saidClauses)
    for (const end of clauseEnds(raw, this.decided, raw.length)) this.decide(end, said, false)
    if (final) this.decide(raw.length, said, false)
    else if (this.decided < raw.length) this.decide(raw.length, said, true)
    return this.kept
  }

  private arrivalAt(offset: number): number {
    let at = this.arrivals[0]?.at ?? 0
    for (const item of this.arrivals) if (item.from <= offset) at = item.at
    return at
  }

  /** Decides the clause from `decided` to `end`; `open`: it may still grow. */
  private decide(end: number, said: readonly SaidClause[], open: boolean): void {
    if (this.passing) {
      if (!open) this.passing = false
      this.pass(end)
      return
    }
    const clause = units(this.raw, this.decided, end).filter((unit) => unit.script === this.language)
    if (clause.length === 0) {
      if (!open) this.pass(end)
      return
    }
    const arrived = this.arrivalAt(end - 1)
    let copy = false
    let possible = false
    for (const item of said) {
      const continuing = this.last !== null && this.last.source === item.source.key && arrived <= this.last.until
      const starts = continuing ? [this.last!.end] : [...item.starts]
      for (const from of starts) {
        if (!continuing && clause.length < READBACK_RULES.minUnits && !open) continue
        const found = matchClause(clause, item, from, open, continuing)
        if (found === null) continue
        const saidEnd = item.units[Math.max(from, found.end - 1)]?.end ?? 0
        const saidAt = item.source.at(Math.max(0, saidEnd - 1)) ?? item.source.lastAt()
        if (arrived - saidAt > READBACK_RULES.windowMs || saidAt - arrived > READBACK_RULES.earlyMs) continue
        // The line's own speech in the other language must be translated already: before the copied text when it copies
        // this line's own words, else all that had arrived when the clause did.
        const owed = item.source.key === this.self ? this.owed(arrived, item.units[from - 1]?.end ?? 0) : this.owed(arrived)
        if (owed - measure(this.kept, this.language) > READBACK_RULES.owedShare * owed) continue
        if (open) {
          possible = true
          break
        }
        copy = true
        this.last = { source: item.source.key, end: found.end, until: arrived + READBACK_RULES.windowMs }
        break
      }
      if (copy || possible) break
    }
    if (open) {
      // Held back while it may still be a copy; otherwise passed on now, and the rest of this clause with it.
      if (!possible) {
        this.passing = true
        this.pass(end)
      }
      return
    }
    if (copy) {
      this.dropped = this.dropped.length === 0 ? this.raw.slice(this.decided, end).trim() : `${this.dropped} ${this.raw.slice(this.decided, end).trim()}`
      this.decided = end
      return
    }
    this.last = null
    this.pass(end)
  }

  private pass(end: number): void {
    if (end <= this.decided) return
    this.kept += this.raw.slice(this.decided, end)
    this.decided = end
  }
}

/** Han characters (Chinese) or letters (English) of a text. */
function measure(text: string, language: Language): number {
  let n = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (language === 'zh' ? isHan(code) : (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) n++
  }
  return n
}

function hasScript(text: string, language: Language): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (language === 'zh' ? isHan(code) : (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) return true
  }
  return false
}
