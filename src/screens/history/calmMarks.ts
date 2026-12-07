// The calm transcript's marks for a logged conversation (docs/design/calm-transcript.md sections 3 and 5,
// DESIGN-SYSTEM 14.7: "the same turn layout and marks as Live … the spotlights and their gloss lines").
// The live feed decides these as a turn streams in; a logged conversation is read whole, so the same rules
// run over its lines in order, with the app's `calm` service choosing each spotlight. Pure apart from
// reading the core; `bun test` runs it.
//
// - Spotlight: at most one per roommate turn, chosen from the first sentence that has a candidate, never a
//   word already spotlighted in this conversation. Its gloss shows (the pause has long passed).
// - Dots: a practising word on its first appearance in the conversation.
// - Speaker names: a roommate's name on their first turn, and on every change of speaker once two or more
//   roommates have spoken. "You" is never shown.
//
// Word states are today's, not the ones the line had when it was heard: the log keeps the text, not the
// states it was shown with.

import type { CalmCore } from '../../app/calm'
import type { WordView } from '../../core'
import type { Utterance } from '../../core/log'
import { isOwnerUtterance } from './model'
import { chineseOf } from './search'

export interface LineMarks {
  readonly spotlightId?: string
  readonly gloss?: { readonly wordId: string; readonly meaning: string }
  readonly dots?: ReadonlySet<string>
  /** Show the speaker's name above this turn. */
  readonly showName: boolean
}

const SENTENCE_END = /[。！？!?；;]/g

/** End offsets of each sentence in a Chinese line (the last one is the line's end). */
export function sentenceEnds(text: string): number[] {
  const ends: number[] = []
  for (const m of text.matchAll(SENTENCE_END)) ends.push((m.index ?? 0) + m[0].length)
  if (ends.length === 0 || ends[ends.length - 1]! < text.length) ends.push(text.length)
  return ends
}

export function conversationMarks(utterances: readonly Utterance[], view: (text: string) => readonly WordView[], calm: CalmCore): Map<string, LineMarks> {
  const out = new Map<string, LineMarks>()
  const spotlighted = new Set<string>()
  const firstPractising = new Map<string, string>()
  const roommates = new Set<string>()
  let previousSpeaker: string | undefined

  for (const u of utterances) {
    const owner = isOwnerUtterance(u)
    const chinese = chineseOf(u)
    const words = chinese === '' ? [] : view(chinese)

    let spotlightId: string | undefined
    let gloss: LineMarks['gloss']
    if (!owner) {
      for (const end of sentenceEnds(chinese)) {
        const pick = calm.spotlightFor(
          words.filter((w) => w.end <= end),
          spotlighted,
        )
        if (pick === undefined) continue
        spotlightId = `${u.id}:${pick.start}`
        spotlighted.add(pick.text)
        const meaning = calm.meaningIn(pick)
        if (meaning !== '') gloss = { wordId: spotlightId, meaning }
        break
      }
    }

    let dots: Set<string> | undefined
    for (const w of words) {
      if (w.state !== 'practising') continue
      const id = `${u.id}:${w.start}`
      const first = firstPractising.get(w.text)
      if (first === undefined) firstPractising.set(w.text, id)
      if (first === undefined || first === id) (dots ??= new Set()).add(id)
    }

    let showName = false
    if (!owner) {
      const firstTurn = !roommates.has(u.speaker)
      roommates.add(u.speaker)
      showName = firstTurn || (roommates.size >= 2 && previousSpeaker !== u.speaker)
    }
    previousSpeaker = owner ? previousSpeaker : u.speaker

    out.set(u.id, {
      showName,
      ...(spotlightId === undefined ? {} : { spotlightId }),
      ...(gloss === undefined ? {} : { gloss }),
      ...(dots === undefined ? {} : { dots }),
    })
  }
  return out
}
