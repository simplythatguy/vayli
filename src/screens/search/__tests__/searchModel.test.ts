import { describe, expect, test } from 'bun:test'
import { createTestCore } from '../../../core/__tests__/helpers'
import { createMemoryStorage } from '../../../core'
import { createSearch, type Search, type TranslateResult } from '../../../core/search'
import { createSearchModel, TRANSLATE_DELAY_MS, type Timers } from '../searchModel'

/** Timers the test advances by hand. */
function fakeTimers() {
  let now = 0
  const queue: { at: number; fn: () => void; id: number }[] = []
  let next = 1
  const timers: Timers = {
    set: (fn, ms) => {
      const id = next++
      queue.push({ at: now + ms, fn, id })
      return id
    },
    clear: (handle) => {
      const i = queue.findIndex((t) => t.id === handle)
      if (i >= 0) queue.splice(i, 1)
    },
  }
  const advance = (ms: number) => {
    now += ms
    for (const t of queue.filter((t) => t.at <= now)) {
      queue.splice(queue.indexOf(t), 1)
      t.fn()
    }
  }
  return { timers, advance, pending: () => queue.length }
}

function setup(translate?: (text: string) => Promise<TranslateResult>) {
  const { core, clock } = createTestCore()
  const real = createSearch({ learning: core, storage: createMemoryStorage(), now: () => clock.now })
  const asked: string[] = []
  const search: Search = {
    ...real,
    translate: (text) => {
      asked.push(text)
      return translate === undefined ? real.translate(text) : translate(text)
    },
  }
  const t = fakeTimers()
  const model = createSearchModel({ search, now: () => clock.now, speakerName: (id) => (id === 'S2' ? 'Speaker 2' : id), timers: t.timers })
  return { core, clock, model, asked, ...t }
}

const flush = () => new Promise<void>((r) => setTimeout(() => r(), 0))

