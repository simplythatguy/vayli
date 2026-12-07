import { describe, expect, test } from 'bun:test'
import { displayWords, loadDictionary, wordUnits, type LiveLine } from '../index'
import { Analyzer } from '../analyzer'
import { PUNCTUATED, UNPUNCTUATED } from './fixtures/chunk-paragraphs'
import { createTestCore } from './helpers'

/** Deterministic pseudo-random numbers, so a failure always reproduces. */
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff
    return state / 0x7fffffff
  }
}

/** True when `piece` sits in `whole` at a word boundary on both sides (whitespace or the text's ends). */
function atWordBoundaries(whole: string, piece: string, from = 0): boolean {
  const at = whole.indexOf(piece, from)
  if (at < 0) return false
  const before = at === 0 || /\s/.test(whole.charAt(at - 1))
  const after = at + piece.length === whole.length || /\s/.test(whole.charAt(at + piece.length))
  return before && after
}

const lineText = (line: { readonly text: string; readonly partial: string }) => `${line.text}${line.partial}`.trim()

/** The English line of each chunk (said or translation), in order. */
const englishLines = (line: LiveLine) => line.getSnapshot().chunks.map((chunk) => (chunk.lead.language === 'en' ? chunk.lead : chunk.secondary))

/** Cuts `text` at random character positions, as the engine's deliveries can. */
function deliveries(text: string, next: () => number, max = 9): number[] {
  const cuts: number[] = []
  let at = 0
  while (at < text.length) {
    at = Math.min(text.length, at + 1 + Math.floor(next() * max))
    cuts.push(at)
  }
  return cuts
}

