import { describe, expect, test } from 'bun:test'
import { loadDictionary, MAX_MEANING_LENGTH, meaningInSentence } from '../index'
import { Analyzer } from '../analyzer'
import { decideSpotlight } from '../calm'
import { BLIND, BLIND2, BLIND3, BLIND4, BLIND5, DEV, GRAMMAR, TEST, type MeaningCase } from './fixtures/meanings'
import { report } from './helpers'

const dictionary = loadDictionary()
const analyzer = new Analyzer(dictionary)

function indexOf(testCase: MeaningCase): { tokens: ReturnType<Analyzer['split']>; index: number | undefined } {
  const tokens = analyzer.split(testCase.zh)
  const hits = tokens.flatMap((token, index) => (token.text === testCase.word ? [index] : []))
  return { tokens, index: hits[testCase.nth ?? 0] }
}

function score(set: readonly MeaningCase[], withTranslation: boolean): { right: number; misses: string[] } {
  let right = 0
  const misses: string[] = []
  for (const testCase of set) {
    const { tokens, index } = indexOf(testCase)
    if (index === undefined) {
      misses.push(`${testCase.zh} ${testCase.word} → split as ${tokens.map((token) => token.text).join(' ')}`)
      continue
    }
    const { meaning } = meaningInSentence(dictionary, tokens, index, withTranslation ? testCase.en : '')
    expect(meaning.length).toBeLessThanOrEqual(MAX_MEANING_LENGTH)
    if (testCase.ok.test(meaning)) right++
    else misses.push(`${testCase.zh} ${testCase.word} → ${meaning}`)
  }
  return { right, misses }
}

