// A logged utterance as one turn of the kit's calm transcript (DESIGN-SYSTEM 14.7): plain Chinese, the
// spotlight and its gloss, practising words dotted on their first appearance, and the name only where the
// rule puts it, all from the line's marks (calmMarks.ts). Final text only, so no word is partial and nothing
// plays its arrival.
//
// Built per row, when the List binds it, and cached by utterance id until its marks change.

import { toLineWords } from '../../app/lineWords'
import type { ReadingStage } from '../../core'
import type { Utterance } from '../../core/log'
import type { TranscriptLineData } from '../../ui/transcript/types'
import type { LineMarks } from './calmMarks'
import { isOwnerUtterance, speakerName } from './model'
import { englishOf } from './search'

export function toTurn(u: Utterance, marks: LineMarks, names: Readonly<Record<string, string>>, stage: ReadingStage): TranscriptLineData {
  return {
    id: u.id,
    source: isOwnerUtterance(u) ? 'owner' : 'roommate',
    ...(marks.showName ? { speaker: speakerName(u.speaker, names) } : {}),
    words: toLineWords(u.id, marks.words, Number.POSITIVE_INFINITY),
    english: englishOf(u),
    startedAt: u.time,
    // A logged line was spoken in full: it is simply there, its words never play their arrival.
    endedAt: u.time,
    ...(marks.gloss !== undefined ? { gloss: marks.gloss, glossVisible: true } : {}),
    stage,
  }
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

