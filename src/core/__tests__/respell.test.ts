import { describe, expect, test } from 'bun:test'
import { Analyzer, DEFAULT_READING_AID, MANDARIN_SYLLABLES, loadDictionary, readingAidLines, respellPlain, respellSyllable, splitSyllable } from '../index'

const analyzer = new Analyzer(loadDictionary())
const stripMarks = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')

/** Household words with the respelling expected from the rules, checked by hand. Tone marks are compared separately. */
const HOUSEHOLD: readonly (readonly [string, string])[] = [
  ['你好', 'nee-how'], ['谢谢', 'shyeh-shyeh'], ['饺子', 'jyow-dz'], ['去', 'chyew'], ['吃', 'chr'],
  ['中国', 'joong-gwaw'], ['人', 'run'], ['水', 'shway'], ['六', 'lyoh'], ['钱', 'chyen'],
  ['我们', 'waw-mun'], ['吃饭', 'chr-fahn'], ['睡觉', 'shway-jyow'], ['冰箱', 'beeng-shyahng'], ['厨房', 'choo-fahng'],
  ['房租', 'fahng-dzoo'], ['洗衣机', 'shee-ee-jee'], ['垃圾', 'lah-jee'], ['衣服', 'ee-foo'], ['洗澡', 'shee-dzow'],
  ['厕所', 'tsuh-swaw'], ['卫生间', 'way-shung-jyen'], ['客厅', 'kuh-teeng'], ['卧室', 'waw-shr'], ['门', 'mun'],
  ['钥匙', 'yow-shr'], ['空调', 'koong-tyow'], ['热水', 'ruh-shway'], ['电费', 'dyen-fay'], ['快递', 'kwye-dee'],
  ['外卖', 'wye-mye'], ['超市', 'chow-shr'], ['买菜', 'mye-tsye'], ['做饭', 'dzwaw-fahn'], ['米饭', 'mee-fahn'],
  ['面条', 'myen-tyow'], ['鸡蛋', 'jee-dahn'], ['牛奶', 'nyoh-nye'], ['水果', 'shway-gwaw'], ['好吃', 'how-chr'],
  ['喜欢', 'shee-hwahn'], ['明天', 'meeng-tyen'], ['今天', 'jeen-tyen'], ['晚上', 'wahn-shahng'], ['早上', 'dzow-shahng'],
  ['周末', 'joh-maw'], ['朋友', 'pung-yoh'], ['不客气', 'boo-kuh-chee'], ['没关系', 'may-gwahn-shee'], ['对不起', 'dway-boo-chee'],
  ['不好意思', 'boo-how-ee-ss'], ['什么', 'shun-muh'], ['怎么样', 'dzun-muh-yahng'], ['为什么', 'way-shun-muh'], ['知道', 'jr-dow'],
  ['可以', 'kuh-ee'], ['需要', 'shyew-yow'], ['帮忙', 'bahng-mahng'], ['休息', 'shyoh-shee'], ['打扫', 'dah-sow'],
  ['收拾', 'shoh-shr'], ['安静', 'ahn-jeeng'], ['舒服', 'shoo-foo'], ['感冒', 'gahn-mow'], ['医生', 'ee-shung'],
  ['电话', 'dyen-hwah'], ['手机', 'shoh-jee'], ['密码', 'mee-mah'], ['银行', 'een-hahng'], ['学习', 'shyweh-shee'],
  ['全部', 'chywen-boo'], ['春天', 'chwun-tyen'], ['准备', 'jwun-bay'], ['窗户', 'chwahng-hoo'], ['广告', 'gwahng-gow'],
  ['快乐', 'kwye-luh'], ['自己', 'dz-jee'], ['熊猫', 'shyoong-mow'], ['儿子', 'ar-dz'], ['一点儿', 'ee-dyenr'],
  ['月亮', 'yweh-lyahng'], ['女儿', 'nyew-ar'], ['绿色', 'lyew-suh'], ['云', 'yewn'], ['远', 'ywen'],
  ['军人', 'jyewn-run'], ['日本', 'rr-bun'], ['肉', 'roh'], ['软', 'rwahn'], ['四', 'ss'],
  ['次', 'ts'], ['五', 'woo'], ['外', 'wye'], ['晚', 'wahn'], ['问', 'wun'],
  ['王', 'wahng'], ['鱼', 'yew'], ['有', 'yoh'], ['要', 'yow'], ['也', 'yeh'],
  ['爱', 'eye'], ['饿', 'uh'], ['哦', 'aw'], ['二', 'ar'], ['帅', 'shwye'],
  ['嘴', 'dzway'], ['岁', 'sway'],
]

