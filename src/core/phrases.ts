import type { Analyzer } from './analyzer'
import type { AnnotatedToken } from './annotate'
import { requestJson, type GeminiOptions } from './gemini'
import type { Knowledge } from './knowledge'
import { alignFinal, type ChunkRange } from './chunks'
import { contentStems, meaningInSentence } from './sense'
import type { KeyValueStorage } from './storage'
import type { Dictionary } from './dict/dictionary'

export interface Reply {
  readonly zh: string
  /** Spoken pinyin computed offline from the dictionary. */
  readonly pinyin: string
  /** English-style respelling computed offline. */
  readonly respelling: string
  readonly en: string
  readonly source: 'bank' | 'builtin' | 'gemini'
}

export interface PhraseMeaning {
  /** Word-by-word meaning: 你好 → "you good". */
  readonly literal: string
  /** What it actually means: 你好 → "hello". */
  readonly meaning: string
  /** When and how it is used; "" when unknown. */
  readonly usage: string
  /** Typical replies to it. */
  readonly replies: readonly Reply[]
  /** `translation`: the English of a logged line it was heard in, the part of it that says this phrase. */
  readonly source: 'gemini' | 'translation' | 'dictionary'
}

/** A logged line a phrase was heard in: what `PhraseBank` needs of an `Utterance`. */
export interface HeardLine {
  readonly language: 'zh' | 'en'
  readonly text: string
  readonly translation: string
}

/** Meanings a caller already has (from a Gemini translation), stored with a saved phrase. */
export interface KnownPhraseMeaning {
  readonly literal: string
  readonly meaning: string
  readonly usage?: string
  readonly replies?: readonly Reply[]
}

export interface PhraseEntry {
  readonly text: string
  readonly pinyin: string
  readonly respelling: string
  /** Separate utterances it was heard in. */
  readonly count: number
  readonly firstHeardAt: number
  readonly lastHeardAt: number
  /** Up to the five most recent utterance ids. */
  readonly utteranceIds: readonly string[]
  readonly saved: boolean
  /** Learnable words in it that are `new` or `heard`. */
  readonly newWords: number
  readonly score: number
  readonly meaning: PhraseMeaning
}

interface StoredPhrase {
  n: number
  f: number
  l: number
  u: string[]
}

const COUNT = 'p/c/'
const MEANING = 'p/m/'
const SAVED = 'p/s/'

const MAX_PHRASE_CHARS = 12
/** Weight by number of unfamiliar words: one or two new words is the sweet spot. */
const NEW_WORD_WEIGHT = [0.35, 1, 0.75, 0.45, 0.25, 0.1]

const PARTICLE_LITERAL: Record<string, string> = {
  吗: '?',
  呢: '(and…?)',
  吧: "(let's)",
  了: '(done)',
  的: "'s",
  啊: '!',
  呀: '!',
  啦: '!',
  嘛: '(obviously)',
  着: '(-ing)',
  过: '(ever)',
  得: '(so)',
  地: '-ly',
}

function literalPiece(gloss: string): string {
  let text = gloss.replace(/\([^)]*\)/g, ' ').trim()
  const cut = text.search(/[;,]/)
  if (cut > 0) text = text.slice(0, cut)
  text = text.replace(/^to /, '').trim()
  return text.length > 0 ? text : gloss
}

/**
 * What a result after a verb + 不/得 adds, word by word (睡不着 "sleep not succeed"), and to the verb when the verb and
 * result are no dictionary word of their own (吃不完 "can't eat it all" is built from 吃 when 吃完 is missing).
 */
