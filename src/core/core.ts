import { Analyzer } from './analyzer'
import type { AnnotatedToken } from './annotate'
import type { Dictionary } from './dict/dictionary'
import type { GeminiOptions } from './gemini'
import { Knowledge, type WordState, type WordStateListener } from './knowledge'
import { LiveLine, type LineSnapshot, type WordView } from './live'
import { ConversationLog, type Language, type Utterance } from './log'
import { PhraseBank, type PhraseEntry, type PhraseMeaning, type Reply } from './phrases'
import { suggestReplies, suggestRepliesOffline, type ConversationLine } from './replies'
import { KNOWN_STABILITY_DAYS, ReviewScheduler, type DailySummary, type ReviewCard, type ReviewRating, type ReviewSchedulerOptions } from './srs'
import { WriteBehindStorage, type KeyValueStorage, type Scheduler } from './storage'
import { dayKey } from './time'

export interface LearningCoreOptions {
  readonly dictionary: Dictionary
  /** `createMmkvStorage(new MMKV({ id: 'ting-learning' }))` in the app, `createMemoryStorage()` in tests. */
  readonly storage: KeyValueStorage
  /** When writes reach storage. Defaults to the next timer tick. */
  readonly writeScheduler?: Scheduler
  readonly srs?: ReviewSchedulerOptions
  /** Gemini settings. `apiKey` is read on every call so a key pasted in Settings applies at once. */
  readonly gemini?: Omit<GeminiOptions, 'apiKey'> & { readonly apiKey?: () => string | undefined }
  /** Clock, for tests. */
  readonly now?: () => number
}

export interface FinalUtterance {
  readonly id: string
  readonly time: number
  readonly speaker: string
  readonly language: Language
  readonly text: string
  readonly translation?: string
  readonly audioPath?: string
  /** The live line that showed this utterance; its split is reused so the words do not jump. */
  readonly line?: LiveLine
}

export interface WordDetails {
  readonly word: string
  readonly state: WordState
  /** Each reading with citation pinyin and respelling, e.g. xíng / shéeng. */
  readonly readings: readonly { readonly pinyin: string; readonly respelling: string; readonly senses: readonly string[] }[]
  readonly gloss: string
  readonly hsk: number
  readonly heardCount: number
  readonly inDictionary: boolean
}

export interface LearningSummary extends DailySummary {
  readonly words: Readonly<Record<WordState, number>>
  /** Words heard for the first time today. */
  readonly newWordsToday: number
  readonly utterancesToday: number
}

export interface LearningCore {
  readonly dictionary: Dictionary
  /** Splits and annotates text without knowledge states. */
  split(text: string): AnnotatedToken[]
  /** One-shot view of a sentence with knowledge states (for log rows and review screens). */
  view(text: string): readonly WordView[]
  /** A caption line that is still being revised; feed it partials, then pass it to `finalizeUtterance`. */
  createLiveLine(): LiveLine
  /** Logs a final utterance and counts its words once. Returns undefined if this id was already logged. */
  finalizeUtterance(input: FinalUtterance): Utterance | undefined

  getState(word: string): WordState
  describeWord(word: string): WordDetails
  markKnown(word: string): void
  unmarkKnown(word: string): void
  /** Puts a word in the review deck (state `practising`). */
  practise(word: string): void
  stopPractising(word: string): void
  /** Seeds HSK words (default levels 1–2, as known). Idempotent. Returns how many words were seeded. */
  seedFromHsk(options?: { levels?: readonly number[]; as?: 'known' | 'heard' }): number
  onWordStateChange(listener: WordStateListener): () => void

  readonly log: ConversationLog

  dueCards(options?: { limit?: number; newLimit?: number }): ReviewCard[]
  review(cardId: string, rating: ReviewRating): ReviewCard
  summary(): LearningSummary

  topPhrases(limit?: number): PhraseEntry[]
  savePhrase(text: string): void
  unsavePhrase(text: string): void
  phraseMeaning(text: string): PhraseMeaning
  /** Asks Gemini about phrases (after a conversation); falls back to dictionary meanings. */
  enrichPhrases(texts: readonly string[]): Promise<PhraseMeaning[]>
  suggestRepliesOffline(lines: readonly ConversationLine[]): Reply[]
  suggestReplies(lines: readonly ConversationLine[]): Promise<Reply[]>

  /** Writes pending changes to storage now (call when the app goes to the background). */
  flush(): void
}

