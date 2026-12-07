// Saved phrases. The core saves and unsaves a phrase (`savePhrase`, `unsavePhrase`) but does not yet
// say whether one is saved or list the saved ones: its PhraseBank has `isSaved` and `saved()`, and
// `topPhrases` leaves saved phrases out. docs/screens-learn.md asks the core for `isPhraseSaved(text)`
// and `savedPhrases()`. These helpers use them when they exist; until then, phrases saved in this run
// of the app are remembered here so the sheet and the Phrases list stay truthful while it runs.

import type { LearningCore, PhraseEntry } from '../../../core'

const savedThisRun = new WeakMap<LearningCore, Set<string>>()

function runSet(core: LearningCore): Set<string> {
  let set = savedThisRun.get(core)
  if (set === undefined) {
    set = new Set()
    savedThisRun.set(core, set)
  }
  return set
}

type Fn<A extends unknown[], R> = (...args: A) => R

function method<A extends unknown[], R>(core: LearningCore, name: string): Fn<A, R> | undefined {
  const candidate = (core as unknown as Record<string, unknown>)[name]
  return typeof candidate === 'function' ? (candidate as Fn<A, R>).bind(core) : undefined
}

export function isPhraseSaved(core: LearningCore, text: string): boolean {
  return method<[string], boolean>(core, 'isPhraseSaved')?.(text) ?? runSet(core).has(text)
}

export function setPhraseSaved(core: LearningCore, text: string, saved: boolean): void {
  if (saved) {
    core.savePhrase(text)
    // Stores Gemini's literal and real meaning when there is a key and a connection; otherwise nothing.
    void core.enrichPhrases([text])
    runSet(core).add(text)
  } else {
    core.unsavePhrase(text)
    runSet(core).delete(text)
  }
}

/** Saved phrases, newest first, when the core can list them. */
export function savedPhrases(core: LearningCore): readonly PhraseEntry[] | readonly string[] {
  return method<[], PhraseEntry[]>(core, 'savedPhrases')?.() ?? [...runSet(core)].reverse()
}
