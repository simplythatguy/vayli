import { describe, expect, test } from 'bun:test'
import { loadDictionary, MAX_MEANING_LENGTH, meaningInSentence } from '../index'
import { Analyzer } from '../analyzer'
import { COMMON_SURNAMES } from '../segment'
import { decideSpotlight } from '../calm'
import { BLIND, BLIND10, BLIND10_GROUPS, BLIND2, BLIND3, BLIND4, BLIND5, BLIND6, BLIND7, BLIND8, BLIND9, BLIND9_GROUPS, DEV, GRAMMAR, R7_FAMILIES, R9_FAMILIES, R9_FIX_FAMILIES, R9_TRANSLATION_OVER_RULE, TEST, type MeaningCase } from './fixtures/meanings'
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
      ['round-3B blind (80 household sentences written after the round-3B rules, untuned; measured 68/80 and 67/80 without, 2026-12-08; ten targets moved to the word the splitter keeps in round 4)', BLIND5, 0.8],
      ['round-4 blind (84 household sentences written after the round-4 rules, untuned; measured 77/84 and 77/84 without, 2026-12-08)', BLIND6, 0.75],
      ['round-5 blind (86 household sentences written after the round-5 rules)', BLIND7, 0.75],
      ['round-6 blind (85 household sentences, 100 cases, written after the round-6 rules; measured 91/100 and 90/100 without, 2026-12-08; five targets moved to the word the splitter gives)', BLIND8, 0.75],
      ['round-6B blind (120 household sentences in six groups, written after the round-6B rules; measured 92/120 and 86/120 without, 2026-12-08; nine targets moved to the word the splitter gives, three patterns written wrong)', BLIND9, 0.75],
      ['round-7 families (117 cases in seven families, written before running; measured 40/117 and 30/117 without, 2026-12-08; six targets moved to the word the splitter gives)', R7_FAMILIES.flatMap(([, cases]) => cases), 0.95],
      ['round-7 blind (120 household sentences in six groups, written after the round-7 families were fixed; measured 97/120 and 94/120 without, 2026-12-08; eleven targets moved to the word the splitter gives, one pattern written too narrow)', BLIND10, 0.9],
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

  test('round 4: the reviewers\' household errors and the fifth blind set\'s, with no translation', () => {
    const at = (zh: string, word: string, en = '', nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, en).meaning
    }
    const token = (zh: string, word: string) => analyzer.split(zh).find((t) => t.text === word)
    // 着 after can / cannot is zháo, a result reached or not; 不 between is unstressed. The respelling follows.
    expect(token('我睡不着。', '着')?.pinyin).toBe('zháo')
    expect(token('我睡不着。', '着')?.respelling).toBe(analyzer.split('着急')[0]!.readings[0]!.respelling)
    expect(token('我睡不着。', '不')?.pinyin).toBe('bu')
    expect(at('空调太吵了，我睡不着。', '着')).toMatch(/manage|succeed/)
    expect(token('他睡不着觉。', '觉')?.pinyin).toBe('jiào')
    expect(token('我坐着。', '着')?.pinyin).toBe('zhe')
    expect(token('他看着我。', '着')?.pinyin).toBe('zhe')
    // 困 is "sleepy" (睏, a merged written form; the build keeps every form's first sense).
    expect(at('我好困啊。', '困')).toMatch(/^sleepy/)
    // 一会儿 is a moment, whatever the English says.
    expect(at('我刚才睡了一会儿。', '一会儿', 'I took a short nap just now.')).toMatch(/moment/)
    expect(at('我刚才睡了一会儿。', '一会儿')).toMatch(/moment/)
    expect(at('一会儿见。', '一会儿')).toMatch(/moment/)
    // 热 before 一下, after 把, or before food is warming it up; 今天好热 stays hot.
    expect(at('我把菜热一下。', '热')).toMatch(/heat up|warm up/)
    expect(at('我去热饭。', '热')).toMatch(/heat up|warm up/)
    expect(at('今天好热。', '热')).toMatch(/^hot/)
    expect(at('天热了。', '热')).toMatch(/^hot/)
    // 修 repairs, 刷 scrubs, 轮到 is someone's turn, 外卖 is takeout.
    expect(at('洗衣机坏了，得叫人来修。', '修')).toMatch(/^to repair/)
    expect(at('锅还没刷呢。', '刷')).toMatch(/^to scrub/)
    expect(at('今天轮到你打扫卫生间。', '轮到')).toBe("to be someone's turn")
    expect(at('我饿了，点外卖吧。', '外卖')).toBe('takeout')
    // A measure word after 那/这/一 or a number shows what one of it is.
    expect(at('门口那双鞋是谁的？', '双')).toBe('pair')
    expect(at('我买了一件衣服。', '件')).toBe('item')
    expect(at('你拿两瓶啤酒。', '瓶')).toBe('bottle')
    expect(at('这本书是你的吗？', '本')).toMatch(/measure: books/)
    expect(at('我们双方都同意。', '双方')).not.toMatch(/pair/)
    // 的 right after 谁 asks whose.
    expect(at('门口那双鞋是谁的？', '的')).toMatch(/whose/)
    expect(at('这是谁的手机？', '的')).toMatch(/whose/)
    // 你要的东西我买到了: 要 is "want" and 了 a completed action (the 要 is inside "what you want").
    expect(at('你要的东西我买到了。', '要')).toBe('to want')
    expect(at('你要的东西我买到了。', '了')).toMatch(/complet/)
    expect(at('明天要下雨了。', '了')).toMatch(/about to/)
    // The short gloss carries no unrelated second sense.
    expect(at('水开了，你帮我关一下火。', '火')).toBe('fire')
    expect(at('多穿点，外面冷。', '外面')).toBe('outside')
    expect(at('我很累。', '累')).toMatch(/^tired/)
    // The round-4 blind set's two errors, fixed after it was scored: 饭好了 is ready, 门铃响了 is the bell ringing.
    expect(at('饭好了，快来吃。', '好')).toMatch(/ready|done/)
    expect(at('衣服好了。', '好')).toMatch(/ready|done/)
    expect(at('今天天气好了。', '好')).toMatch(/^good/)
    expect(at('这个好吃。', '好吃')).toMatch(/tasty|delicious|good/)
    expect(at('门铃响了。', '响')).toMatch(/ring|sound/)
  })

  test('round 4B: errors seen and not fixed in round 4, with no translation', () => {
    const at = (zh: string, word: string, nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    const token = (zh: string, word: string) => analyzer.split(zh).find((t) => t.text === word)
    // 快 before a verb in a command is "hurry"; with 了 after it is still "about to"; after a verb or 得 "fast".
    for (const zh of ['饭好了，快来吃。', '快去睡觉。', '快走吧。', '快吃吧，要凉了。', '你快回来。']) expect(at(zh, '快')).toMatch(/^hurry/)
    expect(at('冰箱里的牛奶快过期了。', '快')).toMatch(/about to|almost/)
    expect(at('车快来了。', '快')).toMatch(/about to|almost/)
    expect(at('他跑得快。', '快')).toMatch(/^fast/)
    // 了 after a result said right after its verb is a completed action; after a state on its own a change.
    expect(at('衣服淋湿了。', '了')).toMatch(/complet/)
    expect(at('碗洗干净了。', '了')).toMatch(/complet/)
    expect(at('杯子摔破了。', '了')).toMatch(/complet/)
    expect(at('天黑了。', '了')).toMatch(/change/)
    expect(at('门开了。', '了')).toMatch(/change/)
    expect(at('我得走了。', '了')).toMatch(/change/)
    // 得 opening its clause, or after a subject, before what is to be done, is děi "have to"; the respelling follows.
    for (const [zh, en] of [['洗衣机坏了，得叫人来修。', 'have to'], ['我得走了。', 'have to'], ['这个得修。', 'have to'], ['我的车得修。', 'have to']] as const) {
      expect(at(zh, '得')).toMatch(new RegExp(en))
      expect(token(zh, '得')?.pinyin).toMatch(/^d[ěé]i$/)
      expect(token(zh, '得')?.respelling).toBe(analyzer.split('我得走')[1]!.respelling)
    }
    expect(token('他跑得快。', '得')?.pinyin).toBe('de')
    expect(token('他急得哭了。', '得')?.pinyin).toBe('de')
    expect(token('我写得很好。', '得')?.pinyin).toBe('de')
    // 你好了吗 asks whether you are ready: 你 好 了 吗, not the greeting. The greeting with a particle stays whole.
    expect(analyzer.split('你好了吗？').map((t) => t.text)).toEqual(['你', '好', '了', '吗', '？'])
    expect(at('你好了吗？', '好')).toMatch(/ready|done/)
    expect(analyzer.split('你好吗？').map((t) => t.text)).toEqual(['你好', '吗', '？'])
    expect(analyzer.split('你好啊！').map((t) => t.text)).toEqual(['你好', '啊', '！'])
    // A word CC-CEDICT gives only as a pointer shows its target's meaning (the build), and 一块儿 is "together" before a verb.
    expect(at('你等一会儿。', '等一会儿')).toMatch(/wait/i)
    expect(at('这个好玩儿。', '好玩儿')).toMatch(/amusing|fun/)
    expect(at('我们一块儿去吧。', '一块儿')).toBe('together')
    expect(at('给我一块儿肉。', '一块儿')).toMatch(/piece/)
  })

  test("round 4: Opus's 30 household sentences (council r4 probe), no wrong meaning offline", () => {
    // Each sentence of run/council/r4-probes/probe.test.ts, with the words the reviewer named and the ones that were right.
    const at = (zh: string, word: string) => {
      const tokens = analyzer.split(zh)
      const index = tokens.findIndex((t) => t.text === word)
      return index < 0 ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    const expected: [string, string, RegExp][] = [
      ['我来洗碗。', '来', /let me|I'll/], ['我刚回来。', '刚', /just/], ['我来晚了。', '晚', /late/], ['你喝水吗？', '水', /^water$/],
      ['小林今天不在家。', '小林', /Xiao Lin/], ['倒垃圾了吗？', '倒', /pour|empty/], ['多穿点，外面冷。', '外面', /^outside$/],
      ['书还了吗？', '还', /give back|return/], ['我去买点菜。', '菜', /grocer/], ['他把门锁上了。', '锁上', /lock/],
      ['冰箱里的牛奶快过期了。', '快', /about to|almost/], ['你把空调关一下。', '关', /turn off|close/], ['我先去洗个澡。', '澡', /bath/],
      ['今天轮到你打扫卫生间。', '轮到', /someone's turn/], ['水开了，你帮我关一下火。', '火', /^fire$/], ['我的快递到了吗？', '到', /arrive/],
      ['这个菜有点咸。', '咸', /salty/], ['我们晚上一起包饺子吧。', '包饺子', /jiaozi|dumpling/], ['你别把湿毛巾放沙发上。', '湿', /wet/],
      ['电费这个月该交了。', '交', /hand over|pay|deliver/], ['洗衣机坏了，得叫人来修。', '修', /repair/], ['我明天早上要早起。', '早起', /get up early/],
      ['你小声一点，我室友在睡觉。', '在', /-ing/], ['锅还没刷呢。', '刷', /scrub|brush/], ['我把剩菜放冰箱了。', '剩菜', /leftover/],
      ['你吃过了没？', '过', /before|experienc/], ['门口那双鞋是谁的？', '双', /^pair$/], ['门口那双鞋是谁的？', '的', /whose/],
      ['灯别忘了关。', '忘', /forget/], ['我饿了，点外卖吧。', '外卖', /^takeout$/], ['垃圾袋用完了。', '用完', /used up/],
    ]
    const wrong = expected.filter(([zh, word, ok]) => !ok.test(at(zh, word))).map(([zh, word]) => `${zh} ${word} → ${at(zh, word)}`)
    expect(wrong).toEqual([])
    // No meaning in these sentences is cut off mid-phrase.
    for (const [zh] of expected) for (const [i, t] of analyzer.split(zh).entries()) expect(meaningInSentence(dictionary, analyzer.split(zh), i, '').meaning).not.toMatch(/…$/)
  })

  test("round 5: the reviewer's household errors (council round 5, A-3), with no translation", () => {
    const at = (zh: string, word: string, nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    const token = (zh: string, word: string) => analyzer.split(zh).find((t) => t.text === word)
    // 地 after 把 or 在, or opening its clause, is the floor (dì); 拖 with it is mopping. The adverb marker stays de.
    expect(at('我刚把地拖了。', '地')).toMatch(/floor/)
    expect(token('我刚把地拖了。', '地')?.pinyin).toBe('dì')
    expect(at('我刚把地拖了。', '拖')).toBe('to mop')
    expect(at('地拖了吗？', '地')).toMatch(/floor/)
    expect(at('地拖了吗？', '拖')).toBe('to mop')
    expect(token('他高兴地跳起来。', '地')?.pinyin).toBe('de')
    expect(token('慢慢地走。', '地')?.pinyin).toBe('de')
    expect(at('别拖了。', '拖')).not.toMatch(/mop/)
    // 等会儿 / 等一会儿 before what will be done is "in a moment"; ending its clause, "wait a moment".
    expect(analyzer.split('我等会儿再洗。').map((t) => t.text)).toEqual(['我', '等会儿', '再', '洗', '。'])
    expect(at('我等会儿再洗。', '等会儿')).toMatch(/in a moment|later/)
    expect(at('我等一会儿再洗。', '等一会儿')).toMatch(/in a moment|later/)
    expect(at('等会儿我们去吃饭。', '等会儿')).toMatch(/in a moment|later/)
    expect(at('你等一会儿。', '等一会儿')).toMatch(/wait/)
    expect(at('你等会儿啊。', '等会儿')).toMatch(/wait/)
    // 下周一: next + Monday, 一 read yī; weekdays are written in lower case.
    expect(analyzer.split('房租下周一交。').map((t) => t.text)).toEqual(['房租', '下', '周一', '交', '。'])
    expect(at('房租下周一交。', '下')).toBe('next')
    expect(at('房租下周一交。', '周一')).toBe('Monday')
    expect(token('房租下周一交。', '周一')?.pinyin).toBe('zhōuyī')
    expect(token('周一我不在家。', '周一')?.pinyin).toBe('zhōuyī')
    expect(token('星期一我上班。', '星期一')?.pinyin).toBe('xīngqīyī')
    expect(token('每周一倒垃圾。', '周一')?.pinyin).toBe('zhōuyī')
    expect(analyzer.split('下星期三我们去。').map((t) => t.text).slice(0, 2)).toEqual(['下', '星期三'])
    expect(analyzer.split('下周我不在。').map((t) => t.text)[0]).toBe('下周')
    expect(token('唯一的办法。', '唯一')?.pinyin).toBe('wéiyī')
    // 饭快好了: the meal is nearly ready. 饭 is rice only with a bowl of it or rice in the English.
    expect(at('饭快好了。', '好')).toMatch(/ready/)
    expect(at('饭快好了。', '饭')).toMatch(/meal/)
    expect(at('饭马上就好了。', '好')).toMatch(/ready/)
    expect(at('饭还没好。', '好')).toMatch(/ready/)
    expect(at('我快好了，等我一下。', '好')).toMatch(/ready/)
    expect(at('再来一碗饭。', '饭')).toMatch(/rice/)
    expect(at('今天天气很好。', '好')).toBe('good')
    // 烫 after a degree word, or said of something, is scalding hot; before clothes it irons them.
    expect(at('水太烫了。', '烫')).toMatch(/scalding|very hot/)
    expect(at('汤很烫。', '烫')).toMatch(/scalding|very hot/)
    expect(at('小心烫。', '烫')).toMatch(/scalding|very hot/)
    expect(at('我去烫衣服。', '烫')).toBe('to iron')
    // 装修 is renovating; 那 on its own is "that", and "then" only where a rule says so.
    expect(at('房东要装修厨房。', '装修')).toMatch(/^to renovate/)
    expect(at('那是我的。', '那')).toBe('that')
    expect(at('那我们走吧。', '那')).toMatch(/then/)
    expect(at('那，你明天来吗？', '那')).toMatch(/then/)
    // 哪 ending a clause after a verb of going or being asks where.
    expect(at('你在哪？', '哪')).toBe('where')
    expect(at('下周末去哪？', '哪')).toBe('where')
    expect(at('哪个是你的？', '哪个')).toBe('which')
    // A thing as subject before something done to a thing: 得 děi "have to". After a state it stays de.
    for (const zh of ['碗得洗了。', '衣服得洗。', '碗得洗一下。', '房租得交了。', '药得吃。']) {
      expect(token(zh, '得')?.pinyin).toMatch(/^d[ěé]i$/)
      expect(at(zh, '得')).toMatch(/have to/)
    }
    for (const zh of ['他气得扔了手机。', '他急得哭了。', '他跑得快。', '好得很。', '这个好得多。', '这个贵得多了。']) expect(token(zh, '得')?.pinyin).toBe('de')
    for (const zh of ['碗得先洗。', '碗得赶紧洗。']) expect(token(zh, '得')?.pinyin).toBe('děi')
    // The round-5 blind set's errors, fixed after it was scored.
    expect(at('洗碗机里的碗还没干。', '干')).toBe('dry')
    expect(token('衣服没干呢。', '干')?.pinyin).toBe('gān')
    expect(token('我还没干。', '干')?.pinyin).toBe('gàn')
    expect(analyzer.split('这个周末我们大扫除吧。').map((t) => t.text)).toContain('大扫除')
    expect(at('你今天怎么回来这么早？', '怎么')).toMatch(/why|how come/)
    expect(at('这个灯怎么开？', '开')).toBe('to turn on')
    expect(at('门开了。', '开')).toBe('to open')
    expect(at('我们轮流洗碗怎么样？', '轮流')).toMatch(/take turns/)
    expect(at('这袋垃圾有点臭。', '臭')).toMatch(/smelly|stink/)
    expect(at('这袋垃圾有点臭。', '袋')).toMatch(/^bag/)
  })

  test('round 5: a vulgar sense never shows on the line', () => {
    const at = (zh: string, word: string, en = '') => {
      const tokens = analyzer.split(zh)
      return meaningInSentence(dictionary, tokens, tokens.findIndex((t) => t.text === word), en).meaning
    }
    expect(at('草很绿。', '草')).toBe('grass')
    expect(at('他去拉屎了。', '拉屎', 'He went to take a shit.')).not.toMatch(/shit/)
    expect(at('妈的，又下雨了。', '妈的', 'Damn it, it is raining again.')).toBe('(vulgar word)')
    expect(at('牛逼！', '牛逼', 'Fucking awesome!')).toBe('(vulgar word)')
  })

  test("round 5B: the second reviewer's meanings (council round 5, Sol F6), with no translation", () => {
    const at = (zh: string, word: string, nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    const words = (zh: string) => analyzer.split(zh).map((t) => t.text)
    const token = (zh: string, word: string) => analyzer.split(zh).find((t) => t.text === word)
    // 得 dé "to get" before 了 + what was got; 分 after 多少 or a number is points.
    expect(words('你得了多少分？')).toEqual(['你', '得', '了', '多少', '分', '？'])
    expect(token('你得了多少分？', '得')?.pinyin).toBe('dé')
    expect(at('你得了多少分？', '得')).toMatch(/get/)
    expect(at('你得了多少分？', '了')).toMatch(/complet/)
    expect(at('你得了多少分？', '分')).toMatch(/points/)
    expect(words('我考了一百分。')).toEqual(['我', '考', '了', '一百', '分', '。'])
    expect(at('我考了一百分。', '分')).toMatch(/points/)
    expect(at('我考了一百分。', '考')).toMatch(/exam/)
    expect(at('他考了九十分。', '分')).toMatch(/points/)
    expect(at('这次考试你得了几分？', '分')).toMatch(/points/)
    expect(at('他得了感冒。', '得')).toMatch(/catch/)
    expect(at('他得了第一名。', '名')).toMatch(/place/)
    expect(at('现在三点二十分。', '分')).toBe('minute')
    expect(at('现在几点几分？', '分')).toBe('minute')
    expect(at('五块三毛二分。', '分')).toMatch(/fen|yuan/)
    // Still words: 得了 as a clause of its own, 十分 "very", 几分 "somewhat", and 得 děi before 了解.
    expect(at('你得了吧。', '得了')).toMatch(/all right/)
    expect(at('得了，别说了。', '得了')).toMatch(/all right/)
    expect(at('这道题十分难。', '十分')).toBe('very')
    expect(at('有几分道理。', '几分')).toMatch(/somewhat/)
    expect(token('你得了解他。', '得')?.pinyin).toBe('děi')
    // After a verb, 得了 is can or cannot: 了 liǎo.
    expect(words('你一个人吃得了吗？')).toContain('得')
    expect(token('你一个人吃得了吗？', '了')?.pinyin).toBe('liǎo')
    // 长 zhǎng "to grow" + 得 when what follows is how it grows, or the subject is not a person.
    expect(words('草长得很快。')).toEqual(['草', '长', '得', '很', '快', '。'])
    expect(token('草长得很快。', '长')?.pinyin).toBe('zhǎng')
    expect(at('草长得很快。', '长')).toBe('to grow')
    expect(at('这棵树长得很高。', '长')).toBe('to grow')
    expect(at('孩子长得很快。', '长')).toBe('to grow')
    expect(at('庄稼长得很好。', '长')).toBe('to grow')
    expect(at('她长得很漂亮。', '长得')).toMatch(/look/)
    expect(at('他长得像他爸爸。', '长得')).toMatch(/look/)
    expect(at('这花长得真好看。', '长得')).toMatch(/look/)
    // A surname before a title, or after 小/老, is a name, whatever else the character means.
    expect(at('谭先生来了。', '谭')).toBe('Tan (a name)')
    expect(at('谭先生来了。', '先生')).toBe('Mr.')
    expect(at('邱先生在吗？', '邱')).toBe('Qiu (a name)')
    expect(at('陈阿姨做饭。', '阿姨')).toMatch(/auntie/)
    expect(at('那个王老师很好。', '王')).toBe('Wang (a name)')
    expect(at('我找钱先生。', '钱')).toBe('Qian (a name)')
    expect(at('小胡来了。', '胡')).toMatch(/Xiao Hu.*name/)
    expect(at('小马来了。', '小马')).toMatch(/Xiao Ma.*name/)
    expect(token('曾老师好。', '曾')?.pinyin).toBe('Zēng')
    expect(token('老任在吗？', '任')?.pinyin).toBe('Rén')
    expect(token('小肖在吗？', '肖')?.pinyin).toBe('Xiāo')
    // Not names: a preposition before a person, a word ending in a surname, 老 "always", a thing counted or described.
    expect(at('我向老师道歉。', '向')).toMatch(/towards/)
    expect(at('我找向老师。', '向')).toBe('Xiang (a name)')
    expect(at('中文老师来了。', '中文')).toMatch(/Chinese/)
    expect(at('你别老胡来。', '老')).toMatch(/always/)
    expect(at('我买了一匹小马。', '小马')).toMatch(/colt|pony/)
    expect(at('小于五。', '小于')).toMatch(/less than/)
    expect(at('他是个老赖。', '老赖')).toMatch(/debt/)
    expect(at('一万先生。', '先生')).not.toBe('Mr.')
    expect(at('你先生呢？', '先生')).not.toBe('Mr.')
  })

  test('round 5B: every common surname is a name before a title and after 小 or 老, read as the surname', () => {
    const titles = ['先生', '太太', '小姐', '老师', '师傅', '阿姨', '叔叔']
    const wrong: string[] = []
    for (const family of COMMON_SURNAMES) {
      const surnameReading = dictionary.lookup(family)?.readings.find((r) => /^[A-Z]/.test(r.numbered) && r.senses.some((s) => s.startsWith('surname ')))
      const frames = [...titles.flatMap((title) => [`${family}${title}来了。`, `我找${family}${title}。`, `${family}${title}，你好。`]), `小${family}来了。`, `老${family}在家吗？`, `我去找小${family}。`]
      for (const zh of frames) {
        const at = zh.indexOf(family, /^[小老我]/.test(zh) ? 1 : 0)
        const tokens = analyzer.split(zh)
        const index = tokens.findIndex((t) => t.start <= at && t.end > at)
        const token = tokens[index]!
        const { meaning } = meaningInSentence(dictionary, tokens, index, '')
        if (!/\(a name\)$/.test(meaning)) wrong.push(`${zh} ${token.text} → ${meaning}`)
        else if (token.text.length === 1 && surnameReading !== undefined && token.numbered.toLowerCase() !== surnameReading.numbered.toLowerCase()) wrong.push(`${zh} ${token.text} read ${token.numbered}`)
      }
    }
    expect(COMMON_SURNAMES.size).toBe(110)
    expect(wrong).toEqual([])
  })

  test("round 6: very common phrases (council round 6, A-1), with no translation", () => {
    const at = (zh: string, word: string, nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    const token = (zh: string, word: string) => analyzer.split(zh).find((t) => t.text === word)
    // 老公 is husband, lǎogōng; the eunuch reading never leads, even with the English saying so.
    expect(at('你老公回来了吗？', '老公')).toBe('husband')
    expect(token('你老公回来了吗？', '老公')?.pinyin).toBe('lǎogōng')
    expect(dictionary.lookup('老公')?.readings[0]?.senses[0]).toMatch(/husband/)
    const husband = analyzer.split('我老公在做饭。')
    expect(meaningInSentence(dictionary, husband, 1, 'My eunuch is cooking.').meaning).toBe('husband')
    // 早点 before what is done is "a bit earlier"; as a thing eaten or bought it is breakfast.
    for (const zh of ['我妈让我早点回家。', '你早点睡吧。', '明天早点来。', '我们早点出发吧。']) expect(at(zh, '早点')).toMatch(/earlier/)
    for (const zh of ['我去买早点。', '我给你买了早点。', '今天的早点是包子。', '早点在桌上。', '早点好了，快来吃。']) expect(at(zh, '早点')).toBe('breakfast')
    expect(at('我晚点回来。', '晚点')).toMatch(/later/)
    expect(at('火车晚点了。', '晚点')).toMatch(/late|delayed/)
    // 保安 is the person.
    expect(at('我们小区的保安很好。', '保安')).toBe('security guard')
    expect(at('叫保安来。', '保安')).toBe('security guard')
    // Money after a number; a piece before a thing; 次 a time; 道 counts questions and dishes.
    expect(at('五块三毛二分。', '块')).toMatch(/yuan/)
    expect(at('五块三毛二分。', '毛')).toMatch(/ten cents/)
    for (const zh of ['这个三块钱。', '两块五。', '多少钱？三块。', '三块多。', '便宜两块吧。', '几块钱？']) expect(at(zh, '块')).toMatch(/yuan/)
    for (const zh of ['我吃了两块蛋糕。', '把西瓜切成三块。', '这块地是我们的。', '那块布很好看。']) expect(at(zh, '块')).toBe('piece')
    expect(at('一块五毛。', '一块')).toMatch(/one yuan/)
    expect(at('一毛钱都没有。', '毛')).toMatch(/ten cents/)
    for (const zh of ['这次我来。', '那次我没去。', '这次考试很难。', '我来过三次。']) expect(at(zh, '次')).toMatch(/^time/)
    expect(at('这回我请客。', '回')).toMatch(/^time/)
    expect(at('这道题很难。', '道')).toMatch(/questions/)
    expect(at('两道题我都不会。', '道')).toMatch(/questions/)
    expect(at('这道题很难。', '题')).toMatch(/question/)
    expect(at('这道菜很好吃。', '道')).toMatch(/dishes/)
    // Round 9: a count before the thing it counts splits (一 道 菜), as 一家店 does; the measure keeps the meaning.
    expect(at('一道菜就够了。', '道')).toMatch(/dishes/)
    expect(at('我们一道去吧。', '一道')).toBe('together')
    // 属 before an animal year.
    for (const zh of ['我属小龙。', '我属狗。', '你属什么？', '他属虎的。']) expect(at(zh, '属')).toMatch(/born in the year of/)
    expect(token('你属什么？', '属')?.numbered).toBe('shu3')
    expect(token('我属狗。', '属')?.pinyin).toBe('shú') // third tone before a third tone
    expect(at('这房子属我。', '属')).toMatch(/belong/)
    // A greeting after a form of address.
    expect(analyzer.split('李姐你好。').map((t) => t.text)).toEqual(['李', '姐', '你好', '。'])
    expect(at('李姐你好。', '你好')).toMatch(/hello/)
    expect(at('阿姨你好！', '你好')).toMatch(/hello/)
    expect(at('阿姨你好！', '阿姨')).toMatch(/polite address/)
    expect(at('快递小哥你好。', '你好')).toMatch(/hello/)
    expect(at('王老师早。', '早')).toBe('good morning')
    for (const zh of ['大家早。', '阿姨早。', '早！', '你早。', '房东阿姨早。']) expect(at(zh, '早')).toBe('good morning')
    for (const zh of ['张阿姨好。', '大家好。', '老师好！', '同学们好。', '叔叔好。', '王哥好。', '保安叔叔好。']) expect(at(zh, '好')).toMatch(/hello/)
    // Not greetings: a split greeting stays split inside a longer clause; 早 "early", 好 "good" or "so" otherwise.
    expect(analyzer.split('你好厉害。').map((t) => t.text)).toEqual(['你', '好', '厉害', '。'])
    expect(analyzer.split('我老师你好。').map((t) => t.text)).not.toContain('你好')
    expect(at('你来得真早。', '早')).toBe('early')
    expect(at('太早了。', '早')).toBe('early')
    expect(at('我早知道了。', '早')).toBe('early')
    expect(at('老师好厉害。', '好')).toBe('so; very')
    expect(at('老师很好。', '好')).toBe('good')
    expect(at('你妈妈好吗？', '好')).toMatch(/well|fine/)
    expect(at('我们明天去好吗？', '好')).toBe('OK?')
    // 得 "have to" after a thing before anything done to it (no list of chores), de after a state before a reaction.
    for (const zh of ['碗得消毒。', '车得开走。', '窗户得关上。', '这个得多放点盐。', '冰箱里的肉得冻上。', '垃圾桶得换个大的。', '猫得打疫苗了。', '地板得好好擦擦。', '电费得在网上交。', '狗得出去遛遛。', '宝宝得喂奶了。', '米饭得热一热。', '这件衣服得手洗。']) {
      expect(`${zh} ${token(zh, '得')?.numbered}`).toBe(`${zh} dei3`)
    }
    expect(at('碗得消毒。', '得')).toMatch(/have to/)
    for (const zh of ['这得多少钱？', '做这个菜得两个小时。']) expect(`${zh} ${token(zh, '得')?.numbered}`).toBe(`${zh} dei3`)
    for (const zh of ['他气得扔了手机。', '他气得一句话也没说就走了。', '我饿得肚子咕咕叫。', '天冷得要命。', '他急得满头大汗。', '我渴得嗓子冒烟。', '她害羞得脸红了。', '我冻得直发抖。', '她高兴得跳了起来。', '我难受得想吐。', '他胖得穿不上裤子。', '你来得正好。', '跑得快。', '你说得对。']) {
      expect(`${zh} ${token(zh, '得')?.numbered}`).toBe(`${zh} de5`)
    }
  })

  test('round 6: the round-6 blind set, scored once, then fixed', () => {
    const at = (zh: string, word: string, nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    const token = (zh: string, word: string) => analyzer.split(zh).find((t) => t.text === word)
    // A quality + a count is not the word they make: 大一岁 is 大 一 岁, "a year older".
    expect(analyzer.split('你比我大一岁。').map((t) => t.text)).toEqual(['你', '比', '我', '大', '一', '岁', '。'])
    expect(at('你比我大一岁。', '大')).toBe('older')
    expect(at('他比我小两岁。', '小')).toBe('younger')
    expect(at('你比我大一岁。', '岁')).toBe('years old')
    expect(analyzer.split('我大一的时候住宿舍。').map((t) => t.text)).toContain('大一')
    expect(analyzer.split('你大一点声。').map((t) => t.text)).toContain('一点')
    expect(at('这件小一号。', '一号')).toMatch(/size/)
    expect(at('我老公今天出差了。', '出差')).toBe('to go on a business trip')
    // 打折 said in two parts.
    expect(at('这双鞋打完折才九十九块。', '打')).toMatch(/discount/)
    expect(at('这双鞋打完折才九十九块。', '折')).toMatch(/discount/)
    expect(at('我找了半天也没找到。', '半天')).toMatch(/long time/)
    // 缝 a gap is fèng; sewing is féng.
    expect(token('你把窗户开个缝。', '缝')?.pinyin).toBe('fèng')
    expect(token('妈妈在缝衣服。', '缝')?.pinyin).toBe('féng')
    expect(at('你吃完饭把桌子擦一下。', '擦')).toMatch(/^to wipe/)
    expect(at('我给你转了五十块。', '转')).toMatch(/transfer/)
    expect(at('往左转。', '左转')).toMatch(/turn left/)
    expect(at('你要不要尝一口？', '一口')).toMatch(/mouthful|bite/)
  })

  test('round 6B: family words, OK?, Latin letters, a result before its object, anxious, the manner 得 and when to do it', () => {
    const at = (zh: string, word: string, nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    const token = (zh: string, word: string) => analyzer.split(zh).find((t) => t.text === word)
    const split = (zh: string) => analyzer.split(zh).map((t) => t.text).join(' ')
    // Family words said alone or after 我/你/他 (妈 showed "ma"; 你妈 was one vulgar word; 奶 "breast", 婆 "femme").
    expect(at('我妈让我早点回家。', '妈')).toMatch(/mom/)
    expect(at('妈，我到家了。', '妈')).toMatch(/mom/)
    expect(split('你妈在家吗？')).toBe('你 妈 在家 吗 ？')
    expect(at('你妈在家吗？', '妈')).toMatch(/mom/)
    expect(split('你妈的手机在桌上。')).toBe('你 妈 的 手机 在 桌 上 。')
    expect(at('妈的，又停电了。', '妈的')).toMatch(/vulgar/)
    expect(at('妈呀！', '妈')).toMatch(/oh my/)
    expect(at('我奶说这个菜要多放盐。', '奶')).toMatch(/grandma/)
    expect(at('宝宝在喝奶。', '奶')).toBe('milk')
    expect(at('我婶做的饺子特别好吃。', '婶')).toBe('aunt')
    expect(at('我婆说的。', '婆')).not.toMatch(/femme/)
    for (const [zh, kin, meaning] of [['我爸说的。', '爸', /father|dad/], ['你哥在家吗？', '哥', /brother/], ['我姐说的。', '姐', /sister/], ['你弟多大了？', '弟', /brother/], ['我妹说的。', '妹', /sister/], ['我爷说的。', '爷', /grand/], ['我叔明天过来。', '叔', /uncle/], ['我姨住在上海。', '姨', /sister|aunt/], ['我舅给我打电话了。', '舅', /uncle/], ['他姑是老师。', '姑', /aunt/]] as const) {
      expect(`${zh} ${at(zh, kin)}`).toMatch(meaning)
    }
    // 好吗 / 好不好 ending a clause after something proposed: OK? Not after can (你能写好吗) or 了.
    expect(at('我们走好吗？', '好')).toBe('OK?')
    expect(at('我们走，好吗？', '好')).toBe('OK?')
    expect(at('你帮我拿一下好吗？', '好')).toBe('OK?')
    expect(at('我们走好不好？', '好不好')).toBe('OK?')
    expect(at('你能写好吗？', '好')).toMatch(/done/)
    expect(at('你做好了吗？', '好')).toMatch(/done/)
    expect(at('他最近好吗？', '好')).toMatch(/well|fine/)
    // Words written with a Latin letter stay whole, in either order, in capitals or not.
    for (const [zh, word, meaning] of [['我买了一件T恤。', 'T恤', /T-shirt/], ['我的t恤脏了。', 't恤', /T-shirt/], ['把U盘插上。', 'U盘', /USB/], ['打印机没有A4纸了。', 'A4纸', /A4 paper/], ['晚上一起K歌吗？', 'K歌', /karaoke/], ['我要拍X光。', 'X光', /X-ray/], ['周末去唱K好不好？', '唱K', /karaoke/], ['他们去卡拉OK了。', '卡拉OK', /karaoke/], ['用OK绷贴一下。', 'OK绷', /band|aid|plaster/i]] as const) {
      expect(`${zh} ${at(zh, word)}`).toMatch(meaning)
    }
    expect(dictionary.lookup('T恤')!.properOnly).toBe(false)
    expect(split('WiFi密码是多少？')).toBe('WiFi 密码 是 多少 ？')
    expect(split('我们唱KTV去吧。')).toBe('我们 唱 KTV 去 吧 。')
    // A verb + 上/下 + a thing: 上 completes the verb (种上菜 is 种 上 菜, not 上菜 "to serve food"); 种 is zhòng there.
    expect(split('我在院子里种上菜了。')).toBe('我 在 院子 里 种 上 菜 了 。')
    expect(token('我在院子里种上菜了。', '种')?.pinyin).toBe('zhòng')
    expect(at('我在院子里种上菜了。', '菜')).toBe('vegetables')
    expect(split('他把树种在门口了。')).toBe('他 把 树 种 在 门口 了 。')
    expect(token('他把树种在门口了。', '种')?.pinyin).toBe('zhòng')
    expect(token('这种菜很好吃。', '这种')?.pinyin).toBe('zhèzhǒng')
    expect(split('他们在上菜。')).toBe('他们 在 上菜 。')
    expect(split('我帮你把箱子搬上楼。')).toContain('上楼')
    expect(split('我穿上衣。')).toContain('上衣')
    // 急 said of a person: anxious, in a hurry; 这事很急 stays urgent.
    expect(at('我急得要命。', '急')).toMatch(/anxious/)
    expect(at('你先用吧，我不急。', '急')).toMatch(/anxious|hurry/)
    expect(at('这个事情很急吗？', '急')).toMatch(/urgent/)
    // The manner 得 before a clause of its own (冰得手都麻了 split as 得手 "to go smoothly"); 冰 is ice-cold there.
    expect(split('冰得手都麻了。')).toBe('冰 得 手 都 麻 了 。')
    expect(token('冰得手都麻了。', '得')?.numbered).toBe('de5')
    expect(at('冰得手都麻了。', '冰')).toMatch(/ice-cold/)
    expect(at('冻得手都红了。', '都')).toMatch(/even/)
    expect(split('他得手了。')).toBe('他 得手 了 。')
    for (const zh of ['冰得要命。', '潮得不行。', '她难堪得说不出话。']) expect(`${zh} ${token(zh, '得')?.numbered}`).toBe(`${zh} de5`)
    // 得 "have to" before a deed glossed first as a thing (冷藏 "refrigeration") or after when to do it (饭后, 明天, 月底).
    for (const zh of ['鸡蛋得冷藏。', '牛奶得冷藏。', '药得饭后吃。', '这个药得睡前吃。', '作业得明天交。', '房租得月底交。', '衣服得下午收。', '这个包裹得退回去。']) {
      expect(`${zh} ${token(zh, '得')?.numbered}`).toBe(`${zh} dei3`)
    }
  })

  test('round 6B: the round-6B blind set, scored once, then fixed', () => {
    const at = (zh: string, word: string) => {
      const tokens = analyzer.split(zh)
      const index = tokens.findIndex((token) => token.text === word)
      return index < 0 ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    const split = (zh: string) => analyzer.split(zh).map((t) => t.text).join(' ')
    expect(at('锅里的油热了，可以下菜了。', '下')).toMatch(/put in/)
    expect(at('水开了，下饺子吧。', '下')).toMatch(/put in/)
    expect(at('我下了地铁就到。', '下')).toMatch(/get off/)
    expect(at('饭糊了，你闻到没有？', '糊')).toMatch(/burnt/)
    expect(at('这个菜太油了。', '油')).toMatch(/oily/)
    expect(at('水电费我们平摊吧。', '平摊')).toMatch(/split|share/)
    expect(at('押金什么时候退？', '退')).toMatch(/refund|return/)
    expect(at('我的卡里没钱了。', '卡')).toBe('card')
    expect(at('网太卡了，视频打不开。', '卡')).toMatch(/laggy|slow/)
    expect(at('他找了我二十块钱。', '找')).toMatch(/change/)
    expect(at('我找钱先生。', '找')).toMatch(/look for/)
    expect(at('这台洗衣机花了我两千多。', '花')).toMatch(/spend/)
    expect(at('煤气卡要去充钱了。', '充')).toMatch(/top up|charge/)
    expect(at('下水道有股味儿。', '味儿')).toMatch(/smell/)
    expect(at('地板太滑了，小心点。', '滑')).toMatch(/slippery/)
    expect(at('很乐意帮忙。', '乐意')).toMatch(/willing/)
    expect(at('螺丝拧紧了吗？', '拧')).toMatch(/twist|screw/)
    expect(at('吸尘器坏了，吸不动了。', '吸')).toMatch(/suck/)
    expect(at('我妈下周来看我。', '看')).toMatch(/visit/)
    expect(at('你什么时候搬走？', '搬走')).toMatch(/move/)
    expect(at('你帮我取一下快递。', '取')).toMatch(/pick up|collect/)
    expect(at('地铁站离这儿不远。', '离')).toMatch(/from/)
    expect(at('你给我发个定位。', '定位')).toMatch(/location/)
    expect(at('这个包裹是你的吗？', '包裹')).toMatch(/parcel/)
    // 三十 + 八度 "octave" is 三十八 + 度; 一度电 counts electricity.
    expect(split('他发烧三十八度。')).toBe('他 发烧 三十八 度 。')
    expect(at('他发烧三十八度。', '度')).toMatch(/degree/)
    expect(split('我住了二十一天。')).toBe('我 住 了 二十一 天 。')
    expect(at('这个月用了两百度电。', '度')).toMatch(/kWh/)
    expect(at('这个月用了两百度电。', '电')).toMatch(/electric/)
    const lines: string[] = []
    for (const [name, cases] of BLIND9_GROUPS) {
      const right = cases.filter((testCase) => testCase.ok.test(at(testCase.zh, testCase.word))).length
      lines.push(`${name} ${right}/${cases.length}`)
    }
    report(`round-6B blind set by group, no translation: ${lines.join(', ')}`)
  })

  test('round 7: the reviewer\'s meanings (council round 7, A-3) and the backlog, with no translation', () => {
    const at = (zh: string, word: string, nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, '').meaning
    }
    const split = (zh: string) => analyzer.split(zh).map((t) => t.text).join(' ')
    const token = (zh: string, word: string) => analyzer.split(zh).find((t) => t.text === word)
    expect(at('这个挺划算的。', '划算')).toMatch(/worth|deal/)
    for (const zh of ['想吃什么随便点。', '我想点个宫保鸡丁。', '你再点一个菜吧。', '多点几个菜。', '帮我点个外卖。', '你们点了吗？']) expect(`${zh} ${at(zh, '点')}`).toMatch(/to order/)
    expect(at('想点办法。', '点')).toMatch(/some/)
    expect(at('我没睡好。', '好')).toMatch(/well/)
    expect(at('我吃好了。', '好')).toMatch(/well/)
    expect(at('你好点了没？', '好')).toBe('better')
    expect(at('你好点了没？', '点')).toBe('a bit')
    expect(at('饭做好了。', '好')).toMatch(/done/)
    expect(split('他挺好说话的。')).toBe('他 挺 好说话 的 。')
    expect(at('他挺好说话的。', '好说话')).toMatch(/easy/)
    expect(at('这个地方很好找。', '好')).toBe('easy to')
    expect(split('这条路不好走。')).toBe('这 条 路 不 好 走 。')
    expect(split('一路好走。')).toContain('好走')
    expect(split('天气很好出去玩吧')).toContain('出去')
    // Numbers written out always have a meaning; money tails are the next unit down.
    expect(at('一共两百八十。', '两百八十')).toBe('280')
    expect(split('房租三千五一个月。')).toBe('房租 三千五 一个 月 。')
    expect(at('房租三千五一个月。', '三千五')).toBe('3,500')
    expect(at('一百零五块。', '一百零五')).toBe('105')
    expect(at('来了五六十个人。', '五六十')).toBe('50–60')
    expect(at('这个三块五。', '五')).toBe('50 cents (¥3.50)')
    expect(at('两百八，便宜点吧。', '两百八')).toBe('280')
    expect(at('找你十块零五。', '五')).toBe('5 cents (¥10.05)')
    expect(at('两块五一斤。', '五')).toBe('50 cents (¥2.50)')
    expect(split('三千八两百块。')).toBe('三千八 两百 块 。')
    // 转 with an app, money, an amount or a person after it.
    expect(at('微信转你了。', '转')).toMatch(/transfer/)
    expect(at('我转你五十。', '转')).toMatch(/transfer/)
    expect(at('你把钱转给我。', '转给')).toMatch(/transfer/)
    expect(at('你转过来。', '转')).toMatch(/turn/)
    // Fees, ordinals, the year after a count.
    for (const word of ['网费', '煤气费', '水电费']) expect(`${word} ${at(`${word}该交了。`, word)}`).toMatch(/bill|utilit/)
    expect(at('网费该交了。', '交')).toMatch(/pay/)
    expect(split('他考了第二十一名。')).toBe('他 考 了 第二十一 名 。')
    expect(at('他考了第二十一名。', '第二十一')).toBe('21st')
    expect(at('他考了第二十一名。', '名')).toMatch(/place/)
    expect(token('第一百个客人', '第一百')?.pinyin).toBe('dìyìbǎi')
    expect(at('我在这儿住了三年。', '年')).toBe('year')
    expect(split('两年前我来过。')).toBe('两 年 前 我 来 过 。')
    expect(at('两年前我来过。', '前')).toMatch(/ago/)
    // The rest of the backlog.
    expect(at('妈呀，好可怕。', '好')).toMatch(/so/)
    expect(at('好主意！', '好')).toBe('good')
    expect(at('你先拿下耳机。', '拿下')).toMatch(/take (off|down)/)
    expect(at('他端上菜来了。', '来')).toMatch(/here/)
    expect(at('坐车来。', '来')).toMatch(/come/)
  })

  test("round 8: the reviewers' meanings (council round 8), with the translation and without", () => {
    const at = (zh: string, word: string, en = '', nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, en).meaning
    }
    // Wrong even with the translation (the word sheet keeps these).
    for (const en of ['', 'My phone is fully charged.']) expect(at('我手机充好电了。', '充好', en)).toBe('to charge fully')
    for (const en of ['', 'Please charge it fully.']) expect(at('请把电充好。', '充好', en)).toBe('to charge fully')
    for (const en of ['', 'I have already booked the tickets.']) expect(at('我已经订好票了。', '订', en)).toMatch(/book/)
    expect(at('我订了个房间。', '订')).toMatch(/book/)
    for (const en of ['', 'Turn the switch on your side.']) expect(at('你转你那边的开关。', '转', en)).toMatch(/turn/)
    expect(at('我转你五十。', '转')).toMatch(/transfer/)
    expect(at('微信转你了。', '转')).toMatch(/transfer/)
    for (const en of ['', 'The food at this restaurant is very good.']) expect(at('这家店的菜很好吃。', '店', en)).toMatch(/shop|restaurant/)
    expect(at('店的东西都很贵。', '店')).toMatch(/shop/)
    for (const en of ['', 'Did you see that message?']) expect(at('那条消息你看了吗？', '条', en)).toMatch(/measure/)
    expect(at('一条鱼', '条')).toMatch(/measure/)
    expect(at('这条路不好走。', '条')).toMatch(/measure/)
    for (const en of ['', 'He nodded.']) expect(at('他点了点头。', '点', en)).toMatch(/nod/)
    expect(at('他点了点头。', '点头')).toBe('to nod')
    expect(at('他看了看我。', '看')).toBe('to look at (briefly)')
    expect(at('他看了看我。', '看', '', 1)).toBe('to look at (briefly)')
    expect(at('我想了想。', '想')).toBe('to think (briefly)')
    expect(at('你试了试吗？', '试')).toBe('to try (briefly)')
    expect(at('走了走了。', '走')).not.toMatch(/briefly/)
    // Wrong without a translation.
    expect(at('他好能吃啊。', '好')).toMatch(/so/)
    expect(at('你好会说话。', '好')).toMatch(/so/)
    expect(at('把盘子洗一下。', '盘子')).toMatch(/plate/)
    expect(at('明天要下雨。', '要')).toMatch(/going to/)
    expect(at('我要喝水。', '要')).toBe('to want')
    expect(at('你的爱好是什么？', '爱好')).toMatch(/hobby/)
    expect(at('他爱好音乐。', '爱好')).toMatch(/like/)
    expect(at('你把这个转发给我。', '转发')).toMatch(/forward/)
    expect(at('车停在楼下了。', '停')).toMatch(/park/)
    expect(at('雨停了。', '停')).toMatch(/stop/)
  })

  test('round 7: the round-7 families and blind set by group, no translation', () => {
    const lines: string[] = []
    for (const [name, cases] of [...R7_FAMILIES, ...BLIND10_GROUPS]) {
      const right = cases.filter((testCase) => {
        const tokens = analyzer.split(testCase.zh)
        const index = tokens.flatMap((t, i) => (t.text === testCase.word ? [i] : []))[testCase.nth ?? 0]
        return index !== undefined && testCase.ok.test(meaningInSentence(dictionary, tokens, index, '').meaning)
      }).length
      lines.push(`${name} ${right}/${cases.length}`)
    }
    report(`round-7 families and blind set by group, no translation: ${lines.join(', ')}`)
  })

  test('round 9: the families behind the round-8 leftovers, with the translation and without', () => {
    const lines: string[] = []
    const misses: string[] = []
    for (const [name, cases] of R9_FAMILIES) {
      const offline = score(cases, false)
      const translated = score(cases, true)
      lines.push(`${name} ${offline.right}/${cases.length} (${translated.right} with the translation)`)
      misses.push(...offline.misses, ...translated.misses)
    }
    report(`round-9 families: ${lines.join(', ')}${misses.length > 0 ? `; misses: ${misses.join('; ')}` : ''}`)
    // 你该体检了 keeps "physical examination": the dictionary has no "to …" sense for 体检.
    expect(misses).toEqual(['你该体检了。 体检 → physical examination'])
  })

  test("round 9: the round-8 leftovers and the coordinator's backlog audit, with the translation and without", () => {
    const at = (zh: string, word: string, en = '', nth = 0) => {
      const tokens = analyzer.split(zh)
      const index = tokens.flatMap((token, i) => (token.text === word ? [i] : []))[nth]
      return index === undefined ? `not split out: ${tokens.map((t) => t.text).join(' ')}` : meaningInSentence(dictionary, tokens, index, en).meaning
    }
    const split = (zh: string) => analyzer.split(zh).map((t) => t.text).join(' ')
    // Wrong at HEAD 49821e9.
    for (const zh of ['充好了吗？', '充好电了。', '手机充好了。']) expect(at(zh, '充好')).toBe('to charge fully')
    expect(at('充好了吗？', '充好', 'Did he pass off shoddy goods?')).not.toBe('to charge fully')
    for (const zh of ['我去店里。', '店里没人。', '店开到几点？']) expect(at(zh, '店')).toBe('shop; store')
    expect(at('我们住在一家店里。', '店', 'We stayed at an inn.')).toMatch(/inn/)
    expect(split('一家店')).toBe('一 家 店')
    expect(split('他发了三条微信给我。')).toBe('他 发 了 三 条 微信 给 我 。')
    for (const zh of ['我们一家都来了。', '一家三口', '一家人', '一个人', '一些东西']) expect(split(zh)).not.toMatch(/^一 [家个些]|我们 一 家/)
    for (const en of ['', "I'm going tomorrow."]) expect(at('我明天要去。', '要', en)).toBe('going to; will')
    expect(at('我转你吧。', '转')).toMatch(/transfer/)
    expect(at('我转你吧。', '转', 'Let me turn it for you.')).toMatch(/turn/)
    expect(at('你转你那边的开关。', '转')).toMatch(/turn/)
    for (const zh of ['这家店的菜很好吃。', '楼下那家超市关门了。']) expect(at(zh, '家')).toBe('(measure: shops, families)')
    expect(at('他养了两只猫。', '只')).toBe('(measure: animals)')
    expect(at('你停哪儿了？', '停')).toMatch(/park/)
    expect(at('雨停了。', '停')).toMatch(/stop/)
    expect(split('真牛逼！')).toBe('真 牛逼 ！')
    expect(split('他好像是学生。')).toBe('他 好像 是 学生 。')
    expect(split('我把钱存在卡里了。')).toContain('存 在 卡')
    expect(split('问题还存在。')).toContain('存在')
    expect(at('菜热好了。', '好')).toMatch(/done/)
    expect(at('还有吗？', '还有')).toMatch(/still/)
    expect(at('鸡蛋得冷藏。', '冷藏')).toMatch(/^to /)
    // 要 after a thing needs it done; an amount after a thing is what it costs or takes; after a person, how many they want.
    for (const zh of ['牛奶要冷藏。', '这个要冷藏吗？', '衣服要洗。']) expect(at(zh, '要')).toBe('need to; should')
    for (const zh of ['我妈要来。', '小林要来。', '我要喝水。', '你要几个？']) expect(at(zh, '要')).toBe('to want')
    for (const zh of ['这个要多少钱？', '坐地铁要多长时间？']) expect(at(zh, '要')).toBe('to cost; to take')
    for (const zh of ['我下礼拜二要出差。', '晚上要加班。']) expect(at(zh, '要')).toBe('going to; will')
    expect(at('我们得快点。', '快点')).toMatch(/hurry/)
    expect(at('一行字', '行')).toBe('row')
    expect(at('那行，我们走吧。', '行')).toMatch(/OK/)
    // Right at HEAD 49821e9 (the backlog audit): kept as they are.
    for (const en of ['', 'The food at this restaurant is very good.']) expect(at('这家店的菜很好吃。', '店', en)).toMatch(/shop|restaurant/)
    expect(at('明天要下雨。', '要')).toMatch(/going to/)
    expect(at('那条消息你看了吗？', '条')).toMatch(/measure: messages/)
    expect(at('他点了点头。', '点')).toMatch(/nod/)
    expect(at('把盘子洗一下。', '盘子')).toMatch(/plate/)
    expect(at('你的爱好是什么？', '爱好')).toMatch(/hobby/)
    expect(at('你把这个转发给我。', '转发')).toMatch(/forward/)
    expect(at('车停在楼下了。', '停')).toMatch(/park/)
  })

  test('round 9: a measure word after a count shows what it counts on one line, never cut', () => {
    const chars = [...(dictionary as unknown as { data: { words: string[] } }).data.words[1]!]
    const cut: string[] = []
    for (const ch of chars) {
      const entry = dictionary.lookup(ch)
      if (entry === undefined || entry.properOnly || entry.hsk === 0 || entry.hsk > 4) continue
      if (!entry.readings.some((reading) => reading.senses.some((sense) => /classifier/i.test(sense)))) continue
      for (const lead of ['两', '这']) {
        const tokens = analyzer.split(`${lead}${ch}东西`)
        const index = tokens.findIndex((token) => token.text === ch)
        if (index < 0) continue
        const meaning = meaningInSentence(dictionary, tokens, index, '').meaning
        if (meaning.includes('…') || /grain that/.test(meaning)) cut.push(`${lead}${ch}: ${meaning}`)
      }
    }
    expect(cut).toEqual([])
  })

  // The same 163 cases through Gemini (`refineLines`) run in gemini-live.test.ts, with the real key.
})

describe('round 9 fixes (council round 9: A3, A6, A7)', () => {
  const at = (zh: string, word: string, en = '') => {
    const tokens = analyzer.split(zh)
    const index = tokens.findIndex((token) => token.text === word)
    return index < 0 ? { meaning: `not split out: ${tokens.map((t) => t.text).join(' ')}`, reading: '' } : { meaning: meaningInSentence(dictionary, tokens, index, en).meaning, reading: tokens[index]!.numbered }
  }

  test('the families, written before running, with the translation and without', () => {
    const lines: string[] = []
    const misses: string[] = []
    for (const [name, cases] of R9_FIX_FAMILIES) {
      const offline = score(cases, false)
      const translated = score(cases, true)
      lines.push(`${name} ${offline.right}/${cases.length} (${translated.right} with the translation)`)
      misses.push(...offline.misses, ...translated.misses.map((miss) => `[en] ${miss}`))
    }
    report(`round-9 fix families: ${lines.join(', ')}${misses.length > 0 ? `; misses: ${misses.join('; ')}` : ''}`)
    expect(misses).toEqual([
      // The English says "too heavy": 拿不动's own "to find too heavy" is right, not "can't".
      '[en] 箱子太重了，我拿不动。 拿不动 → to find too heavy',
      // 要 + 不会 is how the splitter reads 要不会 after a comma, as it must in 要不会做就问我 ("if you can't, ask me").
      '多穿点，要不会感冒的。 要不 → split as 多 穿 点 ， 要 不会 感冒 的 。',
      '带把伞，要不会淋湿。 要不 → split as 带 把 伞 ， 要 不会 淋湿 。',
      '[en] 多穿点，要不会感冒的。 要不 → split as 多 穿 点 ， 要 不会 感冒 的 。',
      '[en] 带把伞，要不会淋湿。 要不 → split as 带 把 伞 ， 要 不会 淋湿 。',
    ])
  })

  test('调 is read tiáo "to adjust" at home and diào when someone is moved or a song has a key', () => {
    const [, cases] = R9_FIX_FAMILIES[0]!
    const readings = cases.map((testCase) => at(testCase.zh, '调').reading)
    expect(readings).toEqual([...Array(12).fill('tiao2'), ...Array(4).fill('diao4')])
    expect(analyzer.split('把空调调低一点。').find((token) => token.text === '调')!.respelling).toBe(analyzer.split('空调').find((token) => token.text === '空调')!.readings[1]!.respelling)
  })

  test('the translation defeats a rule it contradicts, and only then', () => {
    const wrong = R9_TRANSLATION_OVER_RULE.filter((testCase) => !testCase.ok.test(at(testCase.zh, testCase.word, testCase.en).meaning)).map((testCase) => `${testCase.zh} ${testCase.word} → ${at(testCase.zh, testCase.word, testCase.en).meaning}`)
    expect(wrong).toEqual([])
    // The rule stands when the English agrees, or says it with words another word of the line owns.
    expect(at('我明天要去。', '要', "I'm going tomorrow.").meaning).toBe('going to; will')
    expect(at('车停在楼下。', '停', 'The car is parked downstairs.').meaning).toMatch(/park/)
    // One light English word is no evidence: "get some cash", "the meeting runs until three", "dead tired".
    expect(at('我去楼下取个钱。', '取', "I'm going downstairs to get some cash.").meaning).toMatch(/withdraw/)
    expect(at('会议开到三点。', '开', 'The meeting runs until three.').meaning).toMatch(/hold/)
  })

  test('倒 falls (dǎo) when a standing thing goes over, and stays dào when poured or upside down', () => {
    expect(at('树倒了。', '倒').reading).toBe('dao3')
    expect(at('椅子倒了。', '倒').reading).toBe('dao3')
    expect(at('水倒了吗？', '倒').reading).toBe('dao4')
    expect(at('字写倒了。', '倒').reading).toBe('dao4')
  })

  test('这间 and the measures beside it stand for "this one"; the verb said twice is "a little"', () => {
    for (const zh of ['我住这间。', '就这间吧。', '这间。', '那间更大。']) expect(at(zh, '间').meaning).toBe('(measure: rooms)')
    expect(at('那张是谁的？', '张').meaning).toMatch(/measure/)
    // A measure that is a household thing on its own stays that thing.
    expect(at('这床很舒服。', '床').meaning).toMatch(/bed/)
    expect(at('这水太烫了。', '水').meaning).toBe('water')
    expect(analyzer.split('开窗通通风。').map((token) => token.text).join(' ')).toBe('开 窗 通 通风 。')
    expect(at('开窗通通风。', '通').meaning).toBe('(briefly; a little)')
    expect(at('开窗通通风。', '通风').meaning).toBe('to ventilate')
    for (const [zh, first] of [['散散步', '散'], ['聊聊天', '聊'], ['晒晒太阳', '晒']] as const) expect(at(zh, first).meaning).toBe('(briefly; a little)')
    // A doubled adverb before a verb stays: 偷偷看, 天天吃.
    expect(analyzer.split('偷偷看').map((token) => token.text)).toEqual(['偷偷', '看'])
    expect(analyzer.split('天天吃').map((token) => token.text)).toEqual(['天天', '吃'])
  })
})
