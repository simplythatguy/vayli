import { describe, expect, test } from 'bun:test'
import { CHUNK_RULES, chunkFinal, countChars, displayWords, loadDictionary, soundLine, toSimplified, type Chunk, type LearningCore, type LiveLine } from '../index'
import { Analyzer } from '../analyzer'
import { PUNCTUATED, type ChunkCase } from './fixtures/chunk-paragraphs'
import { BILLS, CLEANING, DINNER, EVENING } from './fixtures/household-conversations'
import { DEV as SENTENCES_DEV, TEST as SENTENCES_TEST } from './fixtures/household-sentences'
import { PARA_CHUNKS, PARA_EN, PARA_WORDS, PT } from './fixtures/paragraph'
import { createTestCore, report } from './helpers'

const analyzer = new Analyzer(loadDictionary())
const texts = (line: LiveLine) => line.getSnapshot().chunks.map((chunk) => `${chunk.secondary.text}${chunk.secondary.partial}`)
const leadOf = (chunk: Chunk) => `${chunk.lead.text}${chunk.lead.partial}`.trim()

describe('chunks by role (10.17)', () => {
  test("a roommate's chunk leads with the English over the Chinese they said; the said line comes first and the lead fills in", () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('r1')
    line.update('冰箱里的牛奶是谁的？快过期了。')
    let [first, second] = line.getSnapshot().chunks
    expect(line.getSnapshot().side).toBe('roommate')
    expect(first!.side).toBe('roommate')
    expect(first!.said).toBe('zh')
    expect(first!.lead).toMatchObject({ language: 'en', said: false, text: '', waiting: true })
    expect(first!.secondary).toMatchObject({ language: 'zh', said: true, text: '冰箱里的牛奶是谁的？', waiting: false, done: true, stream: 'said' })
    // The word data sits on the Chinese line, and those are the snapshot's own word objects.
    expect(first!.secondary.words.map((word) => word.text).join('')).toBe('冰箱里的牛奶是谁的？')
    expect(first!.secondary.words.every((word) => line.getSnapshot().words.includes(word))).toBe(true)
    expect(first!.lead.words).toEqual([])
    const saidLine = first!.secondary
    line.updateEnglish("Whose milk is in the fridge? It's about to expire.")
    ;[first, second] = line.getSnapshot().chunks
    expect(first!.lead.text).toBe('Whose milk is in the fridge?')
    expect(first!.lead.waiting).toBe(false)
    // The said line did not change object: nothing under it moved.
    expect(first!.secondary).toBe(saidLine)
    expect(leadOf(second!)).toBe("It's about to expire.")
    // The legacy fields still say the same thing.
    expect(first!.english).toBe('Whose milk is in the fridge?')
    expect(second!.englishPartial).toBe("It's about to expire.")
  })

  test("the owner's English turn is chunked on the English they said, with ZH's Chinese leading over each chunk", () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('o1', { said: 'en' })
    line.updateEnglish("Sure, I'd love some. I'm going to the market later, do you want anything?")
    const chunks = line.getSnapshot().chunks
    expect(line.getSnapshot().side).toBe('owner')
    expect(chunks.map((chunk) => chunk.secondary.text.trim())).toEqual(["Sure, I'd love some.", "I'm going to the market later,", 'do you want anything?'])
    expect(chunks.every((chunk) => chunk.lead.language === 'zh' && chunk.lead.waiting && chunk.said === 'en')).toBe(true)
    line.update('好啊，我想吃一点。我待会儿要去市场，你要什么吗？')
    const after = line.getSnapshot().chunks
    expect(after.map(leadOf)).toEqual(['好啊，我想吃一点。', '我待会儿要去市场，', '你要什么吗？'])
    // Words are on the Chinese lead now, from ZH's stream, and index their chunk.
    expect(after[1]!.lead.words.map((word) => word.text).join('')).toBe('我待会儿要去市场，')
    expect(after[1]!.lead.words.every((word) => word.chunk === 1)).toBe(true)
    expect(after[1]!.lead.stream).toBe('zh')
    // Legacy: the snapshot's text is the Chinese `update()` gave, and the chunk ranges point into it.
    const snapshot = line.getSnapshot()
    expect(after.map((chunk) => snapshot.text.slice(chunk.start, chunk.end))).toEqual(['好啊，我想吃一点。', '我待会儿要去市场，', '你要什么吗？'])
    expect(after.map((chunk) => chunk.english.trim())).toEqual(["Sure, I'd love some.", "I'm going to the market later,", 'do you want anything?'])
  })

  test('owner paragraphs: the Chinese streams in behind the English chunks without moving and aligns on the hand-checked set', () => {
    const { core } = createTestCore()
    let groups = 0
    let right = 0
    let moves = 0
    for (const testCase of PUNCTUATED.filter((c) => c.pieces.every(([, en]) => en.length > 0))) {
      const result = streamOwner(core, testCase)
      groups += result.groups
      right += result.right
      moves += result.moves
    }
    report(`owner turns (English said, ZH's Chinese aligned over it): ${right}/${groups} chunk groups with exactly their Chinese, ${moves} moves`)
    expect(moves).toBe(0)
    expect(right / groups).toBeGreaterThan(0.75)
  })

  test('with speaker recognition the side is given: a roommate speaking English leads with what she said (11.5)', () => {
    const { core } = createTestCore()
    const today = core.createLiveLine('e1')
    today.updateSaid('Are you home tomorrow morning?')
    expect(today.getSnapshot().side).toBe('owner') // decided by language today
    const later = core.createLiveLine('e2', { side: 'roommate' })
    later.updateSaid('Are you home tomorrow morning?')
    later.updateTranslation('zh', '你明天上午在家吗？')
    const [chunk] = later.getSnapshot().chunks
    expect(chunk!.lead).toMatchObject({ language: 'en', said: true, text: 'Are you home tomorrow morning?' })
    expect(chunk!.secondary).toMatchObject({ language: 'zh', said: false })
    expect(leadOf({ ...chunk!, lead: chunk!.secondary })).toBe('你明天上午在家吗？')
  })

  test('the owner speaking Chinese is placed by language today: English leads, and the spotlight may fall on it (11.6)', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('z1')
    line.updateSaid('我今天早上去跑步了。')
    expect(line.getSnapshot().chunks[0]!.lead.language).toBe('en')
    const owned = core.createLiveLine('z2', { side: 'owner' })
    owned.updateSaid('我今天早上去跑步了。')
    owned.updateTranslation('en', 'I went running this morning.')
    expect(owned.getSnapshot().chunks[0]!.lead).toMatchObject({ language: 'zh', said: true })
    expect(leadOf({ ...owned.getSnapshot().chunks[0]!, lead: owned.getSnapshot().chunks[0]!.secondary })).toBe('I went running this morning.')
  })
})

