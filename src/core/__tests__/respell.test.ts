import { describe, expect, test } from 'bun:test'
import { Analyzer, DEFAULT_READING_AID, MANDARIN_SYLLABLES, loadDictionary, readingAidLines, respellSyllable, splitSyllable } from '../index'

const analyzer = new Analyzer(loadDictionary())

/**
 * Household words and phrases with the respelling checked by hand (the list in
 * docs/learning-core.md). Words are joined by spaces, syllables by hyphens.
 */
const HOUSEHOLD: readonly (readonly [string, string])[] = [
  ['谢谢', 'sheeyeh-sheeyeh'], ['你好', 'nee-how'], ['饺子', 'jeeyow-zuh'], ['吃饭', 'chur-fahn'], ['冰箱', 'bing-sheeyahng'],
  ['牛奶', 'neo-nigh'], ['过期', 'gwoh-chee'], ['红烧肉', 'hoong-shao-roh'], ['明天', 'ming-teeyen'], ['在家', 'zye-jeeyah'],
  ['一起', 'ee-chee'], ['打扫', 'dah-sao'], ['周末', 'joh-maw'], ['厨房', 'choo-fahng'], ['喝水', 'huh shway'],
  ['睡觉', 'shway-jeeyow'], ['没事', 'may-shur'], ['不用', 'boo-yoong'], ['对不起', 'dway-boo-chee'], ['再见', 'zye-jeeyen'],
  ['现在', 'sheeyen-zye'], ['钱', 'cheeyen'], ['去', 'chew'], ['人', 'run'], ['水', 'shway'],
  ['六', 'leo'], ['中国', 'joong-gwoh'], ['我们', 'woh-mun'], ['你们', 'nee-mun'], ['他们', 'tah-mun'],
  ['什么', 'shun-muh'], ['怎么样', 'zun-muh-yahng'], ['为什么', 'way-shun-muh'], ['知道', 'jur-dao'], ['可以', 'kuh-ee'],
  ['需要', 'shoe-yow'], ['帮忙', 'bahng-mahng'], ['休息', 'sheo-shee'], ['收拾', 'shoh-shur'], ['安静', 'ahn-jing'],
  ['舒服', 'shoo-foo'], ['感冒', 'gahn-mao'], ['医生', 'ee-shung'], ['电话', 'deeyen-hwah'], ['手机', 'shoh-jee'],
  ['密码', 'mee-mah'], ['银行', 'yin-hahng'], ['学习', 'shweh-shee'], ['全部', 'chwen-boo'], ['春天', 'chwun-teeyen'],
  ['准备', 'jwun-bay'], ['窗户', 'chwahng-hoo'], ['快乐', 'kwye-luh'], ['自己', 'zuh-jee'], ['熊猫', 'sheeyoong-mao'],
  ['儿子', 'ar-zuh'], ['一点儿', 'ee-deeyer'], ['月亮', 'yueh-leeyahng'], ['女儿', 'nue-ar'], ['绿色', 'lue-suh'],
  ['房租', 'fahng-zoo'], ['洗衣机', 'shee-ee-jee'], ['垃圾', 'lah-jee'], ['衣服', 'ee-foo'], ['洗澡', 'shee-zao'],
  ['厕所', 'tsuh-swoh'], ['卫生间', 'way-shung-jeeyen'], ['客厅', 'kuh-ting'], ['卧室', 'woh-shur'], ['门', 'mun'],
  ['钥匙', 'yow-shur'], ['空调', 'koong-teeyow'], ['热水', 'ruh-shway'], ['电费', 'deeyen-fay'], ['快递', 'kwye-dee'],
  ['外卖', 'why-my'], ['超市', 'chow-shur'], ['买菜', 'my-tsye'], ['做饭', 'zwoh-fahn'], ['米饭', 'mee-fahn'],
  ['面条', 'meeyen-teeyow'], ['鸡蛋', 'jee-dahn'], ['水果', 'shway-gwoh'], ['好吃', 'how-chur'], ['喜欢', 'shee-hwahn'],
  ['今天', 'jin-teeyen'], ['晚上', 'wahn-shahng'], ['早上', 'zao-shahng'], ['朋友', 'pung-yo'], ['不客气', 'boo-kuh-chee'],
  ['没关系', 'may-gwahn-shee'], ['不好意思', 'boo-how-ee-suh'], ['早饭', 'zao-fahn'], ['晚饭', 'wahn-fahn'], ['牛肉', 'neo-roh'],
  ['猪肉', 'joo-roh'], ['青菜', 'ching-tsye'], ['豆腐', 'doh-foo'], ['面包', 'meeyen-bao'], ['咖啡', 'kah-fay'],
  ['茶', 'chah'], ['啤酒', 'pee-jeo'], ['筷子', 'kwye-zuh'], ['碗', 'wahn'], ['锅', 'gwoh'],
  ['冷', 'lung'], ['累', 'lay'], ['饿', 'uh'], ['困', 'kwun'], ['回家', 'hway-jeeyah'],
  ['出去', 'choo-chew'], ['上班', 'shahng-bahn'], ['下班', 'sheeyah-bahn'], ['起床', 'chee-chwahng'], ['洗碗', 'shee-wahn'],
  ['拖地', 'twoh-dee'], ['开门', 'kye-mun'], ['声音', 'shung-yin'], ['一下', 'ee-sheeyah'], ['等一下', 'dung-ee-sheeyah'],
  ['好的', 'how duh'], ['不是', 'boo-shur'], ['对', 'dway'], ['没有', 'may-yo'], ['有空', 'yo-koong'],
  ['谁', 'shay'], ['哪里', 'nah-lee'], ['多少', 'dwoh-shao'], ['几点', 'jee-deeyen'], ['已经', 'ee-jing'],
  ['还没', 'high may'], ['马上', 'mah-shahng'], ['一会儿', 'ee-hwayr'], ['明白', 'ming-by'], ['听不懂', 'ting-boo-doong'],
  ['玩儿', 'wahr'], ['这儿', 'juhr'], ['学校', 'shweh-sheeyow'], ['工作', 'goong-zwoh'], ['生日', 'shung-rur'],
  ['星期', 'shing-chee'], ['年', 'neeyen'], ['块', 'kwye'], ['便宜', 'peeyen-ee'], ['贵', 'gway'],
  ['漂亮', 'peeyow-leeyahng'], ['厉害', 'lee-high'], ['加油', 'jeeyah-yo'], ['晚安', 'wahn-ahn'], ['欢迎', 'hwahn-ying'],
  ['请', 'ching'], ['小心', 'sheeyow-shin'], ['别', 'beeyeh'], ['说', 'shwoh'], ['想', 'sheeyahng'],
  ['要', 'yow'], ['会', 'hway'], ['给', 'gay'], ['找', 'jao'], ['住', 'joo'],
  ['穿', 'chwahn'], ['干净', 'gahn-jing'], ['乱', 'loowahn'], ['软', 'roowahn'], ['不错', 'boo-tswoh'],
  ['选', 'shwen'], ['学', 'shweh'], ['熊', 'sheeyoong'], ['女', 'nue'], ['旅游', 'lue-yo'],
  ['去年', 'chew-neeyen'], ['鱼', 'yoo'], ['院子', 'yuen-zuh'], ['运动', 'yoon-doong'], ['军', 'joon'],
]