describe('search view model', () => {
  test('every keystroke searches the dictionary at once', () => {
    const { model } = setup()
    model.setQuery('fri')
    model.setQuery('fridge')
    const view = model.getView()
    expect(view.rows.map((r) => r.text)).toContain('冰箱')
    expect(view.recents).toEqual([])
  })

  test('the translation waits for a 400 ms pause, and only the last query is asked', async () => {
    const { model, asked, advance } = setup()
    model.setQuery('where is')
    advance(200)
    model.setQuery('where is the charger')
    expect(model.getView().translating).toBeTrue()
    advance(TRANSLATE_DELAY_MS - 1)
    expect(asked).toEqual([])
    advance(1)
    expect(asked).toEqual(['where is the charger'])
    await flush()
    // No key: the notice takes the translation's place; dictionary rows stay.
    const view = model.getView()
    expect(view.translating).toBeFalse()
    expect(view.notice).toBe('no-key')
    expect(view.rows.length).toBeGreaterThan(0)
    expect(view.noMatch).toBeFalse()
  })

  test('offline is a notice, not an error, and keeps the dictionary rows', async () => {
    const { model, advance } = setup(() => Promise.resolve({ status: 'needs-connection', reason: 'offline' }))
    model.setQuery('where is the charger')
    advance(TRANSLATE_DELAY_MS)
    await flush()
    expect(model.getView().notice).toBe('offline')
    expect(model.getView().rows.map((r) => r.text)).toContain('充电器')
  })

  test('a translated sentence goes first, its words follow, and a late answer for an old query is dropped', async () => {
    const { core, model, advance } = setup((text) =>
      Promise.resolve({
        status: 'ok',
        phrase: {
          direction: 'en-zh',
          source: text,
          chinese: '充电器在哪里？',
          literal: 'charger at where',
          meaning: 'Where is the charger?',
          usage: '',
          words: core.view('充电器在哪里？'),
          readings: core.view('充电器在哪里？').flatMap((w) => w.readings),
          pinyin: 'chōngdiànqì zài nǎlǐ',
          respelling: '',
          saved: false,
        },
      }),
    )
    model.setQuery('where is the charger')
    advance(TRANSLATE_DELAY_MS)
    await flush()
    const view = model.getView()
    expect(view.translated!.text).toBe('充电器在哪里？')
    expect(view.translated!.fact).toBe('Translated')
    expect(view.translated!.literal).toBe('charger at where')
    expect(view.rows.slice(0, 3).map((r) => r.text)).toEqual(['充电器', '在', '哪里'])
    // Rows are not repeated.
    expect(new Set(view.rows.map((r) => r.text)).size).toBe(view.rows.length)

    // Typing on before an answer arrives: the old answer never shows.
    model.setQuery('fridge')
    expect(model.getView().translated).toBeNull()
  })

  test('result mapping: dots for saved, no state colour, reading and where it was heard', () => {
    const { core, clock, model } = setup()
    core.finalizeUtterance({ id: 'u1', time: clock.now - 1000, speaker: 'S2', language: 'zh', text: '冰箱里有牛奶。', translation: '' })
    core.practise('牛奶')
    model.setQuery('牛奶')
    const milk = model.getView().rows.find((r) => r.text === '牛奶')!
    expect(milk.dots).toBe(true)
    expect(milk.fact).toBe('Heard from Speaker 2, today')
    expect(milk.reading.syllables.length).toBe(2)
    expect(milk.reading.pinyin).toBe('niúnǎi')
    model.setQuery('fridge')
    const fridge = model.getView().rows.find((r) => r.text === '冰箱')!
    // A New word is plain like every other result.
    expect(fridge.dots).toBe(false)
  })

  test('saved state: refresh re-reads the dots after a save and after removing it', () => {
    const { core, model } = setup()
    model.setQuery('fridge')
    const fridge = () => model.getView().rows.find((r) => r.text === '冰箱')!
    expect(fridge().dots).toBe(false)
    core.practise('冰箱')
    model.refresh()
    expect(fridge().dots).toBe(true)
    core.stopPractising('冰箱')
    model.refresh()
    expect(fridge().dots).toBe(false)
  })

  test('recent searches: remembered on submit or open, newest first, removable', () => {
    const { model } = setup()
    model.setQuery('fridge')
    model.submit()
    model.setQuery('红烧肉')
    model.opened()
    model.setQuery('')
    expect(model.getView().recents).toEqual(['红烧肉', 'fridge'])
    model.forget('fridge')
    expect(model.getView().recents).toEqual(['红烧肉'])
  })

  test('no match is said only when nothing else is coming', async () => {
    const { model, advance } = setup(() => Promise.resolve({ status: 'needs-connection', reason: 'offline' }))
    model.setQuery('qwzx')
    if (model.getView().translating) {
      expect(model.getView().noMatch).toBeFalse()
      advance(TRANSLATE_DELAY_MS)
      await flush()
    }
    const view = model.getView()
    expect(view.rows).toEqual([])
    expect(view.noMatch || view.notice === 'offline').toBeTrue()
  })

  test('dispose cancels a pending translation', () => {
    const { model, asked, advance, pending } = setup()
    model.setQuery('where is the charger')
    expect(pending()).toBe(1)
    model.dispose()
    advance(TRANSLATE_DELAY_MS)
    expect(asked).toEqual([])
  })

  test('the needs-a-connection notice stays while the next keystroke of a sentence waits, so rows do not jump', async () => {
    const { model, advance } = setup(() => Promise.resolve({ status: 'needs-connection', reason: 'offline' }))
    model.setQuery('where is the charger')
    advance(400)
    await flush()
    expect(model.getView().notice).toBe('offline')
    model.setQuery('where is the chargers')
    expect(model.getView().notice).toBe('offline')
    // A word, not a sentence: the notice goes.
    model.setQuery('fridge')
    expect(model.getView().notice).toBeNull()
  })
})