describe('text is divided only at word boundaries, whatever the deliveries (gap 1)', () => {
  test("the owner's English, cut inside words, with pauses between deliveries, never splits a word between chunks", () => {
    const said = 'Hey, did you finish the groceries? I bought milk and eggs this morning, and it cost 3.50 or 1,000 won at 7:30. It is a well-known shop, isn\'t it'
    const { core } = createTestCore()
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed)
      const line = core.createLiveLine(`o${seed}`, { said: 'en' })
      let at = 1000
      for (const cut of deliveries(said, next)) {
        at += 200 + Math.floor(next() * 900)
        line.updateSaid(said.slice(0, cut), { at })
        // The level events show a silence between deliveries now and then.
        if (next() < 0.5) line.pause(450 + Math.floor(next() * 600), { at: at + 100 })
      }
      line.updateSaid(said, { final: true, at: at + 1500 })
      const pieces = line.getSnapshot().chunks.map((chunk) => lineText(chunk.said === 'en' ? (chunk.lead.said ? chunk.lead : chunk.secondary) : chunk.lead))
      expect(pieces.join(' ')).toBe(said)
      for (const piece of pieces) expect({ seed, piece, ok: atWordBoundaries(said, piece) }).toEqual({ seed, piece, ok: true })
      line.dispose()
    }
  })

  test('a roommate turn: the English translation cut at any character never puts part of a word, number or contraction under a chunk', () => {
    const cases = [
      ...PUNCTUATED,
      ...UNPUNCTUATED,
      {
        name: 'numbers',
        pieces: [
          ['这个三块五，', 'This one is 3.50,'],
          ['那个一千块。', "that one's 1,000."],
          ['我们七点半见。', "We'll meet at 7:30."],
          ['他是个很有名的厨师。', "He's a well-known chef."],
        ],
      },
    ] as const
    const { core } = createTestCore()
    for (let seed = 1; seed <= 12; seed++) {
      for (const testCase of cases) {
        const next = random(seed * 97 + testCase.name.length)
        const zh = testCase.pieces.map(([z]) => z).join('')
        const en = testCase.pieces
          .map(([, e]) => e)
          .filter((e) => e.length > 0)
          .join(' ')
        const timed = seed % 2 === 0
        const line = core.createLiveLine()
        let zi = 0
        let ei = 0
        let at = 1000
        const zhCuts = deliveries(zh, next, 6)
        for (const cut of zhCuts) {
          at += 300 + Math.floor(next() * 700)
          zi = cut
          line.update(zh.slice(0, zi), timed ? { at } : {})
          const target = Math.round((en.length * Math.max(0, zi - 5)) / zh.length)
          if (target > ei) {
            ei = Math.min(en.length, target + Math.floor(next() * 6))
            line.updateEnglish(en.slice(0, ei), timed ? { at: at + 40 } : {})
          }
          // Everything settled under a chunk ends at a word end of the whole translation.
          for (const english of englishLines(line)) if (english.text.length > 0) expect({ case: testCase.name, seed, text: english.text, ok: atWordBoundaries(en, english.text.trim()) }).toMatchObject({ ok: true })
        }
        line.update(zh, timed ? { at: at + 200, final: true } : { final: true })
        for (const cut of deliveries(en.slice(ei), next, 12)) line.updateEnglish(en.slice(0, ei + cut), timed ? { at: (at += 400) } : {})
        line.updateEnglish(en, timed ? { at: at + 2500, final: true } : { final: true })
        const pieces = englishLines(line).map(lineText).filter((piece) => piece.length > 0)
        expect(pieces.join(' ')).toBe(en)
        for (const piece of pieces) expect({ case: testCase.name, seed, piece, ok: atWordBoundaries(en, piece) }).toMatchObject({ ok: true })
        line.dispose()
      }
    }
  })

  test('a number cut at its decimal point by a delivery stays whole under one chunk', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine()
    line.update('这个三块五。那个一千块。我们七点半见。')
    line.updateEnglish('This one is 3.')
    line.updateEnglish('This one is 3.50. That one is 1,')
    line.updateEnglish("This one is 3.50. That one is 1,000. We'll meet at 7:")
    line.updateEnglish("This one is 3.50. That one is 1,000. We'll meet at 7:30.", { final: true })
    line.update('这个三块五。那个一千块。我们七点半见。', { final: true })
    expect(englishLines(line).map(lineText)).toEqual(['This one is 3.50.', 'That one is 1,000.', "We'll meet at 7:30."])
  })

  test("ZH's Chinese cut inside a word is never divided inside that word", () => {
    const { core } = createTestCore()
    const said = "I'm going to the supermarket after work, then I'll cook dinner at home, do you want some dumplings?"
    const zh = '我下班以后去超市，然后回家做晚饭，你想吃饺子吗？'
    for (let seed = 1; seed <= 30; seed++) {
      const next = random(seed)
      const line = core.createLiveLine(`z${seed}`, { said: 'en' })
      line.updateSaid(said, { final: true })
      for (const cut of deliveries(zh, next, 4)) {
        line.updateTranslation('zh', zh.slice(0, cut))
        for (const chunk of line.getSnapshot().chunks) {
          const chinese = chunk.lead
          if (chinese.text.length === 0) continue
          // A settled piece ends where a word of the whole translation ends.
          const end = zh.indexOf(chinese.text) + chinese.text.length
          expect({ seed, text: chinese.text, ok: end === zh.length || !['超市', '晚饭', '饺子', '以后', '然后', '下班'].some((word) => zh.indexOf(word) < end && zh.indexOf(word) + word.length > end) }).toMatchObject({ ok: true })
        }
      }
      line.updateTranslation('zh', zh, { final: true })
      line.dispose()
    }
  })
})