const VOWEL = /[aeiouy]/
/** A consonant + y onset ("jyow", "shyeh" in v1). A final y as in "my", "why" is a vowel. */
const CONSONANT_Y = /^[^aeiouy]+y[aeiou]/

describe('respelling table', () => {
  test('every syllable is plain lowercase letters with a written vowel', () => {
    expect(MANDARIN_SYLLABLES.length).toBeGreaterThanOrEqual(410)
    for (const syllable of MANDARIN_SYLLABLES) {
      if (syllable === 'r') continue // erhua suffix, attaches to the syllable before
      const respelling = respellSyllable(syllable)
      expect(respelling).toMatch(/^[a-z]+$/)
      expect(respelling).toMatch(VOWEL)
      if (!['m', 'n', 'ng', 'hm', 'hng', 'ê'].includes(syllable)) expect(splitSyllable(syllable)).toBeDefined()
    }
  })

  test('no consonant + y onset, no vowel-less dz / ts, no letter in its pinyin-only sense', () => {
    for (const syllable of MANDARIN_SYLLABLES) {
      const respelling = respellSyllable(syllable)
      // A consonant + y onset glides into a vowel (jy-, shy-). A final "-ye" is a vowel spelling
      // (bye, dye, rye), which the owner reads right, so it is allowed: zye, kye, kwye.
      if (!/ye$/.test(respelling)) expect(respelling).not.toMatch(CONSONANT_Y)
      expect(respelling).not.toMatch(/dz/)
      expect(respelling).not.toMatch(/[xqü]/)
      expect(respelling).not.toMatch(/zh/)
      expect(respelling).not.toMatch(/c(?!h)/)
      expect(respelling).not.toMatch(/ui|iu|ian/)
      // The "uh" vowel of de, ge, he… is spelled "uh", never a bare e.
      if (splitSyllable(syllable)?.final === 'e') expect(respelling).toMatch(/uh$/)
    }
  })

  test('spellings that are English words with another sound are not used', () => {
    const traps = new Set(['low', 'tow', 'bow', 'row', 'sow', 'mow', 'show', 'read', 'lead', 'jung', 'shew', 'dz', 'ts', 'ss', 'rr'])
    for (const syllable of MANDARIN_SYLLABLES) expect(traps.has(respellSyllable(syllable))).toBe(false)
  })

  test('only these syllables share a spelling', () => {
    const bySpelling = new Map<string, string[]>()
    for (const syllable of MANDARIN_SYLLABLES) {
      const spelling = respellSyllable(syllable)
      bySpelling.set(spelling, [...(bySpelling.get(spelling) ?? []), syllable])
    }
    const shared = [...bySpelling].filter(([, list]) => list.length > 1).map(([spelling, list]) => `${spelling}=${list.join('/')}`)
    // Hums (n ng hng) and the buzzing vowel of zi ci si have no English spelling of their own.
    expect(shared.sort()).toEqual(['hung=heng/hng', 'oh=o/ou', 'suh=se/si', 'tsuh=ce/ci', 'un=en/n', 'ung=eng/ng', 'zuh=ze/zi'])
  })

  test('no tone in the spelling, no capitals, non-pinyin passes through', () => {
    expect(respellSyllable('Zhong')).toBe('joong')
    expect(respellSyllable('lü')).toBe('lue')
    expect(respellSyllable('lv')).toBe('lue')
    expect(respellSyllable('WiFi')).toBe('WiFi')
    expect(respellSyllable('3')).toBe('3')
  })
})