describe('mixed-language turns (11)', () => {
  test('Latin inside Chinese stays whole, never marked, and counts by width', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine()
    line.update('Amy 说她 12月3号 早上 7点45 的航班，从 JFK 起飞。', { final: true })
    const chunks = line.getSnapshot().chunks
    expect(texts(line).map((t) => t.trim())).toEqual(['Amy 说她 12月3号 早上 7点45 的航班，', '从 JFK 起飞。'])
    expect(chunks.every((chunk) => chunk.said === 'zh')).toBe(true)
    const latin = line.getSnapshot().words.filter((word) => word.kind === 'latin')
    expect(latin.map((word) => word.text)).toEqual(['Amy', 'JFK'])
    expect(latin.every((word) => word.state === null && !word.learnable && !word.spotlight)).toBe(true)
    // "Costco" is one Latin token inside a Chinese chunk.
    expect(chunkFinal('明天去 Costco，你要什么？', analyzer.split('明天去 Costco，你要什么？')).map((range) => range.language)).toEqual(['zh'])
  })

  test('a Chinese word inside English is recognised on the English line so it can be tapped', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('o2', { said: 'en' })
    line.updateEnglish('Can you get me some 酱油?', { final: true })
    const [chunk] = line.getSnapshot().chunks
    expect(chunk!.said).toBe('en')
    expect(chunk!.secondary.language).toBe('en')
    expect(chunk!.secondary.words.map((word) => [word.text, word.learnable, word.respelling.length > 0])).toEqual([['酱油', true, true]])
  })

  test('a turn that switches language part-way: each chunk in its language, each translation over the chunks said in the other one (11.7)', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('m1')
    line.updateSaid('我刚下班， so tired, man. 累死了。', { final: true })
    let chunks = line.getSnapshot().chunks
    expect(chunks.map((chunk) => [chunk.said, chunk.endsWith])).toEqual([
      ['zh', 'switch'],
      ['en', 'sentence'],
      ['zh', 'final'],
    ])
    // A roommate's turn: every chunk leads with English, whichever language it was said in.
    expect(chunks.every((chunk) => chunk.lead.language === 'en')).toBe(true)
    expect(chunks[1]!.lead).toMatchObject({ said: true, text: 'so tired, man.' })
    line.updateTranslation('en', "I just got off work, I'm exhausted.", { final: true })
    line.updateTranslation('zh', '累死了，哥们。', { final: true })
    chunks = line.getSnapshot().chunks
    expect(chunks.map((chunk) => leadOf(chunk))).toEqual(['I just got off work,', 'so tired, man.', "I'm exhausted."])
    expect(chunks[1]!.secondary).toMatchObject({ language: 'zh', said: false, text: '累死了，哥们。', stream: 'zh' })
    expect(chunks[1]!.secondary.words.map((word) => word.text).join('')).toBe('累死了，哥们。')
    expect(line.settled).toBe(true)
  })

  test('Traditional characters become Simplified before analysis, offsets unchanged', () => {
    expect(toSimplified('冰箱裡的牛奶是誰的？')).toBe('冰箱里的牛奶是谁的？')
    expect(toSimplified('他看著我說：這個乾淨嗎？')).toBe('他看着我说：这个干净吗？')
    expect(toSimplified('著名的地方')).toBe('著名的地方') // Simplified 著 stays
    const simplified = '我们今天晚上吃饺子'
    expect(toSimplified(simplified)).toBe(simplified)
    const { core } = createTestCore()
    const line = core.createLiveLine()
    line.update('後來王先生發微信說明天上午十點找人來修。')
    expect(line.getSnapshot().text).toBe('后来王先生发微信说明天上午十点找人来修。')
    expect(line.getSnapshot().words.find((word) => word.text === '微信')?.learnable).toBe(true)
  })
})