describe('respelling table', () => {
  test('covers every Mandarin syllable', () => {
    expect(MANDARIN_SYLLABLES.length).toBeGreaterThanOrEqual(410)
    for (const syllable of MANDARIN_SYLLABLES) {
      const respelling = respellPlain(syllable)
      expect(respelling.length).toBeGreaterThan(0)
      expect(/^[a-z]+$/.test(respelling)).toBe(true)
      if (!['m', 'n', 'ng', 'hm', 'hng', 'r', 'ê'].includes(syllable)) expect(splitSyllable(syllable)).toBeDefined()
    }
  })

  test('never uses a letter in its pinyin-only sense', () => {
    for (const syllable of MANDARIN_SYLLABLES) {
      const respelling = respellPlain(syllable)
      expect(respelling).not.toMatch(/[xq]/)
      expect(respelling).not.toMatch(/zh/)
      expect(respelling).not.toMatch(/c(?!h)/)
      expect(respelling).not.toMatch(/ui|iu|ian/)
      // The "uh" vowel of de, ge, he, zhe… is spelled "uh", never a bare e.
      if (splitSyllable(syllable)?.final === 'e') expect(respelling).toMatch(/uh$/)
    }
  })

  test('syllables that sound different never share a respelling', () => {
    const seen = new Map<string, string>()
    const collisions: string[] = []
    for (const syllable of MANDARIN_SYLLABLES) {
      const respelling = respellPlain(syllable)
      const other = seen.get(respelling)
      if (other !== undefined) collisions.push(`${other}/${syllable}=${respelling}`)
      seen.set(respelling, syllable)
    }
    expect(collisions).toEqual([])
  })

  test('the four tones survive as marks, on the last letter when there is no vowel', () => {
    expect([1, 2, 3, 4].map((tone) => respellSyllable('xie', tone as 1))).toEqual(['shyēh', 'shyéh', 'shyěh', 'shyèh'])
    expect(respellSyllable('chi', 1)).toBe('chr̄')
    expect(respellSyllable('si', 4)).toBe('ss̀')
    expect(respellSyllable('zi', 3)).toBe('dž')
    expect(respellSyllable('ma', 5)).toBe('mah')
    expect(respellSyllable('Bei', 3)).toBe('Bǎy')
  })
})

describe('respelling in sentences', () => {
  test('household words', () => {
    const wrong: string[] = []
    for (const [word, expected] of HOUSEHOLD) {
      const actual = stripMarks(analyzer.respelling(word)).toLowerCase().replace(/ /g, '-')
      if (actual !== expected) wrong.push(`${word}: want ${expected}, got ${actual}`)
    }
    expect(HOUSEHOLD.length).toBeGreaterThanOrEqual(80)
    expect(wrong).toEqual([])
  })

  test('tone marks follow the spoken tone changes', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['谢谢', 'shyèh-shyeh'],
      ['你好', 'née-hǒw'],
      ['饺子', 'jyǒw-dz'],
      ['去', 'chyèw'],
      ['中国', 'Jōong-gwáw'], // proper nouns keep their capital
      ['水', 'shwǎy'],
      ['钱', 'chyén'],
      ['六', 'lyòh'],
      ['吃', 'chr̄'],
      ['不是', 'bóo-shr̀'],
      ['一个', 'ée-guh'],
      ['一起', 'èe-chěe'],
      ['我很好', 'wǎw hún hǒw'],
      ['好不好', 'hǒw-boo-hǒw'],
    ]
    for (const [text, expected] of cases) expect(analyzer.respelling(text)).toBe(expected.normalize('NFC'))
  })

  test('per-syllable readings carry pinyin, respelling and spoken tone', () => {
    expect(analyzer.syllables('你好')).toEqual([
      { pinyin: 'ní', respelling: 'née', tone: 2 },
      { pinyin: 'hǎo', respelling: 'hǒw', tone: 3 },
    ])
    const token = analyzer.split('谢谢').find((item) => item.text === '谢谢')!
    expect(token.respelling).toBe('shyèh-shyeh')
    expect(token.readings.map((reading) => reading.tone)).toEqual([4, 5])
    expect(loadDictionary().lookup('你好')!.readings[0]!.respelling).toBe('něe-hǒw')
  })

  test('reading-aid setting', () => {
    const token = analyzer.split('谢谢').find((item) => item.text === '谢谢')!
    expect(DEFAULT_READING_AID).toBe('respelling')
    expect(readingAidLines(token, 'respelling')).toEqual(['shyèh-shyeh'])
    expect(readingAidLines(token, 'pinyin')).toEqual(['xièxie'])
    expect(readingAidLines(token, 'both')).toEqual(['shyèh-shyeh', 'xièxie'])
    expect(readingAidLines(token, 'none')).toEqual([])
  })
})
