// What the calm transcript needs from the learning core (docs/design/calm-transcript.md section 7):
// the turn's spotlight word, each word's meaning in its sentence, and the owner's reading stage.
//
// DEPRECATED. The core now supplies all of this (docs/learning-core.md, "Calm transcript": `spotlight`,
// `wordInLine`, `turnGloss`, `understanding`, and `viewConversation` for History). The live feed uses the core
// directly. This stand-in stays only because History's `calmMarks.ts` still imports it; delete it once History
// moves to `learning.viewConversation(utterances)`.

import type { LearningCore, WordView } from '../core'

export type ReadingStage = 'beginner' | 'reading'

export interface CalmCore {
  /**
   * The rule in calm-transcript section 3: among the words of the sentence(s) so far, the learnable New or
   * Heard word (1–3 characters, not a particle, not already spotlighted in this conversation) that was heard
   * most at home, then most frequent (lowest HSK level within the owner's level + 2), then shortest.
   */
  spotlightFor(words: readonly WordView[], alreadySpotlighted: ReadonlySet<string>): WordView | undefined
  /** What the word means in its sentence ('' when the dictionary has nothing). */
  meaningIn(word: WordView): string
  /**
   * `reading` once the owner knows or practises at least 80% of the words heard at home over the last two
   * weeks; `beginner` before. Decided at the start of a conversation.
   */
  readingStage(): ReadingStage
}

/** Learnable, New or Heard, short, and not spotlighted yet. */
function candidate(word: WordView, already: ReadonlySet<string>): boolean {
  if (word.kind !== 'word' || !word.learnable || word.particle) return false
  if (word.state !== 'new' && word.state !== 'heard') return false
  const length = [...word.text].length
  return length >= 1 && length <= 3 && !already.has(word.text)
}

export function createCalmStandIn(core: LearningCore, ownerHskLevel: () => number = () => 0): CalmCore {
  return {
    spotlightFor(words, already) {
      const ceiling = ownerHskLevel() + 2
      let best: { word: WordView; heard: number; frequency: number; length: number } | undefined
      for (const word of words) {
        if (!candidate(word, already)) continue
        const details = core.describeWord(word.text)
        // HSK 1 is the most frequent; outside the owner's reach (or not in HSK) ranks after every in-reach word.
        const frequency = details.hsk > 0 && details.hsk <= ceiling ? details.hsk : 99
        const ranked = { word, heard: details.heardCount, frequency, length: [...word.text].length }
        if (
          best === undefined ||
          ranked.heard > best.heard ||
          (ranked.heard === best.heard && (ranked.frequency < best.frequency || (ranked.frequency === best.frequency && ranked.length < best.length)))
        ) {
          best = ranked
        }
      }
      return best?.word
    },
    meaningIn: (word) => word.gloss,
    readingStage() {
      // Approximation until the core keeps a two-week window: the share of all words with a state that the
      // owner knows or practises (HSK-seeded words count as known).
      const words = core.summary().words
      const total = words.new + words.heard + words.practising + words.known
      if (total === 0) return 'beginner'
      return (words.known + words.practising) / total >= 0.8 ? 'reading' : 'beginner'
    },
  }
}