export function createLearningCore(options: LearningCoreOptions): LearningCore {
  const now = options.now ?? (() => Date.now())
  const storage = new WriteBehindStorage(options.storage, options.writeScheduler)
  const analyzer = new Analyzer(options.dictionary)
  const knowledge = new Knowledge(storage)
  const log = new ConversationLog(storage)
  const srs = new ReviewScheduler(storage, options.srs)
  const phrases = new PhraseBank(storage, analyzer, knowledge)
  const lines = new Set<LiveLine>()
  const gemini = (): GeminiOptions => ({ ...options.gemini, apiKey: options.gemini?.apiKey?.() })

  knowledge.subscribe((changes) => {
    const changed = new Set(changes.map((change) => change.word))
    for (const line of lines) line.refreshStates(changed)
  })

  const withStates = (tokens: readonly AnnotatedToken[]): WordView[] =>
    tokens.map((token) => ({ ...token, state: token.learnable ? knowledge.getState(token.text) : null }))

  return {
    dictionary: options.dictionary,
    split: (text) => analyzer.split(text),
    view: (text) => withStates(analyzer.split(text)),
    createLiveLine: () => {
      const line = new LiveLine(analyzer, knowledge, (disposed) => lines.delete(disposed))
      lines.add(line)
      return line
    },
    finalizeUtterance: (input) => {
      if (log.has(input.id)) return undefined
      let tokens: readonly AnnotatedToken[] = []
      if (input.language === 'zh') {
        const snapshot: LineSnapshot | undefined = input.line?.update(input.text)
        tokens = snapshot?.words ?? analyzer.split(input.text)
      }
      const learnable = tokens.filter((token) => token.learnable)
      const utterance: Utterance = {
        id: input.id,
        time: input.time,
        speaker: input.speaker,
        language: input.language,
        text: input.text,
        translation: input.translation ?? '',
        words: learnable.map((token) => ({ word: token.text, start: token.start, end: token.end })),
        ...(input.audioPath === undefined ? {} : { audioPath: input.audioPath }),
      }
      log.add(utterance)
      if (input.language === 'zh') {
        phrases.recordUtterance(input.id, input.time, tokens)
        knowledge.recordHeard(
          learnable.map((token) => token.text),
          input.time,
        )
      }
      return utterance
    },

    getState: (word) => knowledge.getState(word),
    describeWord: (word) => {
      const entry = options.dictionary.lookup(word)
      return {
        word,
        state: knowledge.getState(word),
        readings: entry?.readings.map((reading) => ({ pinyin: reading.marked, respelling: reading.respelling, senses: reading.senses })) ?? [],
        gloss: entry?.gloss ?? '',
        hsk: entry?.hsk ?? 0,
        heardCount: knowledge.getRecord(word)?.heardCount ?? 0,
        inDictionary: entry !== undefined,
      }
    },
    markKnown: (word) => knowledge.markKnown(word),
    unmarkKnown: (word) => knowledge.unmarkKnown(word),
    practise: (word) => {
      srs.add('word', word, now())
      knowledge.setPractising(word, true)
    },
    stopPractising: (word) => {
      srs.remove('word', word)
      knowledge.setPractising(word, false)
    },
    seedFromHsk: (seed) => knowledge.seedFromHsk(options.dictionary, seed),
    onWordStateChange: (listener) => knowledge.subscribe(listener),

    log,

    dueCards: (due) => srs.due(now(), due),
    review: (id, rating) => {
      const card = srs.review(id, rating, now())
      if (card.kind === 'word' && card.direction === 'listen') knowledge.setScheduledKnown(card.text, card.stability >= KNOWN_STABILITY_DAYS)
      return card
    },
    summary: () => {
      const time = now()
      const today = dayKey(time)
      const words: Record<WordState, number> = { new: 0, heard: 0, practising: 0, known: 0 }
      let newWordsToday = 0
      for (const record of knowledge.allRecords()) {
        words[knowledge.getState(record.word)]++
        if (record.firstHeardAt !== null && dayKey(record.firstHeardAt) === today) newWordsToday++
      }
      return { ...srs.summary(time), words, newWordsToday, utterancesToday: log.byDay(today).length }
    },

    topPhrases: (limit) => phrases.top(limit),
    savePhrase: (text) => {
      phrases.setSaved(text, true)
      srs.add('phrase', text, now())
    },
    unsavePhrase: (text) => {
      phrases.setSaved(text, false)
      srs.remove('phrase', text)
    },
    phraseMeaning: (text) => phrases.meaning(text),
    enrichPhrases: (texts) => phrases.enrich(texts, gemini()),
    suggestRepliesOffline: (conversation) => suggestRepliesOffline(conversation, phrases, analyzer),
    suggestReplies: (conversation) => suggestReplies(conversation, phrases, analyzer, gemini()),

    flush: () => storage.flush(),
  }
}