describe('chunk rules with timing', () => {
  test("the design's paragraph gives the design's 16 chunks", () => {
    const text = PARA_WORDS.join('')
    expect(chunkFinal(text, analyzer.split(text)).map((range) => text.slice(range.start, range.end))).toEqual(PARA_CHUNKS)
  })

  test('a pause: 450 ms closes the chunk; 250 ms closes it only after a sentence-final particle', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine()
    line.update('我下班以后去超市')
    line.pause(300)
    expect(line.getSnapshot().chunks[0]!.closed).toBe(false)
    line.pause(500)
    // The text may stop inside a word (超|市): the chunk closes where the word ends, as soon as the next text shows it.
    expect(line.getSnapshot().chunks[0]!.closed).toBe(false)
    line.update('我下班以后去超市买')
    expect(line.getSnapshot().chunks.map((chunk) => [chunk.closed, chunk.secondary.text + chunk.secondary.partial])).toEqual([
      [true, '我下班以后去超市'],
      [false, '买'],
    ])
    const particle = core.createLiveLine()
    particle.update('你明天在家吗')
    particle.pause(300)
    // Closed after 吗 as soon as the next text shows where the word ends (a question mark may still ride on it).
    expect(particle.getSnapshot().chunks[0]!.closed).toBe(false)
    particle.update('你明天在家吗？我')
    expect(particle.getSnapshot().chunks.map((chunk) => [chunk.closed, chunk.secondary.text + chunk.secondary.partial])).toEqual([
      [true, '你明天在家吗？'],
      [false, '我'],
    ])
    const plain = core.createLiveLine()
    plain.update('你明天在家吗')
    plain.pause(300)
    plain.update('你明天在家吗我')
    expect(plain.getSnapshot().chunks[0]!.closed).toBe(true)
  })

  test('one sentence per chunk, timed or not: Live splits a turn where History does', () => {
    const { core } = createTestCore()
    // live-03: the next sentence arrived whole within 1.2 s of 快过期了 opening, and fits under the cap. It still gets its own chunk.
    const milk = '冰箱里的牛奶是谁的？快过期了。如果没人要，我明天就扔了。'
    const sentences = ['冰箱里的牛奶是谁的？', '快过期了。', '如果没人要，我明天就扔了。']
    const quick = core.createLiveLine()
    quick.update(milk, { at: 1000 })
    quick.update(milk, { at: 2000, final: true })
    expect(texts(quick)).toEqual(sentences)
    const untimed = core.createLiveLine()
    untimed.update(milk, { final: true })
    expect(texts(untimed)).toEqual(sentences)
    expect(chunkFinal(milk, analyzer.split(milk)).map((range) => milk.slice(range.start, range.end))).toEqual(sentences)
    // The one exception is a sentence under four characters, which rides with the next (你呢？ is two).
    const short = core.createLiveLine()
    short.update('我吃完了。你呢？我们走吧。', { at: 1000 })
    short.update('我吃完了。你呢？我们走吧。', { at: 2000, final: true })
    expect(texts(short)).toEqual(['我吃完了。', '你呢？我们走吧。'])
    // A sentence end closes its chunk as soon as it arrives, so nothing shown moves later.
    const split = core.createLiveLine()
    split.update('我吃完了。', { at: 1000 })
    split.update('我吃完了。如果你还', { at: 2000 })
    expect(split.getSnapshot().chunks.map((chunk) => chunk.closed)).toEqual([true, false])
  })

  test('no chunk holds a sentence of four characters or more and then more, timed or not, on every hand-checked Chinese text', () => {
    const { core } = createTestCore()
    const samples = [
      ...PUNCTUATED.map((item) => item.pieces.map(([zh]) => zh).join('')),
      ...[DINNER, CLEANING, BILLS, EVENING].flatMap((conversation) => conversation.map((turn) => (turn.speaker === 'roommate' ? turn.text : turn.translation))),
      ...SENTENCES_DEV,
      ...SENTENCES_TEST,
    ]
    const offenders: string[] = []
    let chunks = 0
    for (const [n, text] of samples.entries()) {
      // The worst case for a sentence join: the whole text arrives in one timed batch.
      const line = core.createLiveLine(`s${n}`)
      line.update(text, { at: 1000 })
      line.update(text, { at: 1500, final: true })
      const live = line.getSnapshot().chunks.map((chunk) => chunk.secondary.text)
      const history = chunkFinal(text, analyzer.split(text)).map((range) => text.slice(range.start, range.end))
      expect([text, live]).toEqual([text, history])
      for (const chunk of history) {
        chunks++
        for (let i = 0; i < chunk.length - 1; i++) {
          if (!'。？！；?!;…'.includes(chunk[i]!) || '。？！；?!;…」』”"’）)'.includes(chunk[i + 1]!)) continue
          if (countChars(chunk, 0, i) >= CHUNK_RULES.minChars) offenders.push(chunk)
        }
      }
    }
    report(`one sentence per chunk: ${samples.length} hand-checked texts, ${chunks} chunks, ${offenders.length} holding a sentence of ${CHUNK_RULES.minChars}+ characters and more; Live and History split alike`)
    expect(offenders).toEqual([])
  })

  test("the paragraph streamed on the design's timing: chunks, English groups, timing and read-by", () => {
    const { core } = createTestCore()
    for (const timed of [true, false]) {
      const { line, right } = streamParagraph(core, timed)
      const chunks = line.getSnapshot().chunks
      expect(chunks.map((chunk) => chunk.secondary.text)).toEqual(PARA_CHUNKS)
      report(`paragraph streamed in 1 s batches${timed ? ' with times' : ' without times'}: ${right}/16 chunks with exactly their English`)
      for (const [k, chunk] of chunks.entries()) if (leadOf(chunk) !== PARA_EN[k]) report(`  ${k + 1}: ${JSON.stringify(leadOf(chunk))}`)
      if (!timed) continue
      const model = designTimeline()
      const rows = chunks.map((chunk, k) => {
        const t = chunk.timing
        return `${k + 1}: open ${(t.openedAt / 1000).toFixed(1)} (design ${model[k]!.open.toFixed(1)}), lead ${t.leadFirstAt === null ? '-' : (t.leadFirstAt / 1000).toFixed(1)}–${t.leadDoneAt === null ? '-' : (t.leadDoneAt / 1000).toFixed(1)}, read-by ${t.readBy === null ? '-' : (t.readBy / 1000).toFixed(1)} (design ${model[k]!.readBy.toFixed(1)})`
      })
      report(`  per chunk (s):\n  ${rows.join('\n  ')}`)
      for (const [k, chunk] of chunks.entries()) {
        expect(chunk.timing.saidClosedAt).not.toBeNull()
        // 让他进去看看？ shares the English of the chunk before it ("…and let him in to take a look?"): nothing of its own to read.
        if (leadOf(chunk) === '') {
          expect(PARA_CHUNKS[k]).toBe('让他进去看看？')
          expect(chunk.timing.readBy).toBeNull()
          continue
        }
        expect(chunk.timing.readBy).not.toBeNull()
        // Within the 1 s batching of the design's own model.
        expect(Math.abs(chunk.timing.readBy! / 1000 - model[k]!.readBy)).toBeLessThan(2.1)
      }
      expect(right).toBeGreaterThanOrEqual(13)
    }
  })
})