const RESULT_AFTER: Readonly<Record<string, { readonly literal: string; readonly tail: string }>> = {
  着: { literal: 'succeed', tail: '' },
  到: { literal: 'reach', tail: '' },
  完: { literal: 'finish', tail: ' it all' },
  了: { literal: 'manage', tail: ' (that much)' },
  懂: { literal: 'understand', tail: ' and understand' },
  动: { literal: 'move', tail: ' (too heavy; too tired)' },
  开: { literal: 'open', tail: ' open' },
  上: { literal: 'up', tail: ' (it) up' },
  下: { literal: 'down', tail: ' (no room)' },
  清: { literal: 'clear', tail: ' clearly' },
  清楚: { literal: 'clear', tail: ' clearly' },
  干净: { literal: 'clean', tail: ' clean' },
  好: { literal: 'well', tail: ' well' },
  见: { literal: 'see', tail: '' },
  住: { literal: 'hold', tail: ' (keep it)' },
  掉: { literal: 'off', tail: ' (get rid of it)' },
  饱: { literal: 'full', tail: ' (till full)' },
  惯: { literal: 'used to', tail: ' (get used to it)' },
  及: { literal: 'in time', tail: ' in time' },
  起: { literal: 'up', tail: ' (afford it)' },
  来: { literal: 'come', tail: '' },
  去: { literal: 'go', tail: '' },
  起来: { literal: 'up', tail: ' up' },
  下来: { literal: 'down', tail: ' down' },
  下去: { literal: 'on', tail: ' on' },
  出来: { literal: 'out', tail: ' out' },
  出去: { literal: 'out', tail: ' out' },
  进去: { literal: 'in', tail: ' in' },
  进来: { literal: 'in', tail: ' in' },
  回来: { literal: 'back', tail: ' back' },
  回去: { literal: 'back', tail: ' back' },
  过来: { literal: 'over', tail: ' over' },
  过去: { literal: 'over', tail: ' over' },
}

/** The first "to …" sense of a word, without "to" and without brackets: 睡着 → "fall asleep". */
function deedOf(dictionary: Dictionary, word: string): string | undefined {
  for (const reading of dictionary.lookup(word)?.readings ?? []) {
    const sense = reading.senses.find((item) => item.startsWith('to '))
    if (sense !== undefined) return literalPiece(sense).replace(/\s+/g, ' ')
  }
  return undefined
}

/**
 * A verb + 不 or 得 + its result said as one phrase (round 9, M1-CORE): 睡不着 "can't fall asleep", 吃不完 "can't finish
 * eating", 找得到 "can find". The phrase sheet built these character by character ("sleep not touch"). The meaning takes
 * the verb and result's own dictionary word when there is one (睡着 "to fall asleep", 打开 "to open"), else the verb and
 * what the result adds. 来不来, 去不去 (the same verb asked twice) and 吃得好 (how well, not whether) are not this.
 */
function canOrCannot(dictionary: Dictionary, text: string): { literal: string; meaning: string } | undefined {
  if (dictionary.lookup(text) !== undefined) return undefined
  for (let at = 1; at < text.length - 1; at++) {
    const mark = text.charAt(at)
    if (mark !== '不' && mark !== '得') continue
    const verb = text.slice(0, at)
    const result = text.slice(at + 1)
    const after = RESULT_AFTER[result]
    if (after === undefined || result === verb || (mark === '得' && result === '好')) continue
    const done = deedOf(dictionary, verb)
    if (done === undefined) continue
    const can = mark === '不' ? "can't" : 'can'
    // 走动 "to walk around", 坐下 "to sit down": with 动 and 下 the phrase is about strength or room, not that word.
    const whole = result === '动' || result === '下' ? undefined : deedOf(dictionary, verb + result)
    return { literal: `${done} ${mark === '不' ? 'not' : 'can'} ${after.literal}`, meaning: `${can} ${whole ?? done + after.tail}` }
  }
  return undefined
}

/** Pieces of a sense that are not a meaning of the part: "surname Wang", "variant of …", "classifier for …". */
const NOT_A_MEANING = /^(surname|variant|old variant|erhua variant|used in|classifier|abbr|see |also |CL:)/i

/** A part's short meanings, in the dictionary's order: 碎 → "break into pieces", "shatter", "crumble", "broken"…. */
function partMeanings(dictionary: Dictionary, part: string): string[] {
  const particle = PARTICLE_LITERAL[part]
  if (particle !== undefined) return [particle]
  const entry = dictionary.lookup(part)
  if (entry === undefined) return [part]
  const out: string[] = []
  for (const sense of entry.readings[0]?.senses ?? []) {
    for (const raw of sense.split(';')) {
      const piece = literalPiece(raw.trim())
      if (piece.length > 0 && !NOT_A_MEANING.test(piece) && !out.includes(piece)) out.push(piece)
    }
  }
  // 点儿 is only "erhua variant of 点": the meanings of 点.
  if (out.length === 0 && part.length > 1 && part.endsWith('儿')) return partMeanings(dictionary, part.slice(0, -1))
  return out.length > 0 ? out : [literalPiece(entry.gloss)]
}

