import { Analyzer } from './analyzer'
import type { AnnotatedToken, SyllableReading } from './annotate'
import { completeSentencesEnd, decideSpotlight, splitConversations, UNDERSTANDING_WINDOW_DAYS, type ReadingStage, type Spotlight, type SpotlightDecision, type SpotlightFacts } from './calm'
import { alignFinal, chunkFinal, chunkIndexAt, TranslationAligner, type ChunkEnd, type ChunkRange } from './chunks'
import { CurrentConversation, SpotlightHistory, StageStore } from './conversation'
import type { Dictionary } from './dict/dictionary'
import type { GeminiOptions } from './gemini'
import { HeldLines, Knowledge, PARTICIPATION_WINDOW_MS, SaidCredits, type KnownSource, type SaidCredit, type WordState, type WordStateListener } from './knowledge'
import { finishedChunk, LiveLine, type Chunk, type LineMarks, type LineSnapshot, type TurnSide, type WordView } from './live'
import { toSimplified } from './hant'
import { ConversationLog, type Language, type LoggedChunk, type LoggedSpotlight, type RemovedLines, type RemovedListener, type Utterance, type UtterancePatch } from './log'
import { PhraseBank, type KnownPhraseMeaning, type PhraseEntry, type PhraseMeaning, type Reply } from './phrases'
import { AckDetector } from './ack'
import { RecentSaid } from './readback'
import { refineLines } from './refine'
import { OWNER_SPEAKER, suggestReplies, suggestRepliesOffline, type ConversationLine } from './replies'
import { meaningInSentence, type MeaningSource } from './sense'
import { cardId, KNOWN_STABILITY_DAYS, ReviewScheduler, type DailySummary, type NextReview, type ReviewCard, type ReviewRating, type ReviewSchedulerOptions } from './srs'
import { WriteBehindStorage, type KeyValueStorage, type Scheduler } from './storage'
import { plainLetters } from './search'
import { dayKey } from './time'

/** How a live line is fed and whose turn it is. */
export interface LiveLineCreateOptions {
  readonly said?: Language
  readonly side?: TurnSide
}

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
  /** The owner's HSK level (Settings' seed level). Read at each spotlight decision. Default 0. */
  readonly hskLevel?: () => number
  /**
   * Speaker recognition knows the owner's voice, so the owner's Chinese is logged as theirs. Only then does the
   * participation rule apply: before it, the owner's Chinese is logged as a roommate's, and a talk held all in
   * Chinese would look like one the owner took no part in. Read at each line. Default: never.
   */
  readonly ownerKnown?: () => boolean
}

/** A turn the spotlight is asked about: its text so far, and the live line showing it when there is one. */
export interface SpotlightTurn {
  readonly id: string
  readonly speaker: string
  /** The turn's Chinese so far. Only complete sentences are considered until `final`. */
  readonly text: string
  readonly final?: boolean
  readonly line?: LiveLine
}

/** The spotlight word's gloss line: the word, how it sounds here, and what it means in this sentence. */
export interface Gloss {
  readonly word: string
  readonly start: number
  readonly end: number
  readonly chunk: number
  readonly pinyin: string
  readonly respelling: string
  readonly readings: readonly SyllableReading[]
  readonly meaning: string
  readonly meaningSource: MeaningSource
}

/** A line a held or tapped word is in. `id` is the turn id; for a logged line the stored translation and meanings are used. */
export interface LineRef {
  readonly id?: string
  /** The line's Chinese. */
  readonly text: string
  /** The line's English (defaults to the logged line's). */
  readonly translation?: string
  /** The words as the screen shows them (a live line's snapshot), so offsets match exactly. */
  readonly words?: readonly AnnotatedToken[]
}

/** Everything the hold band and the word sheet need about one word in one line. */
export interface WordInLine {
  readonly word: string
  readonly start: number
  readonly end: number
  readonly kind: AnnotatedToken['kind']
  /** null for particles, numbers, Latin, punctuation. */
  readonly state: WordState | null
  readonly learnable: boolean
  readonly particle: boolean
  /** Per syllable, spoken in this sentence: pinyin, respelling, tone. */
  readonly readings: readonly SyllableReading[]
  readonly pinyin: string
  readonly respelling: string
  /** Meaning in this sentence, one line. */
  readonly meaning: string
  readonly meaningSource: MeaningSource
  /** In the review deck (or a saved phrase). */
  readonly saved: boolean
  /** Lines the word was heard in, and the latest one other than this line ("Heard from Speaker 2, today"). */
  readonly heard: { readonly count: number; readonly last: { readonly utteranceId: string; readonly time: number; readonly speaker: string } | null }
}

/** How much of what is said at home the owner understands. */
export interface Understanding {
  /** Share (0–1) of the running words in roommates' speech over the window that are known or practising. */
  readonly share: number
  /** Running learnable words counted. */
  readonly words: number
  /** 'beginner': English leads; 'reading': Chinese leads. Hysteresis 80% in / 70% out, and fixed for a conversation once it starts. */
  readonly stage: ReadingStage
  /** Window start (epoch ms). */
  readonly since: number
}

/** A logged line as History draws it: words with their marks, and chunks with their English. */
export interface LineView {
  readonly id: string
  readonly words: readonly WordView[]
  readonly chunks: readonly Chunk[]
}

