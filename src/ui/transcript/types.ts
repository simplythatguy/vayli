// Input types for the transcript components. Structural and minimal on purpose: the learning core
// (src/core) owns the real types, and an adapter from its `WordView`/`LineSnapshot` is a field copy.
// See docs/ui-kit.md, "Transcript input".

import type { ReadingAid } from '../../theme/tokens'

/**
 * How well the owner knows a word. `null` = not learnable (particle, number, Latin, punctuation). It does not
 * colour the running transcript (only the spotlight does); it colours a held word's peek.
 */
export type WordMark = 'new' | 'heard' | 'practising' | 'known'

/** One syllable of a word's reading aid, as the learning core returns it. */
export interface AidSyllable {
  /** Plain-letter respelling with no accent marks, e.g. "sheeyeh"; the kit draws the tone as a pitch line. */
  readonly respelling: string
  /** Pinyin with tone mark, e.g. "xiè". */
  readonly pinyin: string
  /** 1–4, 5 or 0 for neutral / none. */
  readonly tone: number
}

export interface LineWord {
  /** Stable for the life of the line, even while partial text is revised. */
  readonly id: string
  /** The Chinese glyphs of the word. */
  readonly text: string
  readonly state: WordMark | null
  readonly aid?: readonly AidSyllable[]
  /** True while the recogniser may still revise this word. */
  readonly isPartial: boolean
  /** Punctuation that follows the word ("，", "。"). Drawn in its last character's box, never underlined. */
  readonly trailing?: string
  /** The turn's spotlight word (at most one per roommate turn): drawn in `accent`. */
  readonly spotlight?: boolean
  /** A practising word on its first appearance in the conversation: drawn with the dotted underline. */
  readonly dots?: boolean
  /** What the word means in this sentence, for the peek when it is held. */
  readonly meaning?: string
}

/**
 * One short piece of a turn (a sentence, or a clause of a long sentence): what was said and its translation. The
 * translation is the chunk's lead line and what was said the secondary line under it (owner, 2026-12-07), so a
 * roommate's chunk leads with English and an owner's with Chinese. `words` are the Chinese, `english` the English,
 * whichever was said. Chunk ids are stable; a closed chunk never changes again, so it never moves or re-breaks.
 */
export interface TranscriptChunk {
  readonly id: string
  readonly words: readonly LineWord[]
  readonly english: string
  /** Still-revising tail of this chunk's English, drawn in `inkQuiet`. */
  readonly englishPartial?: string
  readonly closed: boolean
  /** The language actually said; the other one leads. Default: Chinese for a roommate, English for the owner. */
  readonly spoken?: 'zh' | 'en'
  /**
   * The lead line's language when it is not simply the one not said: with speaker recognition the lead is by side
   * (a roommate's chunk leads with English, the owner's with Chinese), so a roommate's English leads with what she
   * said and the owner's Chinese with what they said (calm transcript 11.5, 11.6).
   */
  readonly lead?: 'zh' | 'en'
  /** Acknowledgements placed after this chunk (11.11). */
  readonly acks?: readonly TranscriptAck[]
  /**
   * The translator made one sentence of this chunk and the one before: it has no lead line of its own (its translation
   * ends the lead above), so its said line sits under the said line above as that line's continuation, not a chunk gap
   * below it (calm transcript 12.11). Known before its said line shows, so nothing shown moves.
   */
  readonly continues?: boolean
  /**
   * This language has not arrived yet and one line of its role's size is held for it, so nothing moves when it
   * comes (the translation arrives about two seconds after what was said). Ignored while the chunk is staged.
   */
  readonly reserve?: 'zh' | 'en'
  /**
   * Live: how many of the lead line's drawn words, in order, are final for this chunk and will never change or move to
   * another (the core's `ChunkLine.settled`, docs/learning-core.md "Settled text and display words"). The stager
   * shows no more than these. Absent: all of them once the chunk is closed, none before.
   */
  readonly leadSettled?: number
  /**
   * Live: when each lead word's translated voice reaches the ear (`performance.now()` ms; the engine's voice marks,
   * docs/live-engine.md §4h), where known. The stager lets a word resolve no sooner than its voice.
   */
  readonly leadVoiceAt?: readonly (number | undefined)[]
  /** How the chunk arrives on Live (set by the app's stager, src/app/stage.ts); absent: everything is simply there. */
  readonly stage?: ChunkStage
}