/** The parts of a word: its characters, or for three characters and more the cheapest split into shorter words (不客气 → 不 客气). */
function partsOf(dictionary: Dictionary, text: string): string[] {
  const chars = [...text]
  if (chars.length <= 2) return chars
  const best: number[] = [0]
  const back: number[] = [0]
  for (let end = 1; end <= text.length; end++) {
    best[end] = Infinity
    for (let start = Math.max(0, end - text.length + 1); start < end; start++) {
      if (best[start] === Infinity || end - start === text.length) continue
      const id = dictionary.idAt(text, start, end - start)
      const cost = id >= 0 ? dictionary.cost(id) : end - start === 1 ? dictionary.data.unknownCost : Infinity
      if (best[start]! + cost < best[end]!) {
        best[end] = best[start]! + cost
        back[end] = start
      }
    }
  }
  const parts: string[] = []
  for (let end = text.length; end > 0; end = back[end]!) parts.unshift(text.slice(back[end]!, end))
  return parts
}

/** A last character that only makes a noun (椅子, 木头, 一点儿): it has a reading whose sense is a suffix. */
function isSuffix(dictionary: Dictionary, part: string): boolean {
  return dictionary.lookup(part)?.readings.some((reading) => reading.senses.some((sense) => /\bsuffix\b/.test(sense)) && /5$/.test(reading.numbered)) === true
}

/**
 * What a word says part by part, in plain words (你好 "you good", 加油 "add oil", 吃饱 "eat till full"), or "" when that
 * adds nothing over the meaning shown (喝茶 "drink tea" for "to drink tea"). A part one of the word's senses uses shows
 * that sense, the shortest one (碎 in 打碎 "to shatter" is "shatter", not "break into pieces"); any other part shows its
 * first. A word already said is not said again (饱 "eat till full" after 吃 "eat" is "till full"; 谢谢 is "thank"), and a
 * noun suffix says nothing (饺子).
 */
function partsLiteral(dictionary: Dictionary, text: string, senses: readonly string[]): string {
  const meant = new Set(senses.flatMap(contentStems))
  const shown = new Set(contentStems(senses[0] ?? ''))
  const said = new Set<string>()
  const pieces: string[] = []
  const parts = partsOf(dictionary, text)
  for (const [index, part] of parts.entries()) {
    if (index > 0 && (part === parts[index - 1] || (index === parts.length - 1 && isSuffix(dictionary, part)))) continue
    const options = partMeanings(dictionary, part)
    // The sense shown first (桌 in 桌子 "table" is "table", not "desk"), then the word's other senses, shortest first.
    const rank = (option: string) => (contentStems(option).some((s) => shown.has(s)) ? 0 : 1)
    const used = options.filter((option) => contentStems(option).some((s) => meant.has(s))).sort((a, b) => rank(a) - rank(b) || a.length - b.length)
    let piece = ''
    for (const option of [...used, ...options]) {
      piece = option
        .split(' ')
        .filter((word) => { const stems = contentStems(word); return stems.length === 0 || !stems.every((s) => said.has(s)) })
        .join(' ')
      if (contentStems(piece).length > 0 || piece === option) break
    }
    if (piece.length === 0) continue
    for (const s of contentStems(piece)) said.add(s)
    pieces.push(piece)
  }
  const literal = pieces.join(' ')
  return [...said].every((s) => shown.has(s)) ? '' : literal
}

/** Phrases worth remembering in one final utterance: each clause, and long set expressions. */
export function phraseCandidates(tokens: readonly AnnotatedToken[]): string[] {
  const out = new Set<string>()
  let clause: AnnotatedToken[] = []
  const flush = () => {
    const learnable = clause.filter((token) => token.learnable).length
    const hanChars = clause.reduce((sum, token) => sum + (token.kind === 'word' || token.kind === 'unknown' ? token.text.length : 0), 0)
    const text = clause.map((token) => token.text).join('').trim()
    if (learnable >= 1 && hanChars >= 2 && hanChars <= MAX_PHRASE_CHARS) out.add(text)
    clause = []
  }
  for (const token of tokens) {
    if (token.kind === 'punct') flush()
    else clause.push(token)
    if (token.learnable && token.text.length >= 3) out.add(token.text)
  }
  flush()
  return Array.from(out)
}