describe('meaning in this sentence', () => {
  test('hand-checked word-in-sentence set', () => {
    const lines: string[] = []
    for (const [name, set, floor] of [
      ['dev (rules written against it)', DEV, 0.95],
      ['test (written before the rules)', TEST, 0.95],
      ['blind (written after, untuned)', BLIND, 0.9],
      ['round-1 cases and grammar uses (rules written against it)', GRAMMAR, 0.97],
      ['round-1 blind (written after the round-1 rules, untuned; measured 116/132 and 114/132 without, 2026-12-07)', BLIND2, 0.85],
      ['round-2 blind (70 household sentences written after the round-2 rules, untuned; measured 61/70 and 58/70 without, 2026-12-07; seven targets moved to the word the splitter keeps in round 3)', BLIND3, 0.85],
      ['round-3 blind (78 household sentences written after the round-3 rules, untuned; measured 66/78 and 66/78 without, 2026-12-07; eight targets moved to the word the splitter keeps in round 3B)', BLIND4, 0.75],
      ['round-3B blind (80 household sentences written after the round-3B rules, untuned; measured 68/80 and 67/80 without, 2026-12-08)', BLIND5, 0.8],
    ] as const) {
      const offline = score(set, true)
      const bare = score(set, false)
      let firstGloss = 0
      for (const testCase of set) {
        const { tokens, index } = indexOf(testCase)
        if (index !== undefined && testCase.ok.test(tokens[index]!.gloss)) firstGloss++
      }
      lines.push(`${name}: ${offline.right}/${set.length} with the translation, ${bare.right}/${set.length} without, dictionary first gloss ${firstGloss}/${set.length}${offline.misses.length > 0 ? ` (misses: ${offline.misses.join('; ')})` : ''}${bare.misses.length > 0 ? ` (without the translation, misses: ${bare.misses.join('; ')})` : ''}`)
      expect(offline.right / set.length).toBeGreaterThanOrEqual(floor)
    }
    report(`meaning in sentence, offline:\n  ${lines.join('\n  ')}`)
  })

  test('the round-1 blind misses: 帮 helps, a 的 after a pronoun says whose, 最 + 好吃 is "the tastiest"', () => {
    const at = (zh: string, word: string, en = '') => {
      const tokens = analyzer.split(zh)
      const index = tokens.findIndex((token) => token.text === word)
      return index < 0 ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, en).meaning
    }
    expect(at('你帮我拿一下。', '帮', 'Hold this for me.')).toMatch(/help/)
    expect(at('这是我的。', '的', 'This is mine.')).toMatch(/'s/)
    expect(at('是你的吗？', '的', 'Is it yours?')).toMatch(/'s/)
    expect(at('是我昨天买的。', '的', 'I bought it yesterday.')).toBe('(emphasis)')
    expect(analyzer.split('这个最好吃。').map((t) => t.text)).toEqual(['这个', '最', '好吃', '。'])
    expect(analyzer.split('这件最好看了').map((t) => t.text)).toEqual(['这', '件', '最', '好看', '了'])
    expect(at('这个最好吃。', '最', 'This is the tastiest.')).toMatch(/most|-est/)
    // "Had better" before a verb phrase stays one word.
    expect(analyzer.split('你最好吃完再走').map((t) => t.text).slice(0, 3)).toEqual(['你', '最好', '吃完'])
    expect(analyzer.split('你最好吃点东西').map((t) => t.text)).toContain('最好')
  })

  test('他 is "he", 要 follows the translation, 了 by where it sits', () => {
    const at = (zh: string, word: string, en = '') => {
      const tokens = analyzer.split(zh)
      return meaningInSentence(dictionary, tokens, tokens.findIndex((token) => token.text === word), en).meaning
    }
    expect(at('他不在家。', '他')).toMatch(/^he\b/)
    expect(at('他不在家。', '他', "He's not home.")).toBe('he')
    expect(at('我要喝水。', '要', 'I want to drink water.')).toBe('to want')
    expect(at('明天要下雨了。', '要', "It's going to rain tomorrow.")).toBe('will; going to')
    expect(at('我做了红烧肉。', '了')).toBe('(completed action)')
    expect(at('下雨了。', '了')).toBe('(change: now)')
  })

  test('round-3 household meanings with no translation: 来 "let me", 刚 "just", 晚 "late", one-sense short glosses, names', () => {
    const at = (zh: string, word: string, nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    // 来 before a verb with a first-person subject: taking the job on.
    expect(at('我来洗碗。', '来')).toMatch(/let me|I'll/)
    expect(at('我来吧。', '来')).toMatch(/let me|I'll/)
    expect(at('我们来做饭吧。', '来')).toMatch(/let's|we'll/)
    expect(at('我来帮你。', '来')).toMatch(/let me|I'll/)
    expect(at('我来了。', '来')).toMatch(/come/)
    expect(at('他来北京了。', '来')).toMatch(/come/)
    expect(at('他来洗碗。', '来')).toMatch(/come/)
    // 刚 before a verb.
    expect(at('我刚回来。', '刚')).toMatch(/just/)
    expect(at('他刚出去。', '刚')).toMatch(/just/)
    expect(at('我刚吃完饭。', '刚')).toMatch(/just/)
    // 晚 after a verb of coming or going, before 了, after a degree word, before a verb.
    expect(at('我来晚了。', '晚')).toMatch(/late/)
    expect(at('他每天都很晚回家。', '晚')).toMatch(/late/)
    expect(at('太晚了，睡吧。', '晚')).toMatch(/late/)
    expect(at('我今天起晚了。', '晚')).toMatch(/late/)
    expect(at('晚上见。', '晚上')).toMatch(/evening|night/)
    // A short gloss never carries an unrelated second sense.
    expect(at('我要喝水。', '水')).toBe('water')
    // 小 or 老 + a surname is a person's name.
    expect(at('小林在吗？', '小林')).toMatch(/Xiao Lin.*name/)
    expect(at('小林在吗？', '小林')).not.toMatch(/Kobayashi/)
    expect(at('老王来了。', '老')).toMatch(/Lao Wang.*name/)
    expect(at('老王来了。', '王')).toMatch(/Lao Wang.*name/)
    expect(at('小李说他不来了。', '李')).toMatch(/Xiao Li.*name/)
    expect(at('给我一小张纸。', '张')).not.toMatch(/name/)
    expect(at('老师来了。', '老师')).toMatch(/teacher/)
    // 老 on its own: old, or always before a verb; never the dictionary's "prefix used before…".
    expect(at('我老了。', '老')).toMatch(/old/)
    expect(at('他老迟到。', '老')).toMatch(/always/)
    // Longer words the splitter keeps take the meaning the sentence uses.
    expect(at('我饿死了。', '饿死')).toMatch(/very hungry|starving/)
    expect(at('洗衣机里还有衣服。', '还有')).toMatch(/still/)
    expect(at('我把你的杯子打碎了。', '了')).toMatch(/complet/)
    expect(at('热水用完了。', '了')).toMatch(/complet/)
    // The spotlight treats both halves of a name as a name, never 王 "king" as a new word.
    const decision = decideSpotlight(analyzer.split('老王来了。'), {
      dictionary,
      state: () => 'new',
      heardBefore: () => 0,
      spotlit: () => ({ times: 0, lastAt: null }),
      now: 0,
      level: 0,
      turnsSinceSpotlight: null,
    })
    expect(decision.spotlight?.word).not.toBe('王')
    expect(decision.rejected.filter((item) => item.because === 'name').map((item) => item.word)).toEqual(['老', '王'])
  })

  test('round-3B: the fourth blind set\'s errors and missed names, with no translation', () => {
    const split = (zh: string) => analyzer.split(zh).map((t) => t.text)
    const at = (zh: string, word: string) => {
      const tokens = analyzer.split(zh)
      const index = tokens.findIndex((token) => token.text === word)
      return index < 0 ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    // 倒 dào before a thing pours or empties it; before a verb or a negation it is "actually".
    expect(at('今天轮到谁倒垃圾？', '倒')).toMatch(/pour|empty/)
    expect(at('你帮我倒杯水。', '倒')).toMatch(/pour/)
    expect(at('这个倒不错。', '倒')).toMatch(/actually/)
    // 穿 is "to wear" (the build's first sense).
    expect(at('天气冷了，多穿点。', '穿')).toMatch(/wear/)
    // 还 before 了 or ending its clause is huán "to give back"; hái otherwise.
    expect(analyzer.split('你借的书还了吗？').find((t) => t.text === '还')?.pinyin).toBe('huán')
    expect(at('你借的书还了吗？', '还')).toMatch(/give back|return/)
    expect(analyzer.split('什么时候还？').find((t) => t.text === '还')?.pinyin).toBe('huán')
    expect(analyzer.split('你还没吃饭吗？').find((t) => t.text === '还')?.pinyin).toBe('hái')
    expect(analyzer.split('我还要。').find((t) => t.text === '还')?.pinyin).toBe('hái')
    // 点 after a verb and before a noun is "a little": 买 点 菜, not 买 点菜 "to order dishes".
    expect(split('我去买点菜。')).toEqual(['我', '去', '买', '点', '菜', '。'])
    expect(at('我去买点菜。', '点')).toMatch(/little|some|bit/)
    expect(at('我去买点菜。', '菜')).toMatch(/grocer/)
    expect(split('你拿点钱。')).toEqual(['你', '拿', '点', '钱', '。'])
    expect(split('我去点菜。')).toContain('点菜')
    expect(split('我们点菜吧。')).toContain('点菜')
    expect(split('吃点心吧。')).toContain('点心')
    // After 把 + the object comes its verb: 门 锁上, not 门锁 "door lock" + 上.
    expect(split('他把门锁上了。')).toEqual(['他', '把', '门', '锁上', '了', '。'])
    expect(split('把门锁好。')).toEqual(['把', '门', '锁', '好', '。'])
    expect(split('给我一把椅子。')).toContain('椅子')
    expect(split('你把手机充电。')).toEqual(['你', '把', '手机', '充电', '。'])
    // Names: 小王家 is Xiao Wang's home, not 小 + 王家 "princely"; 小韩 is Xiao Han.
    expect(split('小王家在哪？').slice(0, 3)).toEqual(['小', '王', '家'])
    expect(at('小王家在哪？', '小')).toMatch(/Xiao Wang.*name/)
    expect(at('小韩来了。', '小')).toMatch(/Xiao Han.*name/)
    expect(at('小韩来了。', '韩')).toMatch(/Xiao Han.*name/)
    expect(split('小时候我住在北京。')).toContain('小时候')
  })

  // The same 163 cases through Gemini (`refineLines`) run in gemini-live.test.ts, with the real key.
})
