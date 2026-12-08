import { describe, expect, test } from 'bun:test'
import { Dictionary, loadDictionary, numberedToMarked, shortGloss } from '../index'
import { decodeOffset, encodeOffset, escapeNonAscii, unescapeNonAscii } from '../dict/format'
import { packDictionary } from '../dict/pack'
import { isVulgar, VULGAR_WORD } from '../sense'

describe('packed format', () => {
  test('offsets round-trip through base 64', () => {
    for (const value of [0, 1, 63, 64, 4095, 262143, 5_000_000, 16_777_215]) {
      expect(decodeOffset(encodeOffset(value), 0)).toBe(value)
    }
  })

  test('non-ASCII gloss text is escaped and restored', () => {
    const text = 'used in 什么, café, 𠀀'
    const escaped = escapeNonAscii(text)
    expect(/^[\x00-\x7f]*$/.test(escaped)).toBe(true)
    expect(unescapeNonAscii(escaped)).toBe(text)
  })

  test('a packed dictionary finds every word and nothing else', () => {
    const data = packDictionary([
      { word: '你好', readings: [{ pinyin: 'ni3 hao3', senses: ['hello; hi'] }], cost: 7, hsk: 1 },
      { word: '你', readings: [{ pinyin: 'ni3', senses: ['you'] }], cost: 4, hsk: 1 },
      { word: '好', readings: [{ pinyin: 'hao3', senses: ['good'] }, { pinyin: 'hao4', senses: ['to be fond of'] }], cost: 5 },
      { word: '吗', readings: [{ pinyin: 'ma5', senses: ['(question particle)'] }], cost: 5, particle: true },
      { word: '北京', readings: [{ pinyin: 'Bei3 jing1', senses: ['Beijing'] }], cost: 9, properOnly: true },
    ])
    const dictionary = new Dictionary(data)
    expect(dictionary.size).toBe(5)
    expect(dictionary.lookup('你好')?.readings[0]?.marked).toBe('nǐ hǎo')
    expect(dictionary.lookup('好')?.readings.map((reading) => reading.numbered)).toEqual(['hao3', 'hao4'])
    expect(dictionary.lookup('吗')?.particle).toBe(true)
    expect(dictionary.lookup('北京')?.properOnly).toBe(true)
    expect(dictionary.lookup('你好')?.hsk).toBe(1)
    expect(dictionary.lookup('他')).toBeUndefined()
    expect(dictionary.idAt('说你好吗', 1, 2)).toBe(dictionary.idOf('你好'))
    expect(dictionary.cost(dictionary.idOf('你'))).toBeCloseTo(4, 1)
    for (const word of ['你好', '你', '好', '吗', '北京']) expect(dictionary.wordOf(dictionary.idOf(word))).toBe(word)
  })
})

describe('bundled CC-CEDICT dictionary', () => {
  const dictionary = loadDictionary()

  test('has the everyday vocabulary', () => {
    expect(dictionary.size).toBeGreaterThan(100_000)
    for (const word of ['你好', '吃饭', '睡觉', '饺子', '冰箱', '房租', '洗衣机', '不客气', '没关系', '快递']) {
      expect(dictionary.has(word)).toBe(true)
    }
  })

  test('glosses are short English', () => {
    expect(dictionary.lookup('你好')?.gloss).toBe('hello')
    expect(dictionary.lookup('饺子')?.gloss).toMatch(/dumpling/)
    expect(dictionary.lookup('东西')?.gloss).toBe('thing')
    expect(shortGloss('to have a meal; to eat')).toBe('to have a meal')
  })

  test('multi-reading characters default to the everyday reading', () => {
    const first = (word: string) => dictionary.lookup(word)?.readings[0]?.numbered
    expect(first('了')).toBe('le5')
    expect(first('得')).toBe('de5')
    expect(first('行')).toBe('xing2')
    expect(first('长')).toBe('chang2')
    expect(first('还')).toBe('hai2')
    expect(first('觉')).toBe('jue2')
    expect(first('都')).toBe('dou1')
    expect(first('着')).toBe('zhe5')
    expect(first('东西')).toBe('dong1 xi5')
    expect(first('银行')).toBe('yin2 hang2')
    expect(first('睡觉')).toBe('shui4 jiao4')
    expect(first('长大')).toBe('zhang3 da4')
  })

  test('keeps every reading with its own meaning', () => {
    const readings = dictionary.lookup('行')!.readings.map((reading) => reading.marked)
    expect(readings).toContain('xíng')
    expect(readings).toContain('háng')
    expect(dictionary.lookup('得')!.readings.find((reading) => reading.numbered === 'dei3')?.senses[0]).toMatch(/must|have to/)
  })

  test('flags particles and HSK levels', () => {
    for (const particle of ['的', '了', '吗', '呢', '吧', '啊']) expect(dictionary.lookup(particle)?.particle).toBe(true)
    expect(dictionary.lookup('吃饭')?.particle).toBe(false)
    expect(dictionary.lookup('爱')?.hsk).toBe(1)
    expect(dictionary.idsWithHsk([1, 2]).length).toBeGreaterThan(280)
  })

  test('the data string is pure ASCII so Hermes stores it at one byte per character', () => {
    const data = dictionary.data
    for (const text of [data.data, data.offsets, data.cost, data.meta]) {
      let ascii = true
      for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 127) ascii = false
      expect(ascii).toBe(true)
    }
  })

  test('tone marks follow pinyin placement rules', () => {
    expect(numberedToMarked('lu:4 se4')).toBe('lǜ sè')
    expect(numberedToMarked('liu2 xue2')).toBe('liú xué')
    expect(numberedToMarked('gui4')).toBe('guì')
    expect(numberedToMarked('zou3')).toBe('zǒu')
    expect(numberedToMarked('ma5')).toBe('ma')
    expect(numberedToMarked('Bei3 jing1')).toBe('Běi jīng')
    expect(numberedToMarked('er4')).toBe('èr')
  })
})

