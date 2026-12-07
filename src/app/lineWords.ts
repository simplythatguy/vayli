// Adapter from the learning core's `WordView` to the kit's `LineWord`. A word that did not change keeps
// its `LineWord` object, so the kit's memoised word rows bail out before rendering.
import type { WordView } from '../core'
import type { LineWord } from '../ui'

/** The last `LineWord` made for each word id, so unchanged words keep their identity. */
export type LineWordCache = Map<string, LineWord>

/**
 * Converts one line's words. Punctuation joins the word before it as `trailing`; spaces are dropped.
 * Words that start at or after `partialFrom` (a UTF-16 offset) are still being revised.
 * Ids are `${lineId}:${start}`: start offsets of kept tokens do not change while the tail is revised.
 */
/** The calm transcript's marks for one turn (section 5): its spotlight word and the words dotted in it. */
export interface TurnMarks {
  readonly spotlightId?: string
  readonly dots?: ReadonlySet<string>
}

const NO_MARKS: TurnMarks = {}

export function toLineWords(lineId: string, views: readonly WordView[], partialFrom: number, cache?: LineWordCache, marks: TurnMarks = NO_MARKS): LineWord[] {
  const groups: { view: WordView; trailing: string | undefined }[] = []
  for (const view of views) {
    if (view.kind === 'space') continue
    const last = groups[groups.length - 1]
    if (view.kind === 'punct' && last !== undefined) {
      last.trailing = (last.trailing ?? '') + view.text
      continue
    }
    groups.push({ view, trailing: undefined })
  }

  return groups.map(({ view, trailing }) => {
    const id = `${lineId}:${view.start}`
    const aid = view.readings.length > 0 ? view.readings : undefined
    const isPartial = view.start >= partialFrom
    const spotlight = marks.spotlightId === id
    const dots = marks.dots?.has(id) === true
    const meaning = view.gloss !== '' ? view.gloss : undefined
    const previous = cache?.get(id)
    if (
      previous !== undefined &&
      previous.text === view.text &&
      previous.state === view.state &&
      previous.aid === aid &&
      previous.isPartial === isPartial &&
      previous.trailing === trailing &&
      (previous.spotlight === true) === spotlight &&
      (previous.dots === true) === dots &&
      previous.meaning === meaning
    ) {
      return previous
    }
    const word: LineWord = {
      id,
      text: view.text,
      state: view.state,
      isPartial,
      ...(aid === undefined ? {} : { aid }),
      ...(trailing === undefined ? {} : { trailing }),
      ...(spotlight ? { spotlight } : {}),
      ...(dots ? { dots } : {}),
      ...(meaning === undefined ? {} : { meaning }),
    }
    cache?.set(id, word)
    return word
  })
}

/** Words of a sentence that is not live (a suggestion, a log row): nothing partial, no cache. */
export function staticLineWords(lineId: string, views: readonly WordView[]): LineWord[] {
  return toLineWords(lineId, views, Number.POSITIVE_INFINITY)
}