describe('settled text on the paragraph (gap 3)', () => {
  test("how soon each English word is settled, against waiting for its chunk's line to be done", () => {
    const { core } = createTestCore()
    let t = 0
    const words = PARA_WORDS.map((word) => {
      t += [...word.replace(/[，。？]/g, '')].length / PT.cps
      const appear = t + PT.zhLag
      t += /[。？！]$/.test(word) ? PT.sentence : /[，]$/.test(word) ? PT.clause : 0
      return { word, appear }
    })
    const model = designTimeline()
    const english = model.flatMap((chunk, k) => PARA_EN[k]!.split(' ').map((word, i) => ({ word, at: chunk.enAt[i]! })))
    const line = core.createLiveLine('para-settled')
    const end = Math.ceil(english[english.length - 1]!.at) + 1
    // Per English display word (by id): when its text arrived, when it was settled, when its line was done.
    const seen = new Map<string, { arrived: number; settled?: number; done?: number }>()
    const look = (second: number) => {
      for (const chunk of line.getSnapshot().chunks) {
        if (chunk.lead.language !== 'en') continue
        for (const word of displayWords(chunk.lead)) {
          const entry = seen.get(word.id) ?? { arrived: second }
          if (word.settled) entry.settled ??= second
          if (chunk.lead.done) entry.done ??= second
          seen.set(word.id, entry)
        }
      }
    }
    for (let second = 1; second <= end; second++) {
      const at = second * 1000
      line.update(words.filter((word) => word.appear <= second).map((word) => word.word).join(''), { at })
      line.updateEnglish(english.filter((word) => word.at <= second).map((word) => word.word).join(' '), { at })
      look(second)
    }
    line.update(PARA_WORDS.join(''), { final: true, at: (end + 1) * 1000 })
    line.updateEnglish(PARA_EN.join(' '), { final: true, at: (end + 1) * 1000 })
    look(end + 1)
    const lags = (pick: (entry: { arrived: number; settled?: number; done?: number }) => number | undefined) =>
      [...seen.values()]
        .map((entry) => (pick(entry) ?? end + 1) - entry.arrived)
        .sort((a, b) => a - b)
    const settled = lags((entry) => entry.settled)
    const done = lags((entry) => entry.done)
    const q = (list: number[], p: number) => list[Math.min(list.length - 1, Math.floor(list.length * p))]!
    const early = [...seen.values()].filter((entry) => entry.settled !== undefined && (entry.done === undefined || entry.settled < entry.done)).length
    report(`paragraph, 1 s batches: English words settled after arriving p50 ${q(settled, 0.5)} s, p90 ${q(settled, 0.9)} s; their line done p50 ${q(done, 0.5)} s, p90 ${q(done, 0.9)} s; ${early}/${seen.size} words settled before their line was done`)
    expect(q(settled, 0.5)).toBeLessThanOrEqual(q(done, 0.5))
    expect(early).toBeGreaterThan(seen.size / 3)
  })
})

