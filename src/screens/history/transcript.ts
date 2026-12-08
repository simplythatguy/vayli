// A logged utterance as one turn of the kit's calm transcript (DESIGN-SYSTEM 14.7): plain Chinese, the
// spotlight and its gloss, practising words dotted on their first appearance, and the name only where the
// rule puts it (calmMarks.ts). Final text only, so no word is partial and nothing plays its arrival.
//
// Built per row, when the List binds it, and cached by utterance id.

import { toLineWords } from '../../app/lineWords'
import type { ReadingStage } from '../../app/calm'
import type { WordView } from '../../core/live'
import type { Utterance } from '../../core/log'
import type { TranscriptLineData } from '../../ui/transcript/types'
import type { LineMarks } from './calmMarks'
import { isOwnerUtterance, speakerName } from './model'
import { chineseOf, englishOf } from './search'

export function toTurn(
  u: Utterance,
  marks: LineMarks | undefined,
  view: (text: string) => readonly WordView[],
  names: Readonly<Record<string, string>>,
  stage: ReadingStage,
): TranscriptLineData {
  const owner = isOwnerUtterance(u)
  const chinese = chineseOf(u)
  return {
    id: u.id,
    source: owner ? 'owner' : 'roommate',
    ...(marks?.showName === true ? { speaker: speakerName(u.speaker, names) } : {}),
    words: chinese.length > 0 ? toLineWords(u.id, view(chinese), Number.POSITIVE_INFINITY, undefined, marks) : [],
    english: englishOf(u),
    startedAt: u.time,
    // A logged line was spoken in full: it is simply there, its words never play their arrival.
    endedAt: u.time,
    ...(marks?.gloss !== undefined ? { gloss: marks.gloss, glossVisible: true } : {}),
    stage,
  }
}

/** The words a turn shows, so a word-state change can find the turns it touches. */
export function turnWords(turn: TranscriptLineData): Set<string> {
  return new Set(turn.words.map((w) => w.text))
}

interface Box {
  readonly y: number
  readonly height: number
}

/**
 * Whether a List has content below its bottom edge (for its bottom soft edge; a native List reports no content
 * height). `last` is the last turn's frame in the window, undefined while it is not bound (then it is further down);
 * `list` is the List's own frame in the window.
 */
export function contentBelow(last: Box | undefined, list: Box): boolean {
  if (last === undefined) return true
  return last.y + last.height > list.y + list.height + 1
}