/** A logged line's chunk before its words are known. */
interface ChunkDraft {
  readonly start: number
  readonly end: number
  readonly endsWith: ChunkEnd
  readonly english: string
  readonly joined: boolean
  readonly said: Language
  readonly chinese?: string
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
  /** Each reading with citation pinyin and respelling, e.g. xíng / shing. */
  readonly readings: readonly { readonly pinyin: string; readonly respelling: string; readonly senses: readonly string[] }[]
  readonly gloss: string
  readonly hsk: number
  readonly heardCount: number
  readonly inDictionary: boolean
  /** Why it is known: 'owner' (marked), 'hsk' (seeded), 'review' (the scheduler), or null. */
  readonly knownSource: KnownSource
  /** When the owner last said it in their own speech (epoch ms): the word sheet's "You said it, 9:42 PM". null when never. */
  readonly saidAt: number | null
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
  /**
   * A turn that is still arriving; feed it partials, then pass it to `finalizeUtterance`. Pass the turn id when known.
   * `said: 'en'` makes `updateEnglish()` what was said and `update()` ZH's Chinese (the owner's English turn);
   * `side` fixes whose turn it is (speaker recognition), otherwise the first chunk's language decides.
   */
  createLiveLine(id?: string, options?: LiveLineCreateOptions): LiveLine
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
  /**
   * Undoes seeding for HSK levels the owner no longer wants (Settings lowered
   * their level): only seeded words lose their state; words the owner marked
   * known keep it. Returns how many words changed.
   */
  unseedFromHsk(options: { levels: readonly number[] }): number
  onWordStateChange(listener: WordStateListener): () => void

  readonly log: ConversationLog
  /**
   * Words heard in the logged lines whose pinyin is the query, ignoring tones,
   * spaces and case ("jiaozi", "jiǎo zi", "jiao3 zi5" → 饺子; ü as v or u:).
   * Most heard first. For History's search by word: list the lines with `log.byWord`.
   */
  heardWordsBySound(pinyin: string): string[]

  dueCards(options?: { limit?: number; newLimit?: number }): ReviewCard[]
  review(cardId: string, rating: ReviewRating): ReviewCard
  /** When the next card comes due after now, and how many cards are due that day (a new word has two). null with nothing scheduled. */
  nextReview(): NextReview | null
  summary(): LearningSummary

  topPhrases(limit?: number): PhraseEntry[]
  /**
   * Saves a phrase to the phrase bank and the review deck. Pass `meaning` when
   * the caller already has it (a search translation): it is stored, and no
   * Gemini request is needed.
   */
  savePhrase(text: string, meaning?: KnownPhraseMeaning): void
  unsavePhrase(text: string): void
  /** True when the phrase is saved in the phrase bank (or has phrase review cards). Durable. */
  isPhraseSaved(text: string): boolean
  /** Saved phrases, most recently saved first. Durable. */
  savedPhrases(): PhraseEntry[]
  /** Forgets a phrase: its counts, meaning, saved flag and review cards. The logged lines stay. */
  deletePhrase(text: string): void
  /** True when the text has word or phrase review cards, or is a saved phrase, whatever its knowledge state. */
  isSaved(text: string): boolean
  phraseMeaning(text: string): PhraseMeaning
  /** Asks Gemini about phrases (after a conversation); falls back to dictionary meanings. */
  enrichPhrases(texts: readonly string[]): Promise<PhraseMeaning[]>
  suggestRepliesOffline(lines: readonly ConversationLine[]): Reply[]
  suggestReplies(lines: readonly ConversationLine[]): Promise<Reply[]>

  /** Writes pending changes to storage now (call when the app goes to the background). */
  flush(): void

  // Calm transcript (docs/learning-core.md, "Calm transcript")

  /**
   * The turn's spotlight word, or null. Call at each sentence end and when the
   * turn is final; once a word is chosen for a turn id it never changes, and
   * `finalizeUtterance` stores it with the line. Sets the live line's word flag.
   */
  spotlight(turn: SpotlightTurn): Spotlight | null
  /** The same decision with every rejected word and why, without choosing anything. For tuning. */
  explainSpotlight(turn: SpotlightTurn): SpotlightDecision
  /** The gloss of a logged roommate turn's spotlight, for the pause. Its meaning is fixed the first time it is read with a translation. */
  turnGloss(id: string): Gloss | null
  /** One word of a line (held or tapped): state, sound, meaning here, saved, where heard. Cheap enough to call on every finger move. */
  wordInLine(line: LineRef, start: number): WordInLine | undefined
  /** Share of recent speech the owner understands, with the reading stage. */
  understanding(): Understanding
  /** History's lines with spotlight, dots and chunks. Pass utterances oldest first (a conversation, or a day). */
  viewConversation(lines: readonly Utterance[]): LineView[]
  /**
   * Asks Gemini, in the background, for each word's meaning in its sentence and
   * the English per chunk, and stores them with the lines. Default: lines
   * logged since the last call. Resolves to the number of lines updated; never rejects.
   */
  refineLines(ids?: readonly string[]): Promise<number>
  /**
   * Acknowledgements (calm-transcript 11.11): feed it every utterance update with its voice-activity span, and the
   * live line of each turn; it says per utterance whether it is a turn, an acknowledgement (placed in the
   * turn-holder's line as `chunk.ack`) or still pending. See docs/learning-core.md, "Acknowledgements".
   */
  readonly acks: AckDetector
}

interface TimedId {
  readonly time: number
  readonly id: string
}

/**
 * The log as the core uses it: it tells the core when a logged line changes after the fact (its speaker, when speaker
 * recognition decided late or the owner said "This is me", or its reactions), and finds the lines around a time
 * without reading a whole day per line (`near`).
 */
