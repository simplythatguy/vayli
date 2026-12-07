import { describe, expect, test } from 'bun:test'
import { Analyzer, loadDictionary } from '../index'

const analyzer = new Analyzer(loadDictionary())

/** "word[pinyin]" for every token with pinyin. */
function read(text: string): string {
  return analyzer
    .split(text)
    .filter((token) => token.pinyin.length > 0)
    .map((token) => `${token.text}[${token.pinyin}]`)
    .join(' ')
}

function pinyinOf(text: string, word: string): string | undefined {
  return analyzer.split(text).find((token) => token.text === word)?.pinyin
}

describe('tone changes', () => {
  test('不 becomes bú before a fourth tone and neutral in A-不-A questions', () => {
    expect(pinyinOf('不是', '不是')).toBe('búshì')
    expect(pinyinOf('我不要', '不要')).toBe('búyào')
    expect(pinyinOf('不客气', '不客气')).toBe('búkèqi')
    expect(pinyinOf('我不去', '不')).toBe('bú')
    expect(pinyinOf('我不吃', '不')).toBe('bù')
    expect(pinyinOf('不好', '不好')).toBe('bùhǎo')
    expect(read('好不好')).toBe('好不好[hǎobuhǎo]')
    expect(read('你去不去')).toBe('你[nǐ] 去[qù] 不[bu] 去[qù]')
  })

  test('一 changes with the next tone but not when counting', () => {
    expect(pinyinOf('一个', '一个')).toBe('yíge')
    expect(pinyinOf('一样', '一样')).toBe('yíyàng')
    expect(pinyinOf('一起', '一起')).toBe('yìqǐ')
    expect(pinyinOf('一天', '一')).toBe('yì')
    expect(pinyinOf('第一', '第一')).toBe('dìyī')
    expect(pinyinOf('十一', '十一')).toBe('shíyī')
    expect(pinyinOf('一百块', '一百')).toBe('yìbǎi')
    expect(pinyinOf('一万块', '一万')).toBe('yíwàn')
    expect(pinyinOf('看一看', '看一看')).toBe('kànyikàn')
    expect(pinyinOf('他说一', '一')).toBe('yī')
  })

  test('third-tone pairs', () => {
    expect(pinyinOf('你好', '你好')).toBe('níhǎo')
    expect(read('我很好')).toBe('我[wǒ] 很[hén] 好[hǎo]')
    expect(read('只有我')).toBe('只有[zhíyǒu] 我[wǒ]')
    expect(pinyinOf('可以', '可以')).toBe('kéyǐ')
    // Punctuation separates clauses.
    expect(read('好，好')).toBe('好[hǎo] 好[hǎo]')
    expect(analyzer.split('你好').find((token) => token.text === '你好')?.citation).toBe('nǐ hǎo')
  })
})

describe('multi-reading characters in context', () => {
  test('resolved by the word they are in', () => {
    expect(pinyinOf('我们去银行', '银行')).toBe('yínháng')
    expect(pinyinOf('我想睡觉', '睡觉')).toBe('shuìjiào')
    expect(pinyinOf('你觉得呢', '觉得')).toBe('juéde')
    expect(pinyinOf('他长大了', '长大')).toBe('zhǎngdà')
    expect(pinyinOf('你还是去吧', '还是')).toBe('háishi')
    expect(pinyinOf('首都', '首都')).toBe('shǒudū')
    expect(pinyinOf('我了解', '了解')).toBe('liáojiě')
    expect(pinyinOf('东西', '东西')).toBe('dōngxi')
  })

  test('resolved by neighbouring words when standing alone', () => {
    expect(pinyinOf('我得走了', '得')).toBe('déi')
    expect(pinyinOf('跑得很快', '得')).toBe('de')
    expect(pinyinOf('吃饭了', '了')).toBe('le')
    expect(pinyinOf('这个行吗', '行')).toBe('xíng')
    expect(pinyinOf('这条路很长', '长')).toBe('cháng')
    expect(pinyinOf('头发长了', '长')).toBe('zhǎng')
    expect(pinyinOf('你还在吗', '还')).toBe('hái')
    expect(pinyinOf('我明天还你钱', '还')).toBe('huán')
    expect(pinyinOf('我们都去', '都')).toBe('dōu')
    expect(pinyinOf('我想睡一觉', '觉')).toBe('jiào')
    expect(pinyinOf('一只猫', '只')).toBe('zhī')
    expect(pinyinOf('衣服干了', '干')).toBe('gān')
    expect(pinyinOf('你在干嘛', '干嘛')).toBe('gànmá')
    expect(pinyinOf('他看着我', '着')).toBe('zhe')
    expect(pinyinOf('我昨天拖过地了', '地')).toBe('dì')
    expect(pinyinOf('慢慢地走', '地')).toBe('de')
  })
})

describe('particles and glosses', () => {
  test('particles are flagged and never learnable', () => {
    const tokens = analyzer.split('你吃饭了吗？我去过，跑得很快。')
    const particles = tokens.filter((token) => token.particle).map((token) => token.text)
    expect(particles).toEqual(['了', '吗', '过', '得'])
    for (const token of tokens) if (token.particle || token.kind === 'punct') expect(token.learnable).toBe(false)
    expect(tokens.find((token) => token.text === '吃饭')?.learnable).toBe(true)
  })

  test('得 meaning "must" and 过 meaning "cross" are content words', () => {
    expect(analyzer.split('我得走').find((token) => token.text === '得')?.particle).toBe(false)
    expect(analyzer.split('我要过去').some((token) => token.particle)).toBe(false)
  })

  test('each token carries the gloss of the reading used', () => {
    expect(analyzer.split('你好').find((token) => token.text === '你好')?.gloss).toBe('hello')
    expect(analyzer.split('我得走了').find((token) => token.text === '得')?.gloss).toMatch(/must|have to/)
    expect(analyzer.split('我明天还你钱').find((token) => token.text === '还')?.gloss).toMatch(/return|give back/)
  })

  test('sentence pinyin for replies', () => {
    expect(analyzer.pinyin('不客气')).toBe('búkèqi')
    expect(analyzer.pinyin('我听不懂')).toBe('wǒ tīngbudǒng')
  })
})