describe('acknowledgements on the line (11.11)', () => {
  test('placed only when its chunk closes, merged per gap, never moving a chunk', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('h1')
    line.update('我给房东打了三次电话，他一直')
    expect(line.currentChunk()).toBe(1)
    line.addAck({ id: 'a1', text: 'oh no', language: 'en', chunk: 1 })
    line.addAck({ id: 'a2', text: 'seriously?', language: 'en', chunk: 1 })
    line.addAck({ id: 'a3', text: 'oh no', language: 'en', chunk: 1 })
    const open = line.getSnapshot().chunks[1]!
    expect(open.ack).toBeNull()
    line.update('我给房东打了三次电话，他一直没接。后来')
    const closed = line.getSnapshot().chunks[1]!
    expect(closed.ack).toMatchObject({ text: 'seriously? · oh no', language: 'en', grew: false })
    expect(closed.secondary.text).toBe('他一直没接。')
    // An upgrade after placement leaves the line exactly as it is.
    expect(line.upgradeAck('a2')).toBe(true)
    expect(line.getSnapshot().chunks[1]!.ack!.text).toBe('seriously? · oh no')
    // Before placement, an upgrade removes it: it is never drawn.
    line.addAck({ id: 'a4', text: '真的吗', language: 'zh', chunk: 2 })
    expect(line.upgradeAck('a4')).toBe(false)
    line.update('我给房东打了三次电话，他一直没接。后来王先生发微信说明天来修。', { final: true })
    expect(line.getSnapshot().chunks[2]!.ack).toBeNull()
  })
})