class CoreLog extends ConversationLog {
  private readonly onChanged: (before: Utterance, after: Utterance) => void
  /** Per day read so far: its lines' start times and ids, in time order. */
  private readonly timeline = new Map<string, TimedId[]>()

  constructor(storage: KeyValueStorage, onRemoved: RemovedListener, onChanged: (before: Utterance, after: Utterance) => void) {
    super(storage, onRemoved)
    this.onChanged = onChanged
  }

  override add(utterance: Utterance): boolean {
    if (!super.add(utterance)) return false
    const day = this.timeline.get(dayKey(utterance.time))
    if (day !== undefined) {
      // Lines are logged in about the order they started: the place is found from the end.
      let at = day.length
      while (at > 0 && day[at - 1]!.time > utterance.time) at--
      day.splice(at, 0, { time: utterance.time, id: utterance.id })
    }
    return true
  }

  override update(id: string, patch: UtterancePatch): Utterance | undefined {
    const before = this.get(id)
    const after = super.update(id, patch)
    if (before !== undefined && after !== undefined) this.onChanged(before, after)
    return after
  }

  override remove(ids: Iterable<string>): RemovedLines {
    // Rare: read the days again when next asked.
    this.timeline.clear()
    return super.remove(ids)
  }

  /** Lines that started within `window` ms of `time`, either side. */
  near(time: number, window: number): Utterance[] {
    const out: Utterance[] = []
    for (const key of new Set([dayKey(time - window), dayKey(time + window)])) {
      let day = this.timeline.get(key)
      if (day === undefined) {
        day = this.byDay(key)
          .map((utterance) => ({ time: utterance.time, id: utterance.id }))
          .sort((a, b) => a.time - b.time)
        this.timeline.set(key, day)
      }
      let low = 0
      let high = day.length
      while (low < high) {
        const mid = (low + high) >> 1
        if (day[mid]!.time < time - window) low = mid + 1
        else high = mid
      }
      for (let i = low; i < day.length && day[i]!.time <= time + window; i++) {
        const utterance = this.get(day[i]!.id)
        if (utterance !== undefined) out.push(utterance)
      }
    }
    return out
  }
}

const HAN = /\p{Script=Han}/u
/** `ReviewScheduler.snapshot` of a word with no review cards. */
const NO_CARDS = '{}'

