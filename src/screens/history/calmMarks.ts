// The calm transcript's marks for a logged conversation (docs/design/calm-transcript.md sections 3 and 5,
// DESIGN-SYSTEM 14.7: "the same turn layout and marks as Live … the spotlights and their gloss lines"), read from
// the learning core so History says what Live and the word sheet say:
//
// - Words, spotlight and dots: `core.viewConversation` (the spotlight decided when the line was logged, practising
//   words dotted on their first appearance in the conversation), split once when the conversation opens.
// - Each word's meaning in its sentence (the hold peek): `core.wordInLine`, the word sheet's answer. The
//   spotlight's gloss line: `core.turnGloss`. Both are read when a row is first built, never for rows not shown.
// - Speaker names (History's own rule): a roommate's name on their first turn, and on every change of speaker
//   once two or more roommates have spoken. "You" is never shown.
//
// A word changing state touches only the lines that show it: its state there, and the dots of its first
// appearance. Nothing else depends on a word's state (the spotlight and meanings are fixed with the line), so
// `apply` returns exactly those lines and the screen rebuilds only them. Word states are today's, not the ones
// the line had when it was heard: the log keeps the text, not the states it was shown with.

import { splitConversations, type LearningCore, type WordState, type WordStateChange, type WordView } from '../../core'
import type { Utterance } from '../../core/log'
import { isOwnerUtterance } from './model'
import { chineseOf } from './search'

export type MarksCore = Pick<LearningCore, 'viewConversation' | 'wordInLine' | 'turnGloss'>

export interface LineMarks {
  /** The line's words with the core's marks; each word's `gloss` is its meaning in this sentence. */
  readonly words: readonly WordView[]
  /** The spotlight's gloss line. */
  readonly gloss?: { readonly wordId: string; readonly meaning: string }
  /** Show the speaker's name above this turn. */
  readonly showName: boolean
}

export interface ConversationMarks {
  /** A line's marks (meanings and gloss read from the core the first time). Undefined for a line not in it. */
  line(id: string): LineMarks | undefined
  /** Applies word-state changes and returns the ids of the lines whose marks changed, oldest first. */
  apply(changes: readonly WordStateChange[]): string[]
}

interface Line {
  readonly u: Utterance
  readonly chinese: string
  /** As the core split it; never replaced, so `wordInLine` reads the same tokens (and its cache) every time. */
  readonly tokens: readonly WordView[]
  words: readonly WordView[]
  readonly showName: boolean
  meanings?: readonly string[]
  gloss?: LineMarks['gloss'] | null
  built?: LineMarks
}

const wordId = (u: Utterance, start: number) => `${u.id}:${start}`

/** Names by the rule above, for lines oldest first. */
function names(utterances: readonly Utterance[]): boolean[] {
  const roommates = new Set<string>()
  let previous: string | undefined
  return utterances.map((u) => {
    if (isOwnerUtterance(u)) return false
    const first = !roommates.has(u.speaker)
    roommates.add(u.speaker)
    const show = first || (roommates.size >= 2 && previous !== u.speaker)
    previous = u.speaker
    return show
  })
}

/** Pass the conversation's utterances oldest first. */
export function createConversationMarks(core: MarksCore, utterances: readonly Utterance[]): ConversationMarks {
  const views = core.viewConversation(utterances)
  const shows = names(utterances)
  const lines = new Map<string, Line>()
  const order: Line[] = []
  utterances.forEach((u, index) => {
    const tokens = views[index]?.words ?? []
    const line: Line = { u, chinese: chineseOf(u), tokens, words: tokens, showName: shows[index] ?? false }
    lines.set(u.id, line)
    order.push(line)
  })

  // The first appearance of each learnable word in each conversation (the core's dots rule), by word id.
  const firsts = new Set<string>()
  let lineIndex = 0
  for (const group of splitConversations(utterances)) {
    const seen = new Set<string>()
    for (let k = 0; k < group.length; k++, lineIndex++) {
      const line = order[lineIndex]!
      for (const word of line.tokens) {
        if (!word.learnable || seen.has(word.text)) continue
        seen.add(word.text)
        firsts.add(wordId(line.u, word.start))
      }
    }
  }

  const build = (line: Line): LineMarks => {
    if (line.built !== undefined) return line.built
    const u = line.u
    line.meanings ??= line.tokens.map((word) =>
      word.kind === 'word' || word.kind === 'number' ? (core.wordInLine({ id: u.id, text: line.chinese, words: line.tokens }, word.start)?.meaning ?? word.gloss) : word.gloss,
    )
    if (line.gloss === undefined) {
      const spotlit = line.tokens.some((word) => word.spotlight)
      const found = spotlit ? core.turnGloss(u.id) : null
      line.gloss = found === null || found.meaning === '' ? null : { wordId: wordId(u, found.start), meaning: found.meaning }
    }
    const meanings = line.meanings
    line.built = {
      words: line.words.map((word, k) => (meanings[k] === word.gloss ? word : { ...word, gloss: meanings[k]! })),
      showName: line.showName,
      ...(line.gloss === null ? {} : { gloss: line.gloss }),
    }
    return line.built
  }

  return {
    line: (id) => {
      const line = lines.get(id)
      return line === undefined ? undefined : build(line)
    },
    apply: (changes) => {
      const to = new Map<string, WordState>()
      for (const change of changes) to.set(change.word, change.to)
      const changed: string[] = []
      for (const line of order) {
        let next: WordView[] | undefined
        line.words.forEach((word, k) => {
          const state = word.learnable ? to.get(word.text) : undefined
          if (state === undefined) return
          const dots = state === 'practising' && firsts.has(wordId(line.u, word.start))
          if (state === word.state && dots === word.dots) return
          ;(next ??= [...line.words])[k] = { ...word, state, dots }
        })
        if (next === undefined) continue
        line.words = next
        line.built = undefined
        changed.push(line.u.id)
      }
      return changed
    },
  }
}