export class PhraseBank {
  private readonly storage: KeyValueStorage
  private readonly analyzer: Analyzer
  private readonly knowledge: Knowledge
  private readonly lineOf: (utteranceId: string) => HeardLine | undefined
  private phrases: Map<string, StoredPhrase> | null = null

  /** `lineOf` gives a logged line by id, so a phrase's meaning can come from the English it was heard with. */
  constructor(storage: KeyValueStorage, analyzer: Analyzer, knowledge: Knowledge, lineOf: (utteranceId: string) => HeardLine | undefined = () => undefined) {
    this.storage = storage
    this.analyzer = analyzer
    this.knowledge = knowledge
    this.lineOf = lineOf
  }

  /** Counts the phrases of one final Chinese utterance. */
  recordUtterance(utteranceId: string, time: number, tokens: readonly AnnotatedToken[]): void {
    for (const text of phraseCandidates(tokens)) {
      const current = this.all().get(text)
      const next: StoredPhrase =
        current === undefined
          ? { n: 1, f: time, l: time, u: [utteranceId] }
          : { n: current.n + 1, f: current.f, l: time, u: [...current.u, utteranceId].slice(-5) }
      this.all().set(text, next)
      this.storage.set(COUNT + text, JSON.stringify(next))
    }
  }

  /**
   * Takes back the counts that deleted utterances gave. A phrase heard only in
   * deleted utterances is removed, with its Gemini meaning unless it is saved.
   * `timeOf` gives the time of an utterance that is still logged.
   */
  forgetUtterances(removed: readonly { readonly id: string; readonly text: string }[], timeOf: (id: string) => number | undefined): void {
    const fromRemoved = removed.map((utterance) => ({ id: utterance.id, phrases: new Set(phraseCandidates(this.analyzer.split(utterance.text))) }))
    for (const [text, stored] of Array.from(this.all())) {
      let taken = 0
      for (const utterance of fromRemoved) if (utterance.phrases.has(text) || stored.u.includes(utterance.id)) taken++
      if (taken === 0) continue
      const gone = new Set(fromRemoved.map((utterance) => utterance.id))
      const u = stored.u.filter((id) => !gone.has(id))
      const n = stored.n - taken
      if (n <= 0) {
        this.all().delete(text)
        this.storage.remove(COUNT + text)
        if (!this.isSaved(text)) this.storage.remove(MEANING + text)
        continue
      }
      const times = u.map(timeOf).filter((time): time is number => time !== undefined)
      const l = times.length === 0 ? stored.l : Math.max(...times)
      const next: StoredPhrase = { n, f: Math.min(stored.f, l), l, u }
      this.all().set(text, next)
      this.storage.set(COUNT + text, JSON.stringify(next))
    }
  }

  get(text: string): PhraseEntry | undefined {
    const stored = this.all().get(text)
    return stored === undefined ? undefined : this.entry(text, stored)
  }

  /** Phrases worth learning, best first: heard often, with one or two unfamiliar words. */
  top(limit = 20, options: { includeSaved?: boolean } = {}): PhraseEntry[] {
    const entries: PhraseEntry[] = []
    for (const [text, stored] of this.all()) {
      const entry = this.entry(text, stored)
      if (!options.includeSaved && entry.saved) continue
      entries.push(entry)
    }
    entries.sort((a, b) => b.score - a.score || b.lastHeardAt - a.lastHeardAt)
    return entries.slice(0, limit)
  }

  /** Saved phrases, most recently saved first. */
  saved(): PhraseEntry[] {
    return this.storage
      .keys(SAVED)
      .map((key) => key.slice(SAVED.length))
      .map((text) => ({ text, at: Number(this.storage.getString(SAVED + text)) || 0 }))
      .sort((a, b) => b.at - a.at || (a.text < b.text ? -1 : 1))
      .map(({ text }) => this.get(text) ?? this.entry(text, { n: 0, f: 0, l: 0, u: [] }))
  }