describe('when a turn ends, every line settles (gap 2)', () => {
  test('a turn that switches language: the chunk after the switch still gets its translation, and none of it is lost', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('g0')
    const english = "I just got off work, I'm really tired today, I'm exhausted, the boss kept making me work overtime."
    line.updateSaid('我刚下班，今天特别累， so tired, man.')
    line.updateTranslation('en', "I just got off work, I'm really tired today, ")
    line.updateSaid('我刚下班，今天特别累， so tired, man. 累死了，老板一直让我加班。')
    line.updateTranslation('en', english)
    line.updateSaid('我刚下班，今天特别累， so tired, man. 累死了，老板一直让我加班。', { final: true })
    line.updateTranslation('en', english, { final: true })
    const chunks = line.getSnapshot().chunks
    expect(chunks.map((chunk) => chunk.said)).toEqual(['zh', 'en', 'zh'])
    const translated = chunks.filter((chunk) => chunk.said === 'zh').map((chunk) => lineText(chunk.lead))
    expect(translated.every((text) => text.length > 0)).toBe(true)
    expect(translated.join(' ')).toBe(english)
    // Every English line is done (ZH's Chinese for the English chunk is waited for only once ZH sends some).
    expect(chunks.every((chunk) => chunk.lead.done)).toBe(true)
    expect(line.settled).toBe(true)
  })

  test("the owner's turn: a pause before the question mark arrives does not leave ZH's tail unsettled", () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('g1', { said: 'en' })
    line.updateSaid('Hey, did you finish the groceries', { at: 1000 })
    line.pause(600, { at: 1700 })
    line.updateSaid('Hey, did you finish the groceries?', { at: 2000 })
    line.updateTranslation('zh', '嘿，你买完', { at: 2400 })
    line.updateTranslation('zh', '嘿，你买完菜了吗？', { at: 3000 })
    line.updateSaid('Hey, did you finish the groceries?', { at: 4000, final: true })
    line.updateTranslation('zh', '嘿，你买完菜了吗？', { at: 5500, final: true })
    const chunks = line.getSnapshot().chunks
    expect(chunks.map((chunk) => lineText(chunk.secondary))).toEqual(['Hey, did you finish the groceries?'])
    for (const chunk of chunks) {
      expect(chunk.closed).toBe(true)
      expect(chunk.lead.partial).toBe('')
      expect(chunk.lead.done).toBe(true)
      expect(chunk.secondary.partial).toBe('')
      expect(chunk.secondary.done).toBe(true)
    }
    expect(lineText(chunks[0]!.lead)).toBe('嘿，你买完菜了吗？')
    expect(line.settled).toBe(true)
  })

  test('a turn that ends without closing punctuation settles both lines', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('g2')
    line.update('我们明天去超市', { at: 1000 })
    line.updateEnglish("We'll go to the supermarket", { at: 2000 })
    line.update('我们明天去超市买菜', { at: 2500, final: true })
    line.updateEnglish("We'll go to the supermarket tomorrow to buy groceries", { at: 4000, final: true })
    const chunks = line.getSnapshot().chunks
    expect(chunks.every((chunk) => chunk.closed && chunk.lead.done && chunk.secondary.done && chunk.lead.partial === '' && chunk.secondary.partial === '')).toBe(true)
    expect(chunks.map((chunk) => chunk.secondary.text)).toEqual(['我们明天去超市买菜'])
    expect(line.settled).toBe(true)
  })

  test('a turn that ends right after a revision settles both lines with the revised text', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('g3', { said: 'en' })
    line.updateSaid('Did you buy the', { at: 1000 })
    line.updateTranslation('zh', '你买了', { at: 1800 })
    line.pause(500, { at: 1900 })
    // The last word is revised in the final text; so is ZH's tail.
    line.updateSaid('Did you buy them?', { at: 2600, final: true })
    line.updateTranslation('zh', '你买了它们吗？', { at: 3600, final: true })
    const chunks = line.getSnapshot().chunks
    expect(chunks.map((chunk) => lineText(chunk.secondary))).toEqual(['Did you buy them?'])
    expect(chunks.map((chunk) => lineText(chunk.lead))).toEqual(['你买了它们吗？'])
    expect(chunks.every((chunk) => chunk.closed && chunk.lead.done && chunk.secondary.done && chunk.lead.partial === '' && chunk.secondary.partial === '')).toBe(true)
    expect(line.settled).toBe(true)
  })
})

