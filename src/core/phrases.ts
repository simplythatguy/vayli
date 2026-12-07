import type { Analyzer } from './analyzer'
import type { AnnotatedToken } from './annotate'
import { requestJson, type GeminiOptions } from './gemini'
import type { Knowledge } from './knowledge'
import type { KeyValueStorage } from './storage'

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
  readonly source: 'gemini' | 'dictionary'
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
  private phrases: Map<string, StoredPhrase> | null = null

  constructor(storage: KeyValueStorage, analyzer: Analyzer, knowledge: Knowledge) {
    this.storage = storage
    this.analyzer = analyzer
    this.knowledge = knowledge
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

  /** Stored meaning (from Gemini) or one built from dictionary glosses. */
  meaning(text: string): PhraseMeaning {
    const raw = this.storage.getString(MEANING + text)
    if (raw !== undefined) return JSON.parse(raw) as PhraseMeaning
    return this.dictionaryMeaning(text)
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

  /** Offline meaning from CC-CEDICT: literal word by word, real meaning when the phrase is one dictionary word. */
  dictionaryMeaning(text: string): PhraseMeaning {
    const tokens = this.analyzer.split(text).filter((token) => token.kind !== 'punct' && token.kind !== 'space')
    const dictionary = this.analyzer.dictionary
    let literal: string
    let meaning: string
    if (tokens.length === 1 && tokens[0]!.kind === 'word' && tokens[0]!.text.length > 1) {
      // One dictionary word: literal is character by character (你好 → "you good").
      const word = tokens[0]!
      literal = [...word.text]
        .map((char) => {
          const entry = dictionary.lookup(char)
          return PARTICLE_LITERAL[char] ?? (entry === undefined ? char : literalPiece(entry.gloss))
        })
        .join(' ')
      meaning = dictionary.entry(word.entryId).readings[0]?.senses[0] ?? word.gloss
    } else {
      literal = tokens
        .map((token) => (token.particle ? (PARTICLE_LITERAL[token.text] ?? '') : token.gloss.length > 0 ? literalPiece(token.gloss) : token.text))
        .filter((piece) => piece.length > 0)
        .join(' ')
      meaning = literal
    }
    return { literal, meaning, usage: '', replies: [], source: 'dictionary' }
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
