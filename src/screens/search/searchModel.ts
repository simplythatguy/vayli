// Search's view model (DESIGN-SYSTEM 14.11). Pure apart from the `Search` it drives, so `bun test` runs it
// with a real core and fake timers.
//
// - Every keystroke runs the offline dictionary search at once (synchronous, never the network). For an
//   English sentence the core already lists the best word for each word of it (`in-sentence`).
// - When the core says the query is a phrase or sentence it cannot answer whole, the Gemini translation
//   is asked for once typing pauses for 400 ms. Its row goes first; while offline, a one-line notice
//   takes its place and the dictionary rows stay.
// - An empty query shows up to 8 recent searches, newest first.
// - `refresh()` re-reads the rows after a save or "Mark known", so marks change at once.

import type { Search, SearchResponse, SearchResult, TranslatedPhrase, TranslateResult } from '../../core/search'
import type { ResultRowData } from '../learn/shared/ResultRow'
import type { Reading } from '../learn/shared/reading'
import { heardDay } from '../learn/shared/when'

export const TRANSLATE_DELAY_MS = 400
export const RECENT_SHOWN = 8

export type SearchNotice = 'offline' | 'no-key'

export interface SearchView {
  readonly query: string
  /** Up to 8 recent searches, shown only while the query is empty. */
  readonly recents: readonly string[]
  /** The translated sentence, first in the list. */
  readonly translated: ResultRowData | null
  readonly rows: readonly ResultRowData[]
  /** Shown in place of the translated row when it cannot be fetched. */
  readonly notice: SearchNotice | null
  /** A translation is on its way (typing paused, or the request is out). */
  readonly translating: boolean
  /** Nothing found and nothing more coming: "No match for “qwzx”". */
  readonly noMatch: boolean
}

export interface Timers {
  set(fn: () => void, ms: number): unknown
  clear(handle: unknown): void
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export interface SearchModelOptions {
  readonly search: Search
  readonly now: () => number
  readonly speakerName: (id: string) => string
  readonly timers?: Timers
}

export interface SearchModel {
  getView(): SearchView
  subscribe(listener: () => void): () => void
  setQuery(query: string): void
  /** The search key: remember the query. */
  submit(): void
  /** A result was opened: remember the query. */
  opened(): void
  /** Re-read marks after the owner saved or marked something. */
  refresh(): void
  forget(query: string): void
  dispose(): void
}

function readingOf(readings: SearchResult['readings'], pinyin: string): Reading {
  return {
    syllables: readings.filter((r) => r.respelling !== '').map((r) => ({ text: r.respelling, tone: r.tone })),
    pinyin,
  }
}

export function resultRow(result: SearchResult, now: number, speakerName: (id: string) => string): ResultRowData {
  return {
    key: `${result.kind}:${result.text}`,
    text: result.text,
    reading: readingOf(result.readings, result.pinyin),
    // No accent in results: a saved word keeps its dots; where it was heard is its fact line.
    dots: result.saved,
    meaning: result.meaning,
    fact: result.heard === null ? undefined : `Heard from ${speakerName(result.heard.speaker)}, ${heardDay(result.heard.time, now)}`,
  }
}

export function translatedRow(phrase: TranslatedPhrase): ResultRowData {
  const literal = phrase.literal.trim()
  const differs = literal !== '' && literal.toLowerCase() !== phrase.meaning.trim().toLowerCase()
  return {
    key: `translated:${phrase.chinese}`,
    text: phrase.chinese,
    reading: readingOf(phrase.readings, phrase.pinyin),
    dots: phrase.saved,
    meaning: phrase.meaning,
    literal: differs ? literal : undefined,
    fact: 'Translated',
  }
}

export function createSearchModel(options: SearchModelOptions): SearchModel {
  const { search, now, speakerName } = options
  const timers = options.timers ?? realTimers
  const listeners = new Set<() => void>()
  let query = ''
  let response: SearchResponse = search.search('')
  let translation: TranslateResult | null = null
  let translating = false
  let timer: unknown
  let disposed = false
  let view: SearchView = build()

  function build(): SearchView {
    const t = now()
    const empty = query.trim() === ''
    const translated = translation?.status === 'ok' ? translatedRow(translation.phrase) : null
    const notice: SearchNotice | null = translation?.status === 'needs-connection' ? (translation.reason === 'no-key' ? 'no-key' : 'offline') : null
    const seen = new Set<string>(translated === null ? [] : [translated.text])
    const rows: ResultRowData[] = []
    // The words a translation is made of come right after it.
    if (translation?.status === 'ok') {
      for (const w of translation.phrase.words) {
        if (!w.learnable || seen.has(w.text)) continue
        const found = search.search(w.text, { limit: 3 }).results.find((r) => r.text === w.text && r.kind === 'word')
        if (found === undefined) continue
        seen.add(w.text)
        rows.push(resultRow(found, t, speakerName))
      }
    }
    for (const r of response.results) {
      if (seen.has(r.text)) continue
      seen.add(r.text)
      rows.push(resultRow(r, t, speakerName))
    }
    return {
      query,
      recents: empty ? search.recent().slice(0, RECENT_SHOWN).map((r) => r.query) : [],
      translated,
      rows,
      notice,
      translating,
      // A sentence that cannot be translated right now says why; a word that matches nothing says so.
      noMatch: !empty && rows.length === 0 && translated === null && !translating && (notice === null || !query.trim().includes(' ')),
    }
  }

  function publish() {
    view = build()
    for (const listener of [...listeners]) listener()
  }

  function askTranslation(asked: string) {
    timer = undefined
    translating = true
    publish()
    void search.translate(asked).then((result) => {
      if (disposed || asked !== query) return
      translation = result
      translating = false
      publish()
    })
  }

  return {
    getView: () => view,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setQuery(next) {
      if (next === query) return
      query = next
      if (timer !== undefined) timers.clear(timer)
      timer = undefined
      response = search.search(next)
      // A "needs a connection / your key" notice stays while the next sentence's request is pending: the
      // reason does not change between keystrokes, and dropping it would jump the rows under it each time.
      if (!(response.offerTranslation && translation?.status === 'needs-connection')) translation = null
      translating = response.offerTranslation
      if (response.offerTranslation) {
        const asked = next
        timer = timers.set(() => askTranslation(asked), TRANSLATE_DELAY_MS)
      }
      publish()
    },
    submit() {
      search.remember(query)
    },
    opened() {
      search.remember(query)
    },
    refresh() {
      response = search.search(query)
      if (translation?.status === 'ok') {
        translation = { ...translation, phrase: { ...translation.phrase, saved: search.isSaved(translation.phrase.chinese) } }
      }
      publish()
    },
    forget(recent) {
      search.forget(recent)
      publish()
    },
    dispose() {
      disposed = true
      if (timer !== undefined) timers.clear(timer)
      listeners.clear()
    },
  }
}
