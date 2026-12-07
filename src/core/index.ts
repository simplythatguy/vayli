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
export type { FinalUtterance, LearningCore, LearningCoreOptions, LearningSummary, WordDetails } from './core'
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
export { LiveLine, STABLE_LOOKBACK } from './live'
export type { LineSnapshot, WordView } from './live'
export { HEARD_AFTER_UTTERANCES } from './knowledge'
export type { KnownSource, WordRecord, WordState, WordStateChange, WordStateListener } from './knowledge'
export { ConversationLog } from './log'
export type { Language, RemovedLines, Utterance, UtteranceWord } from './log'
export { KNOWN_STABILITY_DAYS, cardId } from './srs'
export type { CardDirection, CardKind, CardStage, DailySummary, NextReview, ReviewCard, ReviewRating } from './srs'
export { phraseCandidates } from './phrases'
export type { KnownPhraseMeaning, PhraseEntry, PhraseMeaning, Reply } from './phrases'
export { OWNER_SPEAKER } from './replies'
export type { ConversationLine } from './replies'
export { DEFAULT_GEMINI_TEXT_MODEL } from './gemini'
export type { FetchLike, GeminiOptions } from './gemini'
export { createMemoryStorage, createMmkvStorage, WriteBehindStorage } from './storage'
export type { KeyValueStorage, MmkvLike, Scheduler } from './storage'
export { markSyllable, numberedToMarked, parseNumbered } from './pinyin'
export type { Syllable, Tone } from './pinyin'
export { dayKey } from './time'

export { RECENT_LIMIT, compactChinese, createSearch, plainLetters } from './search'
export type { HeardAt, IndexStats, MatchKind, RecentSearch, Search, SearchLearning, SearchOptions, SearchResponse, SearchResult, TranslatedPhrase, TranslateResult } from './search'
export { DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE, PLAY_WAIT_MS, SLOW_RATE, asWav, clipKey, createFakeSpeechPlayer, createMemoryAudioCache, createSpeech, decodeBase64, fetchSpeech, findRecording, rateFor } from './speech'
export type { AudioFileCache, FakeSpeechPlayer, SoundSource, Speech, SpeechOptions, SpeechPlayer, Speed } from './speech'