  /** The stored value is the time it was saved (older builds stored "1"). */
  setSaved(text: string, saved: boolean, time = 1): void {
    if (saved) {
      if (this.storage.getString(SAVED + text) === undefined) this.storage.set(SAVED + text, String(time))
    } else this.storage.remove(SAVED + text)
  }

  /** Forgets a phrase entirely: its counts, its stored meaning and its saved flag. */
  delete(text: string): void {
    this.all().delete(text)
    this.storage.remove(COUNT + text)
    this.storage.remove(MEANING + text)
    this.storage.remove(SAVED + text)
  }

  storeMeaning(text: string, known: KnownPhraseMeaning): PhraseMeaning {
    const meaning: PhraseMeaning = {
      literal: known.literal,
      meaning: known.meaning,
      usage: known.usage ?? '',
      replies: known.replies ?? [],
      source: 'gemini',
    }
    this.storage.set(MEANING + text, JSON.stringify(meaning))
    return meaning
  }

  isSaved(text: string): boolean {
    return this.storage.getString(SAVED + text) !== undefined
  }

  /**
   * Stored meaning (from Gemini), else what the English of a line it was heard in says for it (`heardMeaning`), else
   * one from the dictionary (`dictionaryMeaning`).
   */
  meaning(text: string): PhraseMeaning {
    const raw = this.storage.getString(MEANING + text)
    if (raw !== undefined) return JSON.parse(raw) as PhraseMeaning
    return this.heardMeaning(text) ?? this.dictionaryMeaning(text)
  }

  /**
   * The English a phrase was heard with (round 9 fixes, council A4): the latest logged line it was heard in that has a
   * translation, aligned to the phrase. The whole line's English when the phrase is the line; when it is one clause of
   * the line, the part of the English the transcript's aligner (`alignFinal`) puts under that clause; when it is one
   * word inside a clause, the sense the English picks (不好意思 in 不好意思我来晚了: "sorry"). Undefined when no such line says it, and the dictionary answers.
   */
  heardMeaning(text: string): PhraseMeaning | undefined {
    const stored = this.all().get(text)
    if (stored === undefined) return undefined
    for (const id of [...stored.u].reverse()) {
      const line = this.lineOf(id)
      if (line === undefined || line.language !== 'zh' || line.translation.trim().length === 0) continue
      const english = this.englishIn(line, text)
      if (english === undefined || english.length === 0) continue
      return { literal: this.dictionaryMeaning(text).literal, meaning: english, usage: '', replies: [], source: 'translation' }
    }
    return undefined
  }

  private englishIn(line: HeardLine, phrase: string): string | undefined {
    const bare = (value: string) => value.replace(/[\s\p{P}]+/gu, '')
    if (bare(line.text) === bare(phrase)) return line.translation.trim()
    const at = line.text.indexOf(phrase)
    if (at < 0) return undefined
    const end = at + phrase.length
    const tokens = this.analyzer.split(line.text)
    // The line's clauses, each with its marks, and the English the aligner gives each (the transcript's aligner, at
    // clause marks rather than chunk ends: a chunk often holds two clauses).
    const ranges: ChunkRange[] = []
    let start = 0
    for (const token of tokens) {
      if (token.kind !== 'punct') continue
      const next = tokens[tokens.indexOf(token) + 1]
      if (next !== undefined && next.kind === 'punct') continue
      if (bare(line.text.slice(start, token.end)).length > 0) ranges.push({ start, end: token.end, endsWith: /[。！？.!?]/.test(token.text) ? 'sentence' : 'clause' })
      start = token.end
    }
    if (bare(line.text.slice(start)).length > 0) ranges.push({ start, end: line.text.length, endsWith: 'final' })
    const clause = ranges.findIndex((range) => bare(line.text.slice(range.start, range.end)) === bare(phrase))
    if (clause >= 0 && ranges.length > 1) {
      const aligned = alignFinal(line.text, ranges, line.translation)[clause]
      if (aligned !== undefined && !aligned.joined && aligned.english.trim().length > 0) return aligned.english.trim().replace(/[,;:]$/, '')
    }
    // One word inside a clause: the sense its line's English picks.
    const index = tokens.findIndex((token) => token.start === at && token.end === end)
    if (index < 0 || !tokens[index]!.learnable) return undefined
    const found = meaningInSentence(this.analyzer.dictionary, tokens, index, line.translation)
    return found.source === 'translation' || found.source === 'rule' ? found.meaning : undefined
  }