export function createLearningCore(options: LearningCoreOptions): LearningCore {
  const now = options.now ?? (() => Date.now())
  const storage = new WriteBehindStorage(options.storage, options.writeScheduler)
  const analyzer = new Analyzer(options.dictionary)
  const knowledge = new Knowledge(storage)
  const spotlights = new SpotlightHistory(storage)
  const stages = new StageStore(storage)
  const held = new HeldLines(storage)
  const credits = new SaidCredits(storage)
  const log = new CoreLog(storage, (removed) => {
    spotlights.forget(removed)
    conversation.invalidate()
    understandingCache = null
    for (const utterance of removed) pendingRefine.delete(utterance.id)
    // Deleted lines take back what they gave: heard counts (a line still held gave none), "said" times and phrase counts.
    const spoken = removed.filter((utterance) => utterance.language === 'zh')
    const counts = new Map<string, number>()
    for (const utterance of spoken) {
      if (held.has(utterance.id)) continue
      for (const word of new Set(utterance.words.map((item) => item.word))) counts.set(word, (counts.get(word) ?? 0) + 1)
    }
    for (const utterance of removed) held.delete(utterance.id)
    knowledge.forgetHeard(counts, heardTimes)
    const ownWords = removed.filter(isOwners).flatMap(saidWords)
    if (ownWords.length > 0) knowledge.forgetSaid(ownWords, saidTimes)
    for (const utterance of removed) {
      settleCredits(utterance, false)
      credits.delete(utterance.id)
    }
    // The owner's lines and reactions deleted: the talk they released is reconsidered.
    for (const time of new Set(removed.filter((utterance) => isOwners(utterance) || ownerReacted(utterance)).map((utterance) => utterance.time))) reconsider(time)
    phrases.forgetUtterances(spoken, (id) => log.get(id)?.time)
    heardBySound = null
    // Deleting is the owner's privacy action: write it now and compact, never wait for the next tick.
    storage.compact()
  }, (before, after) => {
    if (before.speaker !== after.speaker) {
      if (isOwners(after)) {
        // Misheard as someone else, then corrected: the owner said it, and took part in the talk around it.
        if (held.counted(after.id)) held.delete(after.id)
        said(after)
        release(after.time)
      } else if (isOwners(before)) {
        // Corrected away from the owner: their credit and "said" time go, and the talk it released is reconsidered,
        // this line too (a roommate's line now, counted only with the owner near it).
        settleCredits(after, false)
        knowledge.forgetSaid(saidWords(before), saidTimes)
        if (after.language === 'zh' && ruleOn()) held.markCounted(after.id)
        reconsider(after.time)
      }
    }
    if (!ownerReacted(before) && ownerReacted(after)) release(after.time)
    else if (ownerReacted(before) && !ownerReacted(after)) reconsider(after.time)
  })
  const srs = new ReviewScheduler(storage, options.srs)
  const phrases = new PhraseBank(storage, analyzer, knowledge, (id) => log.get(id))
  const lines = new Set<LiveLine>()
  const gemini = (): GeminiOptions => ({ ...options.gemini, apiKey: options.gemini?.apiKey?.() })

  // Participation (calm transcript 11.9) and "You said it" (11.6). See docs/learning-core.md, "Participation" and "You said it".
  const isOwners = (utterance: Utterance) => utterance.speaker === OWNER_SPEAKER
  /** The participation rule is on: speaker recognition knows the owner. */
  const ruleOn = () => options.ownerKnown?.() === true
  /**
   * A reaction recorded on the line is the owner's: by the speaker the live feed recorded for it (its `loggedSpeaker`:
   * speaker recognition's voice when sure, else the owner's side); a reaction recorded without one (builds before
   * 2026-12-16) by language, English being the owner's.
   */
  const ownerReacted = (utterance: Utterance) =>
    utterance.acks?.some((ack) => (ack.speaker === undefined ? ack.language === 'en' : ack.speaker === OWNER_SPEAKER)) ?? false
  /** Logged lines that started within the participation window of `time`, either side. */
  const linesNear = (time: number): Utterance[] => log.near(time, PARTICIPATION_WINDOW_MS)
  /** An owner line or an owner reaction, other than the line itself, within the window of it. */
  const ownerNear = (utterance: Utterance) => linesNear(utterance.time).some((other) => other.id !== utterance.id && (isOwners(other) || ownerReacted(other)))
  const countHeard = (utterance: Utterance) => knowledge.recordHeard(utterance.words.map((item) => item.word), utterance.time)
  /** Times of the logged lines with the word that gave it a hearing (not held back). */
  const heardTimes = (word: string): number[] => log.byWord(word).flatMap((utterance) => (held.has(utterance.id) ? [] : [utterance.time]))
  /** The owner took part at `time`: the held lines near it count now. */
  const release = (time: number) => {
    for (const utterance of linesNear(time)) {
      if (!held.has(utterance.id)) continue
      if (isOwners(utterance)) held.delete(utterance.id)
      else held.markCounted(utterance.id)
      countHeard(utterance)
    }
  }
  /**
   * The owner's line or reaction at `time` was taken back (corrected to someone else, deleted): each line near it that
   * was counted because the owner was near, and has no other owner line or reaction near it now, is held again and gives
   * its hearing back. It is counted again if the owner turns up near it later.
   */
  const reconsider = (time: number) => {
    if (!ruleOn()) return
    for (const utterance of linesNear(time)) {
      if (!held.counted(utterance.id) || isOwners(utterance) || ownerNear(utterance)) continue
      held.add(utterance.id)
      knowledge.forgetHeard(new Map(Array.from(new Set(utterance.words.map((item) => item.word)), (word) => [word, 1])), heardTimes)
    }
  }
  /** The Chinese words of an owner's line: a Chinese line's words, or the Chinese words inside their English (11.4). */
  const saidWords = (utterance: Utterance): string[] => {
    if (utterance.language === 'zh') return utterance.words.map((item) => item.word)
    if (!HAN.test(utterance.text)) return []
    return analyzer
      .split(utterance.text)
      .filter((token) => token.learnable)
      .map((token) => token.text)
  }
  /** Times of the owner's logged lines with the word in their Chinese. */
  const saidTimes = (word: string): number[] =>
    log.bySpeaker(OWNER_SPEAKER).flatMap((utterance) => (utterance.text.includes(word) && saidWords(utterance).includes(word) ? [utterance.time] : []))
  /** The listen card's stability decides `known`, after anything moved the word's cards. */
  const syncKnown = (word: string) => {
    const listen = srs.get(cardId('word', 'listen', word))
    if (listen !== undefined) knowledge.setScheduledKnown(word, listen.stability >= KNOWN_STABILITY_DAYS)
  }
  /**
   * Brings one line's "You said it" credits in line with whether it is the owner's. Each word of a line is credited once
   * (a successful recall, `srs.recall`), and the cards before and after are kept with the line. When the line stops
   * being the owner's, its credit is taken out (the cards before it are put back) only if the cards are still exactly
   * as the credit left them; otherwise something later (a review, another line's credit, a reset) is built on it and
   * the cards keep the later state. When it is the owner's again, the same credit is put back if the cards are still as
   * it found them, else one new credit is given. So a line's credit is in the cards at most once at any time.
   */
  const settleCredits = (utterance: Utterance, owned: boolean) => {
    const record = credits.get(utterance.id)
    if (record === undefined && !owned) return
    const next: Record<string, SaidCredit> = { ...record }
    let changed = record === undefined
    for (const word of owned ? new Set(saidWords(utterance)) : Object.keys(next)) {
      const credit = next[word]
      if (credit === null || (credit !== undefined && credit.in === owned)) continue
      const cards = srs.snapshot('word', word)
      if (!owned) {
        // Changed since by something else: the later state stays.
        if (cards !== credit!.a) continue
        srs.restore('word', word, credit!.b)
        next[word] = { ...credit!, in: false }
      } else if (credit === undefined && cards === NO_CARDS) {
        // Not in the deck: nothing to move, now or later.
        next[word] = null
      } else if (credit !== undefined && cards === credit.b) {
        srs.restore('word', word, credit.a)
        next[word] = { ...credit, in: true }
      } else {
        srs.recall('word', word, now())
        next[word] = { in: true, b: cards, a: srs.snapshot('word', word) }
      }
      changed = true
      syncKnown(word)
    }
    if (changed) credits.set(utterance.id, next)
  }
  /** "You said it": each word is a successful recall in the review deck (its next review moves out), and remembers when. */
  const said = (utterance: Utterance) => {
    const words = new Set(saidWords(utterance))
    if (words.size === 0) return
    settleCredits(utterance, true)
    knowledge.recordSaid(words, utterance.time)
  }

  knowledge.subscribe((changes) => {
    understandingCache = null
    const changed = new Set(changes.map((change) => change.word))
    for (const line of lines) line.refreshStates(changed)
  })

  /** Learnable Chinese words a logged line showed. */
  const chineseWordsOf = (utterance: Utterance): string[] =>
    utterance.language === 'zh' ? utterance.words.map((item) => item.word) : analyzer.split(utterance.translation).filter((token) => token.learnable).map((token) => token.text)
  const conversation = new CurrentConversation(log, chineseWordsOf)
  const marks: LineMarks = { isFirstAppearance: (word, lineId) => conversation.isFirstAppearance(word, lineId, now()) }
  /** Spotlights chosen for turns not yet logged. */
  const locks = new Map<string, Spotlight>()
  const pendingRefine = new Set<string>()
  let understandingCache: Understanding | null = null

  const facts = (time: number): SpotlightFacts => ({
    dictionary: options.dictionary,
    state: (word) => knowledge.getState(word),
    heardBefore: (word) => knowledge.getRecord(word)?.heardCount ?? 0,
    spotlit: (word) => spotlights.get(word),
    now: time,
    level: options.hskLevel?.() ?? 0,
    turnsSinceSpotlight: conversation.turnsSinceSpotlight(time),
  })

  /** The words and chunks of a turn: the live line's when it shows this text, else a fresh split. */
  const turnParts = (text: string, line: LiveLine | undefined): { tokens: readonly AnnotatedToken[]; ranges: readonly ChunkRange[] } => {
    const snapshot = line?.getSnapshot()
    if (snapshot !== undefined && snapshot.text === text && line!.feeds === 'zh') {
      // Only what was said in Chinese: never an embedded word of an English chunk, never Ting's own Chinese (11.5).
      const said = snapshot.chunks.every((chunk) => chunk.said === 'zh') ? snapshot.words : snapshot.words.filter((word) => snapshot.chunks[word.chunk]?.said !== 'en')
      return { tokens: said, ranges: snapshot.chunks }
    }
    const tokens = analyzer.split(text)
    return { tokens, ranges: chunkFinal(text, tokens) }
  }

  const decide = (turn: SpotlightTurn, time: number): SpotlightDecision => {
    const cut = turn.final === true ? turn.text.length : completeSentencesEnd(turn.text)
    if (cut === 0) return { spotlight: null, none: 'no-candidate', rejected: [] }
    const { tokens, ranges } = turnParts(turn.text, turn.line)
    return decideSpotlight(
      tokens.filter((token) => token.end <= cut),
      facts(time),
      (start) => chunkIndexAt(ranges, start),
    )
  }

  const toLogged = (chunks: readonly Chunk[]): LoggedChunk[] =>
    chunks.map((chunk) => {
      const chinese = chunk.lead.language === 'zh' ? chunk.lead : chunk.secondary
      return {
        start: chunk.start,
        end: chunk.end,
        english: chunk.englishPartial.length === 0 ? chunk.english : `${chunk.english} ${chunk.englishPartial}`.trim(),
        joined: chunk.joined,
        // A chunk said in English inside a Chinese line: its Chinese is ZH's, which the line's text does not hold.
        ...(chunk.said === 'en' && chinese.stream === 'zh' ? { said: 'en' as const, chinese: `${chinese.text}${chinese.partial}` } : {}),
      }
    })

  /** A logged line's side: the owner's own lines, else by language (what the engine can tell today, 11.2). */
  const sideOf = (utterance: Utterance): TurnSide => (utterance.speaker === OWNER_SPEAKER || utterance.language === 'en' ? 'owner' : 'roommate')

  /**
   * Chunks of a logged line, before their words: the stored ranges with the
   * English re-aligned when the stored English no longer matches the
   * translation. Ranges are offsets into the line's Chinese.
   */
  const chunkDrafts = (utterance: Utterance, chinese: string, tokens: readonly AnnotatedToken[]): ChunkDraft[] => {
    const english = utterance.language === 'zh' ? utterance.translation : utterance.text
    const stored = utterance.chunks
    const norm = (text: string) => text.replace(/\s+/g, ' ').trim()
    if (stored !== undefined && stored.length > 0 && stored[stored.length - 1]!.end === chinese.length) {
      const storedMatches = norm(stored.map((chunk) => chunk.english).join(' ')) === norm(english)
      const ranges: ChunkRange[] = stored.map((chunk) => ({ start: chunk.start, end: chunk.end, endsWith: 'final' }))
      const aligned = storedMatches ? stored : alignFinal(chinese, ranges, english)
      return stored.map((chunk, index) => ({
        start: chunk.start,
        end: chunk.end,
        endsWith: 'final',
        english: aligned[index]?.english ?? '',
        joined: aligned[index]?.joined ?? false,
        said: chunk.said ?? utterance.language,
        ...(chunk.chinese === undefined ? {} : { chinese: chunk.chinese }),
      }))
    }
    if (utterance.language === 'en' && english.length > 0) {
      // The owner's English is what was said: chunk it, and place the Chinese over each chunk (10.17).
      const saidTokens = analyzer.split(english)
      const ranges = chunkFinal(english, saidTokens, 'en')
      const aligner = new TranslationAligner('zh')
      const ends = new Set(tokens.map((token) => token.end))
      aligner.update(english, ranges, chinese, true, true, { wordEnds: (offset) => ends.has(offset) })
      return ranges.map((range, index) => {
        const span = aligner.spanOf(index)
        return { start: span.start, end: span.end, endsWith: range.endsWith, english: english.slice(range.start, range.end).trim(), joined: false, said: 'en' as const }
      })
    }
    const ranges = chunkFinal(chinese, tokens)
    const aligned = alignFinal(chinese, ranges, english)
    return ranges.map((range, index) => ({ start: range.start, end: range.end, endsWith: range.endsWith, english: aligned[index]?.english ?? '', joined: aligned[index]?.joined ?? false, said: 'zh' as const }))
  }

  /** History's chunks for a logged line, with both lines by side. */
  const chunksOf = (utterance: Utterance, chinese: string, drafts: readonly ChunkDraft[], words: readonly WordView[]): Chunk[] =>
    drafts.map((draft, index) =>
      finishedChunk({
        index,
        side: sideOf(utterance),
        said: draft.said,
        start: draft.start,
        end: draft.end,
        endsWith: draft.endsWith,
        english: draft.english,
        joined: draft.joined,
        chinese: draft.chinese ?? chinese.slice(draft.start, draft.end),
        words: draft.chinese !== undefined ? withStates(analyzer.split(draft.chinese)) : words.filter((word) => word.chunk === index),
      }),
    )

  /** Split + per-word meanings of a line, cached for the last few lines (a finger slides along one). */
  const lineCache = new Map<string, { tokens: readonly AnnotatedToken[]; meanings: (ReturnType<typeof meaningInSentence> | undefined)[] }>()
  const analyse = (text: string, english: string, words: readonly AnnotatedToken[] | undefined, refined: Readonly<Record<string, string>> | undefined) => {
    const key = `${text}\u0000${english}\u0000${refined === undefined ? 0 : Object.keys(refined).length}`
    let hit = lineCache.get(key)
    if (hit === undefined || (words !== undefined && hit.tokens !== words)) {
      hit = { tokens: words ?? analyzer.split(text), meanings: [] }
      if (lineCache.size >= 8) lineCache.delete(lineCache.keys().next().value as string)
      lineCache.set(key, hit)
    }
    return hit
  }
  const meaningAt = (entry: ReturnType<typeof analyse>, index: number, english: string, refined: Readonly<Record<string, string>> | undefined) => {
    const token = entry.tokens[index]!
    const fromGemini = refined?.[String(token.start)]
    if (fromGemini !== undefined) return { meaning: fromGemini, source: 'gemini' as const }
    let meaning = entry.meanings[index]
    if (meaning === undefined) {
      meaning = meaningInSentence(options.dictionary, entry.tokens, index, english)
      entry.meanings[index] = meaning
    }
    return meaning
  }

  /** Toneless pinyin → heard words. Built on first use, kept current as lines arrive, rebuilt after a deletion. */
  let heardBySound: Map<string, Set<string>> | null = null
  const tonelessKey = (pinyin: string) => plainLetters(pinyin.replace(/u:/gi, 'v'))
  const indexBySound = (index: Map<string, Set<string>>, word: string) => {
    const id = options.dictionary.idOf(word)
    if (id < 0) return
    for (const reading of options.dictionary.numberedReadings(id)) {
      const key = tonelessKey(reading)
      const words = index.get(key)
      if (words === undefined) index.set(key, new Set([word]))
      else words.add(word)
    }
  }
  const heardWordsBySound = (pinyin: string): string[] => {
    const key = tonelessKey(pinyin)
    if (key.length === 0) return []
    if (heardBySound === null) {
      heardBySound = new Map()
      for (const word of log.words()) indexBySound(heardBySound, word)
    }
    const heardCount = (word: string) => knowledge.getRecord(word)?.heardCount ?? 0
    return Array.from(heardBySound.get(key) ?? []).sort((a, b) => heardCount(b) - heardCount(a))
  }

  const isPhraseSaved = (text: string) => phrases.isSaved(text) || srs.cardsFor('phrase', text).length > 0

  const withStates = (tokens: readonly AnnotatedToken[]): WordView[] =>
    tokens.map((token) => ({ ...token, state: token.learnable ? knowledge.getState(token.text) : null, spotlight: false, dots: false, chunk: 0 }))

  // What was said lately, by anyone: a translation that reads it back in the same language is not a translation.
  const recent = new RecentSaid()
  // Set once the engine sends reaction events: lines then wait for a decision about a short run of the other language.
  const runs = { seen: false }
  const acks = new AckDetector({ gemini, storage, heard: recent, runs })

  return {
    acks,
    dictionary: options.dictionary,
    split: (text) => analyzer.split(text),
    view: (text) => withStates(analyzer.split(text)),
    createLiveLine: (id, create) => {
      const line = new LiveLine(analyzer, knowledge, (disposed) => lines.delete(disposed), {
        ...(id === undefined ? {} : { id }),
        ...(create?.said === undefined ? {} : { said: create.said }),
        ...(create?.side === undefined ? {} : { side: create.side }),
        marks,
        now,
        recent,
        runs,
      })
      lines.add(line)
      return line
    },
    finalizeUtterance: (raw) => {
      if (log.has(raw.id)) return undefined
      // The engine sometimes returns Traditional characters: the log keeps Simplified, as the screen showed.
      // The translation as the line kept it (read-back of the speaker's own words dropped), when the line has it.
      const kept = raw.line?.translationText(raw.language === 'zh' ? 'en' : 'zh')
      const translation = kept !== undefined && kept.length > 0 ? kept : raw.translation
      const input = { ...raw, text: raw.language === 'zh' ? toSimplified(raw.text) : raw.text, ...(translation === undefined ? {} : { translation: raw.language === 'en' ? toSimplified(translation) : translation }) }
      let tokens: readonly AnnotatedToken[] = []
      let ranges: readonly ChunkRange[] = []
      let chunks: LoggedChunk[] | undefined
      const line = input.line
      if (input.language === 'zh') {
        const snapshot: LineSnapshot | undefined = line?.feeds === 'zh' ? line.updateSaid(input.text, { final: true }) : undefined
        tokens = snapshot?.words ?? analyzer.split(input.text)
        if (snapshot !== undefined) {
          ranges = snapshot.chunks
          chunks = toLogged(snapshot.chunks)
        } else {
          ranges = chunkFinal(input.text, tokens)
          const aligned = alignFinal(input.text, ranges, input.translation ?? '')
          chunks = ranges.map((range, k) => ({ start: range.start, end: range.end, english: aligned[k]!.english, joined: aligned[k]!.joined }))
        }
      } else if (line !== undefined) {
        chunks = toLogged(line.getSnapshot().chunks)
      }
      const roommate = input.language === 'zh' && input.speaker !== OWNER_SPEAKER
      let spotlight: LoggedSpotlight | null | undefined
      if (roommate) {
        spotlight = locks.get(input.id) ?? decideSpotlight(tokens, facts(input.time), (start) => chunkIndexAt(ranges, start)).spotlight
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
        ...(spotlight === undefined ? {} : { spotlight }),
        ...(chunks === undefined ? {} : { chunks }),
      }
      log.add(utterance)
      locks.delete(input.id)
      const shown = input.language === 'zh' ? learnable.map((token) => token.text) : (line?.getSnapshot().words ?? []).filter((token) => token.learnable).map((token) => token.text)
      conversation.addLine(input.id, input.time, shown, roommate ? { spotlit: spotlight !== null && spotlight !== undefined } : null)
      if (spotlight) spotlights.add(spotlight.word, input.id, input.time)
      if (line !== undefined) {
        line.bind(input.id)
        if (spotlight) line.setSpotlight(spotlight)
        const store = () => {
          const snapshot = line.getSnapshot()
          log.update(input.id, { chunks: toLogged(snapshot.chunks) })
          // The owner's Chinese arrives after their English: its words count as shown once it is complete.
          if (input.language === 'en') conversation.addLine(input.id, input.time, snapshot.words.filter((token) => token.learnable).map((token) => token.text), null)
        }
        if (line.settled) store()
        else {
          const stop = line.onSettled(() => {
            stop()
            if (log.has(input.id)) store()
          })
        }
      }
      pendingRefine.add(input.id)
      understandingCache = null
      if (heardBySound !== null) for (const token of learnable) indexBySound(heardBySound, token.text)
      if (input.language === 'zh') {
        phrases.recordUtterance(input.id, input.time, tokens)
        // Participation (11.9): speech with no owner line or reaction near it is held back from "heard" until one comes.
        if (isOwners(utterance) || !ruleOn()) countHeard(utterance)
        else if (ownerNear(utterance)) {
          countHeard(utterance)
          held.markCounted(input.id)
        } else held.add(input.id)
      }
      if (isOwners(utterance)) {
        said(utterance)
        release(input.time)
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
        knownSource: knowledge.getRecord(word)?.knownSource ?? null,
        saidAt: knowledge.getRecord(word)?.saidAt ?? null,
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
    unseedFromHsk: (unseed) => knowledge.unseedFromHsk(options.dictionary, unseed),
    onWordStateChange: (listener) => knowledge.subscribe(listener),

    log,
    heardWordsBySound,

    dueCards: (due) => srs.due(now(), due),
    review: (id, rating) => {
      const card = srs.review(id, rating, now())
      if (card.kind === 'word' && card.direction === 'listen') knowledge.setScheduledKnown(card.text, card.stability >= KNOWN_STABILITY_DAYS)
      return card
    },
    nextReview: () => srs.next(now()),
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
    savePhrase: (text, meaning) => {
      phrases.setSaved(text, true, now())
      if (meaning !== undefined) phrases.storeMeaning(text, meaning)
      srs.add('phrase', text, now())
    },
    unsavePhrase: (text) => {
      phrases.setSaved(text, false)
      srs.remove('phrase', text)
    },
    isPhraseSaved,
    savedPhrases: () => phrases.saved(),
    deletePhrase: (text) => {
      phrases.delete(text)
      srs.remove('phrase', text)
    },
    isSaved: (text) => srs.cardsFor('word', text).length > 0 || isPhraseSaved(text),
    phraseMeaning: (text) => phrases.meaning(text),
    enrichPhrases: (texts) => phrases.enrich(texts, gemini()),
    suggestRepliesOffline: (conversation) => suggestRepliesOffline(conversation, phrases, analyzer),
    suggestReplies: (conversation) => suggestReplies(conversation, phrases, analyzer, gemini()),

    flush: () => storage.flush(),

    spotlight: (turn) => {
      if (turn.speaker === OWNER_SPEAKER) return null
      const logged = log.get(turn.id)
      if (logged?.spotlight !== undefined) {
        if (logged.spotlight !== null) turn.line?.setSpotlight(logged.spotlight)
        return logged.spotlight
      }
      const locked = locks.get(turn.id)
      if (locked !== undefined) {
        turn.line?.setSpotlight(locked)
        return locked
      }
      const { spotlight } = decide(turn, now())
      if (spotlight === null) return null
      if (locks.size > 64) locks.delete(locks.keys().next().value as string)
      locks.set(turn.id, spotlight)
      turn.line?.setSpotlight(spotlight)
      return spotlight
    },
    explainSpotlight: (turn) => decide(turn, now()),

    turnGloss: (id) => {
      const utterance = log.get(id)
      const spotlight = utterance?.spotlight
      if (utterance === undefined || spotlight === undefined || spotlight === null) return null
      const entry = analyse(utterance.text, utterance.translation, undefined, utterance.meanings)
      const index = entry.tokens.findIndex((token) => token.start === spotlight.start && token.text === spotlight.word)
      if (index < 0) return null
      const token = entry.tokens[index]!
      let meaning: string
      let meaningSource: MeaningSource
      if (spotlight.meaning !== undefined) {
        meaning = spotlight.meaning
        meaningSource = utterance.meanings?.[String(spotlight.start)] === meaning ? 'gemini' : 'translation'
      } else {
        const found = meaningAt(entry, index, utterance.translation, utterance.meanings)
        meaning = found.meaning
        meaningSource = found.source
        // Fixed once shown with a translation, so the gloss never changes under the owner (History shows it as it appeared).
        if (utterance.translation.length > 0) log.update(id, { spotlight: { ...spotlight, meaning } })
      }
      return { word: token.text, start: token.start, end: token.end, chunk: spotlight.chunk, pinyin: token.pinyin, respelling: token.respelling, readings: token.readings, meaning, meaningSource }
    },

    wordInLine: (ref, start) => {
      const logged = ref.id === undefined ? undefined : log.get(ref.id)
      const english = ref.translation ?? (logged === undefined ? '' : logged.language === 'zh' ? logged.translation : logged.text)
      const entry = analyse(ref.text, english, ref.words, logged?.meanings)
      const tokens = entry.tokens
      let index = -1
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i]!.start <= start && start < tokens[i]!.end) {
          index = i
          break
        }
      }
      if (index < 0) return undefined
      const token = tokens[index]!
      const { meaning, source } = meaningAt(entry, index, english, logged?.meanings)
      const record = token.learnable ? knowledge.getRecord(token.text) : undefined
      const last = token.learnable ? log.lastByWord(token.text, ref.id) : undefined
      return {
        word: token.text,
        start: token.start,
        end: token.end,
        kind: token.kind,
        state: token.learnable ? knowledge.getState(token.text) : null,
        learnable: token.learnable,
        particle: token.particle,
        readings: token.readings,
        pinyin: token.pinyin,
        respelling: token.respelling,
        meaning,
        meaningSource: source,
        saved: token.learnable ? srs.cardsFor('word', token.text).length > 0 || isPhraseSaved(token.text) : false,
        heard: { count: record?.heardCount ?? 0, last: last === undefined ? null : { utteranceId: last.id, time: last.time, speaker: last.speaker } },
      }
    },

    understanding: () => {
      const time = now()
      const since = time - UNDERSTANDING_WINDOW_DAYS * 24 * 60 * 60 * 1000
      let share: number
      let words: number
      if (understandingCache !== null && dayKey(understandingCache.since) === dayKey(since)) {
        share = understandingCache.share
        words = understandingCache.words
      } else {
        let known = 0
        words = 0
        for (const day of log.days()) {
          if (day < dayKey(since)) break
          for (const utterance of log.byDay(day)) {
            if (utterance.time < since || utterance.language !== 'zh' || utterance.speaker === OWNER_SPEAKER) continue
            for (const item of utterance.words) {
              words++
              const state = knowledge.getState(item.word)
              if (state === 'known' || state === 'practising') known++
            }
          }
        }
        share = words === 0 ? 0 : known / words
      }
      const stage = stages.decide(share, words, conversation.startOf(time))
      understandingCache = { share, words, stage, since }
      return understandingCache
    },

    viewConversation: (utterances) => {
      const out: LineView[] = []
      for (const group of splitConversations(utterances)) {
        const shown = new Set<string>()
        for (const utterance of group) {
          const chinese = utterance.language === 'zh' ? utterance.text : utterance.translation
          const tokens = analyzer.split(chinese)
          const drafts = chinese.length === 0 ? [] : chunkDrafts(utterance, chinese, tokens)
          const spotlight = utterance.spotlight ?? null
          const dotted = new Set<string>()
          let chunk = 0
          const words = tokens.map((token): WordView => {
            while (chunk + 1 < drafts.length && token.start >= drafts[chunk]!.end) chunk++
            const state = token.learnable ? knowledge.getState(token.text) : null
            const first = token.learnable && !shown.has(token.text) && !dotted.has(token.text)
            if (token.learnable) dotted.add(token.text)
            return { ...token, state, spotlight: spotlight !== null && spotlight.start === token.start && spotlight.word === token.text, dots: state === 'practising' && first, chunk }
          })
          for (const word of dotted) shown.add(word)
          out.push({ id: utterance.id, words, chunks: chunksOf(utterance, chinese, drafts, words) })
        }
      }
      return out
    },

    refineLines: async (ids) => {
      const targets = ids ?? Array.from(pendingRefine)
      for (const id of targets) pendingRefine.delete(id)
      const utterances = targets.map((id) => log.get(id)).filter((utterance): utterance is Utterance => utterance !== undefined)
      try {
        // Lines whose request failed (offline, quota, server error) are refined on a later call.
        return await refineLines(utterances, log, analyzer, gemini(), (unanswered) => {
          for (const id of unanswered) if (log.get(id) !== undefined) pendingRefine.add(id)
        })
      } catch {
        return 0
      }
    },
  }
}