/** Watches every chunk line across updates: what was reported settled must never change, only grow. */
class SettledWatch {
  private readonly seen = new Map<string, string>()
  /** Settled display words by id: their text and range must never change. */
  private readonly words = new Map<string, string>()
  readonly violations: string[] = []
  /** Settled characters reported before their chunk line was done, and all characters of lines that were done. */
  early = 0
  total = 0

  check(line: LiveLine, label: string): void {
    for (const chunk of line.getSnapshot().chunks) {
      for (const view of [chunk.lead, chunk.secondary]) {
        const key = `${label} ${chunk.id}:${view.said ? 'said' : view.language}`
        const whole = `${view.text}${view.partial}`
        expect(view.settled).toBeGreaterThanOrEqual(0)
        expect(view.settled).toBeLessThanOrEqual(whole.length)
        if (view.done) expect(view.settled).toBe(whole.length)
        const settled = whole.slice(0, view.settled)
        const before = this.seen.get(key) ?? ''
        if (!settled.startsWith(before)) this.violations.push(`${label} ${key}: ${JSON.stringify(before)} → ${JSON.stringify(settled)}`)
        if (settled.length >= before.length) this.seen.set(key, settled)
        if (!view.done && view.settled > 0) this.early += view.settled - before.length > 0 ? view.settled - before.length : 0
        // Display words: the settled ones cover exactly the settled text, and never change.
        const units = displayWords(view)
        const shown = units.filter((word) => word.settled)
        const covered = shown.length === 0 ? 0 : shown[shown.length - 1]!.end
        if (whole.slice(covered, view.settled).trim().length > 0) this.violations.push(`${key}: settled text past its settled words: ${JSON.stringify(whole.slice(covered, view.settled))}`)
        for (const word of shown) {
          const wordKey = `${label} ${word.id}`
          const value = `${word.text}@${word.start - (whole.length - whole.length)}`
          const known = this.words.get(wordKey)
          if (known !== undefined && known !== word.text) this.violations.push(`${key}: settled word ${word.id} changed ${JSON.stringify(known)} → ${JSON.stringify(word.text)}`)
          this.words.set(wordKey, word.text)
          void value
        }
      }
    }
  }

  /** At the end: every settled piece is the start of its line, ending where a word ends. */
  finish(line: LiveLine, label: string): void {
    for (const chunk of line.getSnapshot().chunks) {
      for (const view of [chunk.lead, chunk.secondary]) {
        const key = `${label} ${chunk.id}:${view.said ? 'said' : view.language}`
        const whole = `${view.text}${view.partial}`
        const settled = this.seen.get(key) ?? ''
        this.total += whole.length
        if (!whole.startsWith(settled)) this.violations.push(`${label} ${key}: settled ${JSON.stringify(settled)} is not the start of ${JSON.stringify(whole)}`)
        if (view.language === 'en' && settled.length > 0 && settled.length < whole.length && !/\s/.test(whole.charAt(settled.length))) this.violations.push(`${label} ${key}: settled ${JSON.stringify(settled)} ends inside a word of ${JSON.stringify(whole)}`)
        if (view.language === 'zh' && settled.length > 0 && settled.length < whole.length && !view.words.some((word) => word.end - (view.words[0]?.start ?? 0) === settled.length || word.start - (view.words[0]?.start ?? 0) === settled.length)) this.violations.push(`${label} ${key}: settled ${JSON.stringify(settled)} ends inside a word of ${JSON.stringify(whole)}`)
      }
    }
  }
}