  /** Phrases with stored Gemini meanings that occur in `text`, longest first. */
  enrichedPhrasesIn(text: string): { text: string; meaning: PhraseMeaning }[] {
    return this.storage
      .keys(MEANING)
      .map((key) => key.slice(MEANING.length))
      .filter((phrase) => phrase.length > 0 && text.includes(phrase))
      .sort((a, b) => b.length - a.length)
      .map((phrase) => ({ text: phrase, meaning: this.meaning(phrase) }))
  }

  /**
   * Offline meaning from CC-CEDICT, with no translation to go by. One sense for the whole phrase when it has one: a
   * dictionary word (你好 "hello", with its parts literally "you good"), the same with particles at its end left out
   * (走吧, 好了吗: the word's meaning in that line), or a verb + 不/得 + result (睡不着). Otherwise nothing (round 9 fixes,
   * council A4): a word-by-word join read as a meaning ("do many (done)" for 做多了, "one rise a bit") is worse than none,
   * so meaning and literal are both "" and the card shows no English line.
   */
  dictionaryMeaning(text: string): PhraseMeaning {
    const potential = canOrCannot(this.analyzer.dictionary, text.replace(/[\s\p{P}]+/gu, ''))
    if (potential !== undefined) return { ...potential, usage: '', replies: [], source: 'dictionary' }
    const all = this.analyzer.split(text)
    const tokens = all.filter((token) => token.kind !== 'punct' && token.kind !== 'space')
    const dictionary = this.analyzer.dictionary
    const none: PhraseMeaning = { literal: '', meaning: '', usage: '', replies: [], source: 'dictionary' }
    if (tokens.length === 1 && tokens[0]!.kind === 'word' && tokens[0]!.text.length > 1) {
      const word = tokens[0]!
      const senses = (dictionary.entry(word.entryId).readings.find((reading) => reading.numbered === word.numbered) ?? dictionary.entry(word.entryId).readings[0])?.senses ?? []
      return { literal: partsLiteral(dictionary, word.text, senses), meaning: senses[0] ?? word.gloss, usage: '', replies: [], source: 'dictionary' }
    }
    // One word and the particles after it: that word as this line says it.
    const words = tokens.filter((token) => !token.particle)
    if (words.length === 1 && words[0]!.kind === 'word' && tokens.indexOf(words[0]!) === 0) {
      const meaning = meaningInSentence(dictionary, all, all.indexOf(words[0]!)).meaning
      return meaning.length === 0 ? none : { literal: '', meaning, usage: '', replies: [], source: 'dictionary' }
    }
    return none
  }

  /**
   * Asks Gemini for literal and real meaning, a usage note and typical replies
   * for each phrase, and stores what comes back. Phrases Gemini does not answer
   * (no key, no network, bad reply) get dictionary meanings, which are not stored.
   */
  async enrich(texts: readonly string[], gemini: GeminiOptions): Promise<PhraseMeaning[]> {
    const unique = Array.from(new Set(texts)).filter((text) => text.length > 0)
    const fallback = () => unique.map((text) => this.meaning(text))
    if (unique.length === 0) return []
    const result = await requestJson({ task: 'enrich', prompt: enrichPrompt(unique), schema: ENRICH_SCHEMA, parse: parseEnrichment }, gemini)
    if (!result.ok) return fallback()
    const items = result.value
    return unique.map((text) => {
      const item = items.find((candidate) => candidate.phrase === text)
      if (item === undefined) return this.meaning(text)
      const meaning: PhraseMeaning = {
        literal: item.literal,
        meaning: item.meaning,
        usage: item.usage,
        replies: item.replies.map((reply) => ({
          zh: reply.zh,
          en: reply.en,
          pinyin: this.analyzer.pinyin(reply.zh),
          respelling: this.analyzer.respelling(reply.zh),
          source: 'gemini' as const,
        })),
        source: 'gemini',
      }
      this.storage.set(MEANING + text, JSON.stringify(meaning))
      return meaning
    })
  }