/**
 * Settled reveal (docs/MOTION.md, "How text arrives"). Times are `performance.now()` milliseconds; the native line
 * starts each word's resolve at its time, on the render server's clock.
 */
export interface ChunkStage {
  /**
   * When each word of the lead line starts to resolve, in order. The rest of the lead's known text is laid out in
   * its final place but hidden.
   */
  readonly lead: readonly number[]
  /** When the said line (and the chunk's acknowledgements) start to resolve; `step` ms between its words (0: one piece). Absent: not drawn yet. */
  readonly said?: { readonly at: number; readonly step: number }
}

/**
 * Quick view (calm transcript 14): the transcript's three switchable layers. One shared object per combination
 * (`transcriptView`), so a change re-renders each chunk once.
 */
export interface TranscriptView {
  /** How it sounds: one respelled line under every Chinese line. Default off. */
  readonly sound: boolean
  /** Word marks: the spotlight colour, the practising dots and the gloss. Default on. */
  readonly marks: boolean
  /** What was said: the secondary line. Default on. */
  readonly said: boolean
}

const VIEWS = new Map<string, TranscriptView>()

/** The shared object for a combination (identity is what the transcript's memo compares). */
export function transcriptView(view: TranscriptView): TranscriptView {
  const key = `${view.sound ? 1 : 0}${view.marks ? 1 : 0}${view.said ? 1 : 0}`
  let out = VIEWS.get(key)
  if (out === undefined) {
    out = { sound: view.sound, marks: view.marks, said: view.said }
    VIEWS.set(key, out)
  }
  return out
}

export const DEFAULT_VIEW: TranscriptView = transcriptView({ sound: false, marks: true, said: true })

/**
 * An acknowledgement (calm transcript 11.11): the other side's short reaction while the speaker keeps the turn.
 * One quiet line after the chunk it fell in, never a turn. Several in one gap join with " · ".
 */
export interface TranscriptAck {
  readonly id: string
  readonly text: string
  readonly language: 'zh' | 'en'
}

/** One turn of the conversation: the Chinese words and the English that goes with them. */
export interface TranscriptLineData {
  readonly id: string
  /** Who spoke. `owner` turns show the owner's English first, then the Chinese translation. */
  readonly source: 'roommate' | 'owner'
  /** Shown above the turn only on a change of speaker; omit to hide. */
  readonly speaker?: string
  /**
   * Speaker recognition (Live): the turn always keeps its name line's room at its top, and the turn gap below it is
   * that much shorter, so the gap still reads 56. A name that arrives or changes later resolves into that room (out,
   * then in) and nothing moves (docs/speaker-id.md §4).
   */
  readonly speakerSlot?: boolean
  /** The owner is not known yet: the name line offers a quiet "This is me" (docs/speaker-id.md §8.5). */
  readonly offerIsMe?: boolean
  /**
   * The turn as short chunks, each Chinese with its own English. When present the turn is drawn chunk by chunk;
   * `words` and `english` still hold the whole turn (the word sheet's sentence, History, search).
   */
  readonly chunks?: readonly TranscriptChunk[]
  readonly words: readonly LineWord[]
  /** Final English text (the translation for a roommate, the owner's own words for the owner). */
  readonly english: string
  /** Still-revising tail of the English, drawn in `inkQuiet` after `english`. */
  readonly englishPartial?: string
  /** Epoch ms. */
  readonly startedAt: number
  readonly endedAt?: number
  /**
   * The spotlight word's gloss (word, how it sounds, meaning in this sentence). Drawn under the English once
   * `glossVisible` is set, at the first pause after the turn.
   */
  readonly gloss?: { readonly wordId: string; readonly meaning: string }
  readonly glossVisible?: boolean
  /** Staged on Live (src/app/stage.ts): when the speaker line resolves (`performance.now()` ms). */
  readonly speakerAt?: number
  /** @deprecated The chunk's hierarchy no longer depends on the reading stage (owner, 2026-12-07); ignored. */
  readonly stage?: 'beginner' | 'reading'
}

/** Where a line is drawn: the live transcript, a reply suggestion, or the word sheet's sentence. */
export type LineVariant = 'live' | 'suggestion' | 'sentence'

export type { ReadingAid }