describe('settled text per chunk line (gap 3)', () => {
  test('roommate turns: what is reported settled never changes or moves, streamed with arbitrary cuts, with and without times', () => {
    const cases = [...PUNCTUATED, ...UNPUNCTUATED]
    const { core } = createTestCore()
    const watch = new SettledWatch()
    for (let seed = 1; seed <= 16; seed++) {
      for (const testCase of cases) {
        const next = random(seed * 31 + testCase.name.length)
        const zh = testCase.pieces.map(([z]) => z).join('')
        const en = testCase.pieces
          .map(([, e]) => e)
          .filter((e) => e.length > 0)
          .join(' ')
        const timed = seed % 2 === 0
        const line = core.createLiveLine()
        const label = `${testCase.name}/${seed}`
        let ei = 0
        let at = 1000
        for (const cut of deliveries(zh, next, 6)) {
          at += 300 + Math.floor(next() * 700)
          line.update(zh.slice(0, cut), timed ? { at } : {})
          watch.check(line, label)
          if (next() < 0.2) {
            line.pause(500, timed ? { at: at + 100 } : {})
            watch.check(line, label)
          }
          const target = Math.round((en.length * Math.max(0, cut - 5)) / zh.length)
          if (target > ei) {
            ei = Math.min(en.length, target + Math.floor(next() * 6))
            line.updateEnglish(en.slice(0, ei), timed ? { at: at + 40 } : {})
            watch.check(line, label)
          }
        }
        line.update(zh, timed ? { at: at + 200, final: true } : { final: true })
        watch.check(line, label)
        for (const cut of deliveries(en.slice(ei), next, 12)) {
          line.updateEnglish(en.slice(0, ei + cut), timed ? { at: (at += 400) } : {})
          watch.check(line, label)
        }
        line.updateEnglish(en, timed ? { at: at + 2500, final: true } : { final: true })
        watch.check(line, label)
        watch.finish(line, label)
        line.dispose()
      }
    }
    expect(watch.violations.slice(0, 5)).toEqual([])
    expect(watch.early).toBeGreaterThan(0)
  })

  test("owner turns: ZH's Chinese and the English said are settled word by word and never move", () => {
    const cases = PUNCTUATED.filter((c) => c.pieces.every(([, en]) => en.length > 0))
    const { core } = createTestCore()
    const watch = new SettledWatch()
    for (let seed = 1; seed <= 16; seed++) {
      for (const testCase of cases) {
        const next = random(seed * 17 + testCase.name.length)
        const zh = testCase.pieces.map(([z]) => z).join('')
        const en = testCase.pieces.map(([, e]) => e).join(' ')
        const timed = seed % 2 === 1
        const line = core.createLiveLine(undefined, { said: 'en' })
        const label = `owner ${testCase.name}/${seed}`
        let zi = 0
        let at = 1000
        for (const cut of deliveries(en, next, 10)) {
          at += 300 + Math.floor(next() * 600)
          line.updateSaid(en.slice(0, cut), timed ? { at } : {})
          watch.check(line, label)
          if (next() < 0.2) {
            line.pause(600, timed ? { at: at + 50 } : {})
            watch.check(line, label)
          }
          const target = Math.round((zh.length * Math.max(0, cut - 12)) / en.length)
          if (target > zi) {
            zi = Math.min(zh.length, target + Math.floor(next() * 3))
            line.updateTranslation('zh', zh.slice(0, zi), timed ? { at: at + 30 } : {})
            watch.check(line, label)
          }
        }
        line.updateSaid(en, timed ? { at: at + 500, final: true } : { final: true })
        watch.check(line, label)
        for (const cut of deliveries(zh.slice(zi), next, 4)) {
          line.updateTranslation('zh', zh.slice(0, zi + cut), timed ? { at: (at += 400) } : {})
          watch.check(line, label)
        }
        line.updateTranslation('zh', zh, timed ? { at: at + 2500, final: true } : { final: true })
        watch.check(line, label)
        watch.finish(line, label)
        line.dispose()
      }
    }
    expect(watch.violations.slice(0, 5)).toEqual([])
    expect(watch.early).toBeGreaterThan(0)
  })
})

const analyzer = new Analyzer(loadDictionary())