  private entry(text: string, stored: StoredPhrase): PhraseEntry {
    const tokens = this.analyzer.split(text)
    let newWords = 0
    for (const token of tokens) {
      if (!token.learnable) continue
      const state = this.knowledge.getState(token.text)
      if (state === 'new' || state === 'heard') newWords++
    }
    const weight = NEW_WORD_WEIGHT[Math.min(newWords, NEW_WORD_WEIGHT.length - 1)]!
    return {
      text,
      pinyin: this.analyzer.pinyin(text),
      respelling: this.analyzer.respelling(text),
      count: stored.n,
      firstHeardAt: stored.f,
      lastHeardAt: stored.l,
      utteranceIds: stored.u,
      saved: this.isSaved(text),
      newWords,
      score: Math.log2(1 + stored.n) * weight,
      meaning: this.meaning(text),
    }
  }

  private all(): Map<string, StoredPhrase> {
    if (this.phrases !== null) return this.phrases
    const phrases = new Map<string, StoredPhrase>()
    for (const key of this.storage.keys(COUNT)) {
      const raw = this.storage.getString(key)
      if (raw !== undefined) phrases.set(key.slice(COUNT.length), JSON.parse(raw) as StoredPhrase)
    }
    this.phrases = phrases
    return phrases
  }
}

const ENRICH_SCHEMA = {
  type: 'object',
  properties: {
    phrases: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          phrase: { type: 'string' },
          literal: { type: 'string' },
          meaning: { type: 'string' },
          usage: { type: 'string' },
          replies: {
            type: 'array',
            items: { type: 'object', properties: { zh: { type: 'string' }, en: { type: 'string' } }, required: ['zh', 'en'] },
          },
        },
        required: ['phrase', 'literal', 'meaning', 'usage', 'replies'],
      },
    },
  },
  required: ['phrases'],
}

function enrichPrompt(texts: readonly string[]): string {
  return [
    'You help an English speaker learn the Mandarin their Chinese roommates use at home.',
    'For each phrase give:',
    '- literal: the Chinese glossed word by word, in Chinese word order, plain English words with no explanation (你好 → "you good", 好吃 → "good eat").',
    '- meaning: what it actually means in context (你好 → "hello").',
    '- usage: one short sentence on when people say it.',
    '- replies: one to three short, natural replies in simplified Chinese, each with English.',
    'Copy each phrase exactly into "phrase".',
    'Phrases:',
    ...texts.map((text) => `- ${text}`),
  ].join('\n')
}

interface EnrichmentItem {
  phrase: string
  literal: string
  meaning: string
  usage: string
  replies: { zh: string; en: string }[]
}

const isString = (value: unknown): value is string => typeof value === 'string'
const HAN = /\p{Script=Han}/u

function parseEnrichment(value: unknown): EnrichmentItem[] | undefined {
  const phrases = (value as { phrases?: unknown } | undefined)?.phrases
  if (!Array.isArray(phrases)) return undefined
  const out: EnrichmentItem[] = []
  for (const raw of phrases as unknown[]) {
    if (typeof raw !== 'object' || raw === null) continue
    const item = raw as Record<string, unknown>
    if (!isString(item.phrase) || !isString(item.literal) || !isString(item.meaning)) continue
    if (item.literal.trim().length === 0 || item.meaning.trim().length === 0) continue
    const replies = Array.isArray(item.replies)
      ? (item.replies as unknown[])
          .filter((reply): reply is Record<string, unknown> => typeof reply === 'object' && reply !== null)
          .filter((reply) => isString(reply.zh) && isString(reply.en) && HAN.test(reply.zh))
          .map((reply) => ({ zh: (reply.zh as string).trim(), en: (reply.en as string).trim() }))
          .slice(0, 3)
      : []
    out.push({ phrase: item.phrase.trim(), literal: item.literal.trim(), meaning: item.meaning.trim(), usage: isString(item.usage) ? item.usage.trim() : '', replies })
  }
  return out
}