describe('respelling in sentences', () => {
  test('household words', () => {
    const wrong: string[] = []
    for (const [word, expected] of HOUSEHOLD) {
      const actual = analyzer.respelling(word)
      if (actual !== expected) wrong.push(`${word}: want ${expected}, got ${actual}`)
    }
    expect(HOUSEHOLD.length).toBeGreaterThanOrEqual(120)
    expect(wrong).toEqual([])
  })

  test('every respelling in a sentence is plain letters, hyphens and spaces', () => {
    const sentence = '谢谢你，我们一起去超市买菜吧！明天在家吃饺子，好不好？中国人说一点儿。'
    expect(analyzer.respelling(sentence)).toMatch(/^[a-z -]+$/)
  })

  test('tone lives in the per-syllable tone number, after the spoken tone changes', () => {
    expect(analyzer.syllables('你好')).toEqual([
      { pinyin: 'ní', respelling: 'nee', tone: 2 },
      { pinyin: 'hǎo', respelling: 'how', tone: 3 },
    ])
    const tones = (text: string) => analyzer.syllables(text).map((syllable) => syllable.tone)
    expect(tones('不是')).toEqual([2, 4])
    expect(tones('一起')).toEqual([4, 3])
    expect(tones('一个')).toEqual([2, 5])
    expect(tones('我很好')).toEqual([3, 2, 3])
    expect(tones('谢谢')).toEqual([4, 5])
    const token = analyzer.split('谢谢').find((item) => item.text === '谢谢')!
    expect(token.respelling).toBe('sheeyeh-sheeyeh')
    expect(token.readings.map((reading) => reading.respelling)).toEqual(['sheeyeh', 'sheeyeh'])
    expect(loadDictionary().lookup('你好')!.readings[0]!.respelling).toBe('nee-how')
  })

  test('erhua attaches to the syllable before and replaces its n', () => {
    expect(analyzer.respelling('一点儿')).toBe('ee-deeyer')
    expect(analyzer.respelling('玩儿')).toBe('wahr')
    expect(analyzer.respelling('哪儿')).toBe('nahr')
  })

  test('reading-aid setting', () => {
    const token = analyzer.split('谢谢').find((item) => item.text === '谢谢')!
    expect(DEFAULT_READING_AID).toBe('respelling')
    expect(readingAidLines(token, 'respelling')).toEqual(['sheeyeh-sheeyeh'])
    expect(readingAidLines(token, 'pinyin')).toEqual(['xièxie'])
    expect(readingAidLines(token, 'both')).toEqual(['sheeyeh-sheeyeh', 'xièxie'])
    expect(readingAidLines(token, 'none')).toEqual([])
  })
})
