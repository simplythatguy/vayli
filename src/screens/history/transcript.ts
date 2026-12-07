// A logged utterance as one transcript turn, drawn by the kit's TranscriptTurn with the same word marks
// as Live. History shows final text only, so no word is partial.
//
// Built per row, when the List binds it, and cached by utterance id: a long conversation never builds
// every line's word runs up front.

import type { Utterance } from '../../core/log'
import type { WordView } from '../../core/live'
import type { LineWord, TranscriptLineData } from '../../ui/transcript/types'
import { isOwnerUtterance, speakerName } from './model'
import { chineseOf, englishOf } from './search'

/** The kit adapter from docs/ui-kit.md: punctuation rides on the word before it, spaces drop out. */
export function toLineWords(lineId: string, words: readonly WordView[]): LineWord[] {
  const out: LineWord[] = []
  for (const w of words) {
    if (w.kind === 'space') continue
    if (w.kind === 'punct' && out.length > 0) {
      const prev = out[out.length - 1]!
      out[out.length - 1] = { ...prev, trailing: (prev.trailing ?? '') + w.text }
      continue
    }
    out.push({
      id: `${lineId}:${w.start}`,
      text: w.text,
      state: w.state,
      aid: w.readings.length > 0 ? w.readings : undefined,
      isPartial: false,
    })
  }
  return out
}

export function toTurn(
  u: Utterance,
  previousSpeaker: string | undefined,
  view: (text: string) => readonly WordView[],
  names: Readonly<Record<string, string>>,
): TranscriptLineData {
  const owner = isOwnerUtterance(u)
  const chinese = chineseOf(u)
  const speakerId = owner ? 'owner' : u.speaker
  return {
    id: u.id,
    source: owner ? 'owner' : 'roommate',
    speaker: speakerId !== previousSpeaker ? speakerName(speakerId, names) : undefined,
    words: chinese.length > 0 ? toLineWords(u.id, view(chinese)) : [],
    english: englishOf(u),
    startedAt: u.time,
  }
}

/** The words a turn shows, so a word-state change can find the turns it touches. */
export function turnWords(turn: TranscriptLineData): Set<string> {
  return new Set(turn.words.map((w) => w.text))
}
