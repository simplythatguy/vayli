// What the core's search needs from the learning core. `isSaved(text)` is the one call `LearningCore`
// does not have yet (docs/screens-learn.md asks for it); it is supplied here: a dictionary word is saved
// while it is Practising, a phrase through phraseSaved.ts. Pure; `bun test` uses it.

import type { LearningCore } from '../../core'
import type { SearchLearning } from '../../core/search'
import { isPhraseSaved } from '../learn/shared/phraseSaved'

export function searchLearning(core: LearningCore): SearchLearning {
  return {
    dictionary: core.dictionary,
    view: core.view,
    getState: core.getState,
    describeWord: core.describeWord,
    practise: core.practise,
    stopPractising: core.stopPractising,
    savePhrase: core.savePhrase,
    unsavePhrase: core.unsavePhrase,
    phraseMeaning: core.phraseMeaning,
    enrichPhrases: core.enrichPhrases,
    log: core.log,
    isSaved: (text) => {
      const id = core.dictionary.idOf(text)
      return id >= 0 ? core.getState(text) === 'practising' : isPhraseSaved(core, text)
    },
  }
}