describe('quick view: how it sounds (14)', () => {
  test('one respelled line per Chinese line, with each syllable tone, cached per words array', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine()
    line.update('谢谢你，我们去 Costco 吧。', { final: true })
    const words = line.getSnapshot().chunks[0]!.secondary.words
    const sound = soundLine(words)
    expect(sound.words.map((word) => word.text)).toContain('Costco')
    const thanks = sound.words[0]!
    expect(thanks.syllables.length).toBe(2)
    expect(thanks.syllables.map((syllable) => syllable.tone)).toEqual([4, 5])
    expect(soundLine(words)).toBe(sound)
    expect(soundLine(words, 'pinyin').words[0]!.text).toBe('xièxie')
  })
})

/** Streams an owner's turn: the English said in 6-character batches, ZH's Chinese following about two batches behind. */
function streamOwner(core: LearningCore, testCase: ChunkCase): { groups: number; right: number; moves: number } {
  const en = testCase.pieces.map(([, e]) => e).join(' ')
  const zh = testCase.pieces.map(([z]) => z).join('')
  const line = core.createLiveLine(`owner-${testCase.name}`, { said: 'en' })
  const shown = new Map<number, string>()
  let moves = 0
  const check = () => {
    for (const chunk of line.getSnapshot().chunks) {
      if (!chunk.closed) continue
      const text = leadOf(chunk)
      const was = shown.get(chunk.index) ?? ''
      if (!text.startsWith(was)) moves++
      shown.set(chunk.index, text)
    }
  }
  const steps = Math.ceil(en.length / 6) + 4
  for (let k = 1; k <= steps; k++) {
    line.updateEnglish(en.slice(0, Math.min(en.length, 6 * k)))
    check()
    line.update(zh.slice(0, Math.max(0, Math.round((zh.length * (k - 2)) / (steps - 4)))))
    check()
  }
  line.updateEnglish(en, { final: true })
  line.update(zh, { final: true })
  check()
  // The fixture knows piece boundaries only, so English chunks are grouped up to each piece end they reach: a group is
  // right when its Chinese is exactly the Chinese of the pieces whose English it holds.
  const chunks = line.getSnapshot().chunks
  let at = 0
  const ends = testCase.pieces.map(([, e]) => {
    const start = en.indexOf(e, at)
    at = start + e.length
    return start + e.length
  })
  let right = 0
  let groups = 0
  let saidAt = 0
  let group = ''
  let piece = 0
  let expected = ''
  for (const chunk of chunks) {
    const said = chunk.secondary.text.trim()
    const end = en.indexOf(said, saidAt) + said.length
    saidAt = end
    group += leadOf(chunk)
    while (piece < ends.length && ends[piece]! <= end) expected += testCase.pieces[piece++]![0]
    if (piece > 0 && ends[piece - 1] === end) {
      groups++
      if (group === expected) right++
      group = ''
      expected = ''
    }
  }
  return { groups, right, moves }
}