describe('display words (gap 6)', () => {
  test('English: words keep their punctuation; an opening quote joins the word after it', () => {
    expect(wordUnits('“Hey, did you finish the groceries?” I asked — it costs 3.50.', 'en').map((unit) => unit.text)).toEqual(['“Hey,', 'did', 'you', 'finish', 'the', 'groceries?”', 'I', 'asked', '—', 'it', 'costs', '3.50.'])
    const units = wordUnits("Can you get me some 酱油? It's well-known.", 'en')
    expect(units.map((unit) => unit.text)).toEqual(['Can', 'you', 'get', 'me', 'some', '酱油?', "It's", 'well-known.'])
    const text = "Can you get me some 酱油? It's well-known."
    expect(units.every((unit) => text.slice(unit.start, unit.end) === unit.text)).toBe(true)
  })

  test("Chinese: the segmenter's words, marks on the word before, a Latin run whole, a number with its unit", () => {
    const text = '“明天去 New York 吗？”Amy 说她 12月3号 早上 7点45 的航班，花了3.5万。'
    const units = wordUnits(text, 'zh', analyzer.split(text))
    expect(units.map((unit) => unit.text)).toEqual(['“明天', '去', 'New York', '吗？”', 'Amy', '说', '她', '12月', '3号', '早上', '7点45', '的', '航班，', '花', '了', '3.5', '万。'])
    expect(units.every((unit) => text.slice(unit.start, unit.end) === unit.text)).toBe(true)
    expect(units.find((unit) => unit.text === 'New York')!.kind).toBe('latin')
    expect(units.find((unit) => unit.text === '7点45')!.kind).toBe('number')
  })

  test('a live line: ids are the stream and start, settled words never change, and a word grows only before it settles', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('w1', { said: 'en' })
    line.updateSaid('Hey, did you finish the grocerie')
    line.updateSaid('Hey, did you finish the groceries? I bought milk.', { final: true })
    const said = line.getSnapshot().chunks[0]!.secondary
    const words = displayWords(said)
    expect(words.map((word) => word.text)).toEqual(['Hey,', 'did', 'you', 'finish', 'the', 'groceries?'])
    expect(words.map((word) => word.id)).toEqual(['said:0', 'said:5', 'said:9', 'said:13', 'said:20', 'said:24'])
    expect(words.every((word) => word.settled)).toBe(true)
    // ZH's Chinese over it: ids into ZH's stream, settled as it arrives.
    line.updateTranslation('zh', '嘿，你买完菜了吗？我买了')
    const lead = line.getSnapshot().chunks[0]!.lead
    const first = displayWords(lead)
    expect(first.map((word) => word.text)).toEqual(['嘿，', '你', '买', '完', '菜', '了', '吗？'])
    expect(first.every((word) => word.settled)).toBe(true)
    expect(first.map((word) => word.id)).toEqual(['zh:0', 'zh:2', 'zh:3', 'zh:4', 'zh:5', 'zh:6', 'zh:7'])
    // The same object back while nothing changed (cheap to call on every render).
    expect(displayWords(lead)).toBe(first)
  })
})

describe('incremental annotation', () => {
  test('a line streamed character by character carries exactly the readings of the whole text split at once', async () => {
    const { DEV, TEST } = await import('./fixtures/household-sentences')
    const { PARA_WORDS } = await import('./fixtures/paragraph')
    const texts = [...DEV, ...TEST].map((line) => line.split(' ').join(''))
    texts.push(PARA_WORDS.join(''), '我很好。你好不好？一个一个来，看一看。第一，我也很想你。')
    const { core } = createTestCore()
    const view = (word: { text: string; pinyin: string; respelling: string; gloss: string; numbered: string; particle: boolean; readings: readonly { tone: number }[] }) => `${word.text}/${word.pinyin}/${word.respelling}/${word.gloss}/${word.numbered}/${word.particle}/${word.readings.map((r) => r.tone).join('')}`
    let checked = 0
    for (const text of texts) {
      const line = core.createLiveLine()
      for (let end = 1; end <= text.length; end++) {
        const snapshot = line.update(text.slice(0, end))
        if (end % 3 !== 0 && end !== text.length) continue
        expect(snapshot.words.map(view)).toEqual(analyzer.split(text.slice(0, end)).map(view))
        checked++
      }
      line.dispose()
    }
    expect(checked).toBeGreaterThan(300)
  })
})
