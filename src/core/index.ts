/**
 * Ting learning core: Chinese word splitting, pinyin in context, word
 * knowledge, conversation log, FSRS review, phrase bank and reply
 * suggestions. Pure TypeScript, no UI. See docs/learning-core.md.
 */
import data from '../assets/dict/zh-dictionary.data'
import { Dictionary } from './dict/dictionary'

let shared: Dictionary | undefined

/** The bundled CC-CEDICT dictionary. Constructed once; costs nothing beyond loading the module. */
export function loadDictionary(): Dictionary {
  shared ??= new Dictionary(data)
  return shared
}

export { createLearningCore } from './core'
export type { FinalUtterance, Gloss, LearningCore, LearningCoreOptions, LearningSummary, LineRef, LineView, LiveLineCreateOptions, SpotlightTurn, Understanding, WordDetails, WordInLine } from './core'
export { Dictionary, shortGloss } from './dict/dictionary'
export type { DictionaryEntry, Reading } from './dict/dictionary'
export type { DictionaryData, PackedSearch } from './dict/format'
export { Segmenter, MAX_SEGMENT_LENGTH } from './segment'
export type { Token, TokenKind } from './segment'
export { annotate } from './annotate'
export type { AnnotatedToken, SyllableReading } from './annotate'
export { DEFAULT_READING_AID, FINALS, INITIALS, MANDARIN_SYLLABLES, readingAidLines, respellSyllable, splitSyllable } from './respell'
export type { ReadingAid } from './respell'
export { Analyzer } from './analyzer'
export { LAG_WINDOW_MS, LiveLine, READING, STABLE_LOOKBACK, createLagTracker, finishedChunk, readingMs } from './live'
export type { AckLine, Chunk, ChunkLine, ChunkTiming, FinishedChunkInput, LagSource, LineSnapshot, LiveLineOptions, TurnSide, UpdateOptions, WordView } from './live'
export { HEARD_AFTER_UTTERANCES } from './knowledge'
export type { KnownSource, WordRecord, WordState, WordStateChange, WordStateListener } from './knowledge'
export { ConversationLog } from './log'
export type { Language, LoggedChunk, LoggedSpotlight, RemovedLines, Utterance, UtterancePatch, UtteranceWord } from './log'
export { KNOWN_STABILITY_DAYS, cardId } from './srs'
export type { CardDirection, CardKind, CardStage, DailySummary, NextReview, ReviewCard, ReviewRating } from './srs'
export { phraseCandidates } from './phrases'
export type { KnownPhraseMeaning, PhraseEntry, PhraseMeaning, Reply } from './phrases'
export { OWNER_SPEAKER } from './replies'
export type { ConversationLine } from './replies'
export { DEFAULT_GEMINI_TEXT_MODEL, GEMINI_PLANS, geminiAvailable, recentGeminiCalls, resetGeminiAvailability } from './gemini'
export type { FetchLike, GeminiAttempt, GeminiCallRecord, GeminiFailure, GeminiFailureKind, GeminiModelChoice, GeminiOptions, GeminiPlan, GeminiTask, ThinkingLevel } from './gemini'
export { createMemoryStorage, createMmkvStorage, WriteBehindStorage } from './storage'
export type { KeyValueStorage, MmkvLike, Scheduler } from './storage'
export { markSyllable, numberedToMarked, parseNumbered } from './pinyin'
export type { Syllable, Tone } from './pinyin'
export { dayKey } from './time'

// Calm transcript
export {
  CONVERSATION_GAP_MS,
  READING_ENTER_SHARE,
  READING_LEAVE_SHARE,
  SPOTLIGHT_COMMON_COST,
  SPOTLIGHT_COOLDOWN_DAYS,
  SPOTLIGHT_HEARD_CAP,
  SPOTLIGHT_MAX_CHARS,
  SPOTLIGHT_SPACING_TURNS,
  UNDERSTANDING_MIN_WORDS,
  UNDERSTANDING_WINDOW_DAYS,
  completeSentencesEnd,
  decideSpotlight,
  nextReadingStage,
  sameConversation,
  splitConversations,
  spotlightCooldownMs,
} from './calm'
export type { ReadingStage, Spotlight, SpotlightDecision, SpotlightFacts, SpotlightReason, SpotlightRejection } from './calm'
export { CHUNK_RULES, Chunker, EnglishAligner, TranslationAligner, alignFinal, alignTranslation, chunkFinal, chunkIndexAt, countChars, emWidth } from './chunks'
export type { AlignedChunk, AlignOptions, AlignTiming, ChunkEnd, ChunkRange, TimeAt } from './chunks'
export { toSimplified } from './hant'
export { displayWords, wordUnits } from './words'
export { REACTION_HOLD_MS, splitReactions } from './reactions'
export type { PlacedReaction, ReactionRun, RunDecision, SaidSegment, SplitReactions } from './reactions'
export { READBACK_RULES, ReadBackFilter, RecentSaid } from './readback'
export type { HeardSource } from './readback'
export type { DisplayWord, DisplayWordKind, WordUnit } from './words'
export { mayContinueWord, wordEnd } from './chunks'
export { soundLine } from './sound'
export type { SoundLine, SoundWord, Spelling } from './sound'
export { ACK_RULES, AckDetector, ackPrompt, ackSize, decideByBehaviour, endsWithQuestion, habitKey, lineForm } from './ack'
export type { AckDecision, AckDetectorOptions, AckFacts, AckJudgement, AckKind, AckSignal, AckUtterance, LineForm } from './ack'
export { MAX_MEANING_LENGTH, meaningInSentence } from './sense'
export type { MeaningSource, SentenceMeaning } from './sense'
export { REFINE_BATCH, REFINE_CONCURRENCY } from './refine'

export { RECENT_LIMIT, compactChinese, createSearch, plainLetters } from './search'
export type { HeardAt, IndexStats, MatchKind, RecentSearch, Search, SearchLearning, SearchOptions, SearchResponse, SearchResult, TranslatedPhrase, TranslateResult } from './search'
export { DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE, PLAY_WAIT_MS, SLOW_RATE, asWav, clipKey, createFakeSpeechPlayer, createMemoryAudioCache, createSpeech, decodeBase64, fetchSpeech, findRecording, rateFor } from './speech'
export type { AudioFileCache, FakeSpeechPlayer, SoundSource, Speech, SpeechOptions, SpeechPlayer, Speed } from './speech'