interface ModelChunk {
  readonly open: number
  readonly readBy: number
}

/** The design's timeline (build.mjs `timeline`) for the paragraph: word times, chunk opening, English times, read-by. */
function designTimeline(): (ModelChunk & { from: number; to: number; enAt: number[] })[] {
  let t = 0
  const words = PARA_WORDS.map((word) => {
    const s0 = t
    t += [...word.replace(/[，。？]/g, '')].length / PT.cps
    const s1 = t
    t += /[。？！]$/.test(word) ? PT.sentence : /[，]$/.test(word) ? PT.clause : 0
    return { word, s0, s1, appear: s1 + PT.zhLag }
  })
  const out: (ModelChunk & { from: number; to: number; enAt: number[] })[] = []
  let w = 0
  for (const [k, chunk] of PARA_CHUNKS.entries()) {
    const from = w
    let text = ''
    while (text.length < chunk.length) text += words[w++]!.word
    const s0 = words[from]!.s0
    const s1 = words[w - 1]!.s1
    const en = PARA_EN[k]!.split(' ')
    const enAt = en.map((_, i) => s0 + PT.enLag + ((s1 - s0) * (i + 1)) / en.length)
    const need = Math.max(PT.readMin, PARA_EN[k]!.length / PT.readCps)
    out.push({ from, to: w, open: words[from]!.appear, readBy: Math.max(enAt[enAt.length - 1]! + PT.takeIn, enAt[0]! + need), enAt })
  }
  return out
}

/**
 * Streams the paragraph as the engine would: text in batches once a second,
 * the Chinese 0.9 s after it is spoken and the English 2 s behind the speech
 * it translates (the design's model).
 */
function streamParagraph(core: LearningCore, timed: boolean): { line: LiveLine; right: number } {
  let t = 0
  const words = PARA_WORDS.map((word) => {
    const s0 = t
    t += [...word.replace(/[，。？]/g, '')].length / PT.cps
    const s1 = t
    t += /[。？！]$/.test(word) ? PT.sentence : /[，]$/.test(word) ? PT.clause : 0
    return { word, appear: s1 + PT.zhLag }
  })
  const model = designTimeline()
  const english = model.flatMap((chunk, k) => PARA_EN[k]!.split(' ').map((word, i) => ({ word, at: chunk.enAt[i]! })))
  const line = core.createLiveLine(`para-${timed}`)
  const end = Math.ceil(english[english.length - 1]!.at) + 1
  for (let second = 1; second <= end; second++) {
    const at = second * 1000
    const zh = words.filter((word) => word.appear <= second).map((word) => word.word).join('')
    const en = english.filter((word) => word.at <= second).map((word) => word.word).join(' ')
    line.update(zh, timed ? { at } : undefined)
    line.updateEnglish(en, timed ? { at } : undefined)
  }
  const final = (end + 1) * 1000
  line.update(PARA_WORDS.join(''), { final: true, ...(timed ? { at: final } : {}) })
  line.updateEnglish(PARA_EN.join(' '), { final: true, ...(timed ? { at: final } : {}) })
  const chunks = line.getSnapshot().chunks
  const right = chunks.filter((chunk, k) => leadOf(chunk) === PARA_EN[k]).length
  return { line, right }
}