describe('default reading of a character on its own', () => {
  // Found by tools/dict/audit-readings.ts against Unihan kMandarin (2026-12-07): the build used to
  // prefer the reading with the most CC-CEDICT senses, so 雨 came out as the literary yù.
  const SPOKEN: [string, string][] = [
    ['雨', 'yǔ'], ['南', 'nán'], ['衣', 'yī'], ['卡', 'kǎ'], ['吓', 'xià'], ['症', 'zhèng'], ['趟', 'tàng'],
    ['与', 'yǔ'], ['壳', 'ké'], ['咋', 'zǎ'], ['涨', 'zhǎng'], ['扛', 'káng'], ['溜', 'liū'], ['喷', 'pēn'],
    ['脏', 'zāng'], ['幢', 'zhuàng'], ['子', 'zǐ'], ['率', 'lǜ'], ['混', 'hùn'], ['钻', 'zuān'], ['荷', 'hé'],
  ]
  test('common characters read as they are said on their own', () => {
    const wrong = SPOKEN.filter(([char, pinyin]) => loadDictionary().lookup(char)?.readings[0]?.marked !== pinyin)
    expect(wrong).toEqual([])
  })

  test('the 301st to 600th most heard words lead with their everyday sense (round 3B review)', () => {
    const d = loadDictionary()
    expect(d.lookup('穿')?.gloss).toBe('to wear')
    expect(d.lookup('倒')?.readings[0]?.senses[0]).toMatch(/^to pour out/)
    expect(d.lookup('话')?.gloss).toBe('words')
    expect(d.lookup('妻子')?.readings[0]?.marked).toBe('qī zi')
    expect(d.lookup('外面')?.gloss).toBe('outside')
  })

  test('no sense is a note on pronunciation ("outside for this sense)", "Beijing pr.")', () => {
    const d = loadDictionary()
    const notes: string[] = []
    for (let id = 0; id < d.size; id++) {
      for (const reading of d.entry(id).readings) {
        for (const sense of reading.senses) if (/for this sense|^(\S+\.? )?pr\.$/.test(sense)) notes.push(`${d.wordOf(id)}: ${sense}`)
      }
    }
    expect(notes).toEqual([])
  })

  test('merged written forms: every form keeps its first sense, and an old form with no heard word does not lead (round 4)', () => {
    const d = loadDictionary()
    const senses = (word: string) => d.lookup(word)?.readings[0]?.senses ?? []
    // 困 merges 困 "to trap" and 睏 "sleepy"; 药 merges 葯 "leaf of the iris" and 藥 "medicine".
    expect(senses('困')[0]).toMatch(/^sleepy/)
    expect(senses('困').join(' / ')).toMatch(/to trap/)
    expect(senses('药')[0]).toMatch(/^medicine/)
    expect(senses('考')[0]).not.toMatch(/to beat/)
    expect(senses('证')[0]).not.toMatch(/admonish/)
    expect(senses('喂')[0]).toMatch(/^hey/)
    expect(senses('咸')[0]).toMatch(/salt/)
  })

  test('a long sense has a short head that ends where a phrase ends (round 4)', () => {
    const d = loadDictionary()
    // 外卖 led with "(of a restaurant) to provide a takeout or home delivery meal", cut to "to provide a takeout or…".
    expect(d.lookup('外卖')?.readings[0]?.senses[0]).toMatch(/^takeout/)
    expect(d.lookup('层')?.readings[0]?.senses[0]).toBe('to pile on top (of one another)')
    expect(d.lookup('元宵节')?.readings[0]?.senses[0]).toMatch(/^Lantern Festival \(/)
    // An override's parts are not listed again after it.
    const tai = d.lookup('台')?.readings[0]?.senses ?? []
    expect(tai.filter((sense) => sense === 'platform')).toEqual([])
  })

  test('a first sense that only points at another entry shows that entry\'s meaning (round 4B)', () => {
    const d = loadDictionary()
    // "erhua variant of 等一会", "see 他妈的", "variant of 干嘛", "abbr. for 体格检查" are not meanings.
    expect(d.lookup('等一会儿')?.readings[0]?.senses[0]).toMatch(/wait/i)
    // 妈的 follows "see 他妈的" to "(taboo curse) damn it!": a vulgar sense, shown after "(vulgar word)" (round 5).
    expect(d.lookup('妈的')?.readings[0]?.senses).toEqual(['(vulgar word)', '(vulgar) damn it!'])
    expect(d.lookup('干吗')?.readings[0]?.senses[0]).toMatch(/what/)
    expect(d.lookup('体检')?.readings[0]?.senses[0]).toMatch(/physical exam/)
    expect(d.lookup('玩意儿')?.readings[0]?.senses[0]).toMatch(/toy|thing/)
    // No heard word or HSK word leads with a pointer, except where CC-CEDICT has no entry for the target.
    const pointer = /^((old|archaic|ancient|erhua|Japanese|unofficial|erroneous|Taiwan) )*variant of \p{Script=Han}|^see \p{Script=Han}|^abbr\. (for|of|to) \p{Script=Han}|^same as \p{Script=Han}/u
    const left: string[] = []
    for (let id = 0; id < d.size; id++) {
      if (d.cost(id) >= 14 && d.hsk(id) === 0) continue
      for (const reading of d.entry(id).readings) if (pointer.test(reading.senses[0] ?? '')) left.push(`${d.wordOf(id)}: ${reading.senses[0]}`)
    }
    expect(left).toEqual(['面的: abbr. of 面包车的士'])
  })

  test('no reading leads with a vulgar sense; vulgar senses stay last, marked (round 5)', () => {
    const d = loadDictionary()
    const leading: string[] = []
    let marked = 0
    for (let id = 0; id < d.size; id++) {
      for (const reading of d.entry(id).readings) {
        const [first, ...rest] = reading.senses
        if (first !== undefined && first !== VULGAR_WORD && isVulgar(first)) leading.push(`${d.wordOf(id)} ${reading.numbered}: ${first}`)
        // Every vulgar sense carries the mark, after every sense that is not vulgar.
        const vulgarAt = rest.findIndex(isVulgar)
        if (vulgarAt >= 0) {
          marked++
          expect(rest.slice(vulgarAt).every((sense) => sense.startsWith('(vulgar) '))).toBe(true)
        }
      }
    }
    expect(leading).toEqual([])
    expect(marked).toBeGreaterThan(80)
    // 草 cǎo "grass"; its cào reading (a pointer to 肏) leads with the label, the sense marked.
    expect(d.lookup('草')?.gloss).toBe('grass')
    expect(d.lookup('草')?.readings[1]?.senses).toEqual([VULGAR_WORD, '(vulgar) to fuck'])
    // Only the vulgar part of a sense goes: 拉屎 "to defecate; to crap", "to shit" marked; names and plants stay.
    expect(d.lookup('拉屎')?.readings[0]?.senses).toEqual(['to defecate; to crap', '(vulgar) to shit'])
    expect(d.lookup('银柳')?.gloss).toMatch(/pussy willow/)
    expect(d.lookup('迪克')?.gloss).toBe('Dick')
  })

  test('days of the week are written in lower case and are not names (round 5)', () => {
    const d = loadDictionary()
    for (const word of ['星期一', '星期天', '周一', '周日', '礼拜六']) {
      expect(d.lookup(word)?.readings[0]?.numbered).toMatch(/^[a-z]/)
      expect(d.lookup(word)?.properOnly).toBe(false)
    }
    expect(d.lookup('周日')?.gloss).toBe('Sunday')
    expect(d.lookup('星期一')?.readings[0]?.marked).toBe('xīng qī yī')
  })

  test('words keep their own reading of the character', () => {
    const d = loadDictionary()
    expect(d.lookup('下雨')?.readings[0]?.marked).toBe('xià yǔ')
    expect(d.lookup('心脏')?.readings[0]?.marked).toBe('xīn zàng')
    expect(d.lookup('当天')?.readings[0]?.marked).toBe('dàng tiān')
  })
})
