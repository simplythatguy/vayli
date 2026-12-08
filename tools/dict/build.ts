/**
 * Builds src/assets/dict/zh-dictionary.data.ts from downloaded sources.
 *
 *   bash tools/dict/fetch.sh <sources-dir>
 *   bun tools/dict/build.ts <sources-dir>
 *
 * Sources (see src/assets/dict/NOTICE.md for licences):
 *   cedict.txt            CC-CEDICT (CC BY-SA 4.0)
 *   fw_zh_cn_full.txt     FrequencyWords, OpenSubtitles 2018 zh_cn word counts (CC BY-SA 4.0)
 *   jieba_dict.txt        jieba dict.txt word counts and POS tags (MIT)
 *   hsk_old_{1..6}.json   complete-hsk-vocabulary, HSK 2.0 lists (MIT)
 */
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { packDictionary, type SourceEntry, type SourceReading } from '../../src/core/dict/pack'

const sourcesDir = process.argv[2]
if (sourcesDir === undefined) {
  console.error('usage: bun tools/dict/build.ts <sources-dir>')
  process.exit(1)
}
const appRoot = join(import.meta.dir, '..', '..')
const outFile = join(appRoot, 'src', 'assets', 'dict', 'zh-dictionary.data.ts')

// ---------------------------------------------------------------- tuning
/** Extra cost for words known only from jieba (written text), not from conversation. */
const JIEBA_PENALTY = Number(process.env.JIEBA_PENALTY ?? 2)
/** How much a dictionary phrase is preferred over its own best decomposition. */
const COMPOSITION_BONUS = Number(process.env.COMPOSITION_BONUS ?? 1.5)
/** When true, words heard in the subtitle corpus keep their measured cost. */
const BONUS_ONLY_UNHEARD = (process.env.BONUS_ONLY_UNHEARD ?? '1') === '1'
const COST_MIN = 2
const COST_STEP = 0.25
const MAX_SENSES = 4
const MAX_READING_CHARS = 140
/** Words almost never heard in conversation keep a shorter gloss. */
const RARE_COUNT = 3
const RARE_MAX_SENSES = 1
const RARE_MAX_READING_CHARS = 48

// Default reading of a character standing on its own (not inside a longer word).
const CHAR_DEFAULTS: Record<string, string> = {
  了: 'le5', 得: 'de5', 行: 'xing2', 长: 'chang2', 还: 'hai2', 觉: 'jue2', 都: 'dou1', 着: 'zhe5', 的: 'de5',
  地: 'de5', 和: 'he2', 只: 'zhi3', 为: 'wei4', 中: 'zhong1', 要: 'yao4', 好: 'hao3', 种: 'zhong3', 干: 'gan4',
  便: 'bian4', 差: 'cha4', 教: 'jiao1', 发: 'fa1', 重: 'zhong4', 数: 'shu4', 量: 'liang4', 应: 'ying1', 假: 'jia3',
  倒: 'dao4', 空: 'kong1', 当: 'dang1', 哪: 'na3', 那: 'na4', 谁: 'shei2', 血: 'xue4', 累: 'lei4', 给: 'gei3',
  没: 'mei2', 处: 'chu4', 调: 'diao4', 乐: 'le4', 相: 'xiang1', 将: 'jiang1', 看: 'kan4', 背: 'bei4', 传: 'chuan2',
  朝: 'chao2', 结: 'jie2', 系: 'xi4', 落: 'luo4', 散: 'san4', 降: 'jiang4', 弹: 'tan2', 盛: 'cheng2', 薄: 'bao2',
  少: 'shao3', 大: 'da4', 么: 'me5', 个: 'ge4', 一: 'yi1', 不: 'bu4', 啊: 'a5', 呢: 'ne5', 吗: 'ma5', 吧: 'ba5',
  嗯: 'en4', 哦: 'o4', 呀: 'ya5', 啦: 'la5', 嘛: 'ma5', 哎: 'ai1', 唉: 'ai4', 哈: 'ha1', 似: 'si4', 曾: 'ceng2',
  省: 'sheng3', 难: 'nan2', 分: 'fen1', 卷: 'juan3', 炸: 'zha4', 喝: 'he1', 冲: 'chong1', 片: 'pian4', 转: 'zhuan3',
  奇: 'qi2', 正: 'zheng4', 参: 'can1', 塞: 'sai1', 弄: 'nong4', 熟: 'shu2', 吐: 'tu3', 过: 'guo4', 喂: 'wei4',
  咱: 'zan2', 什: 'shen2', 夫: 'fu1', 家: 'jia1', 上: 'shang4', 下: 'xia4', 拉: 'la1',
  兴: 'xing4', 恶: 'e4', 扇: 'shan4', 挑: 'tiao1', 露: 'lu4', 剥: 'bao1', 削: 'xiao1', 藏: 'cang2', 尽: 'jin4',
  划: 'hua2', 华: 'hua2', 仔: 'zai3', 模: 'mo2', 角: 'jiao3', 率: 'lu:4', 识: 'shi2', 圈: 'quan1', 漂: 'piao4',
  折: 'zhe2', 称: 'cheng1',
  // From tools/dict/audit-readings.ts (2026-12-07): compounds and sense counts pick a reading that is rare on its own.
  与: 'yu3', 喔: 'o1', 混: 'hun4', 诶: 'ei2', 咋: 'za3', 贾: 'Jia3', 蛤: 'ha2', 载: 'zai4', 哩: 'li5', 钻: 'zuan1',
  冯: 'Feng2', 哗: 'hua1', 扒: 'ba1', 逮: 'dai3', 扛: 'kang2',
  // A compound reading swamps the reading the character has on its own (心脏 zàng, 桌子 zi, 冠军 guàn, 柏林 Bó).
  子: 'zi3', 喽: 'lou5', 咯: 'lo5', 脏: 'zang1', 哄: 'hong3', 冠: 'guan1', 幢: 'zhuang4', 柏: 'bai3', 忒: 'tei1',
  藉: 'jie4', 咽: 'yan4', 刨: 'pao2', 轧: 'ya4',
}

// Default reading of a whole word whose CC-CEDICT readings tie.
const WORD_DEFAULTS: Record<string, string> = {
  东西: 'dong1 xi5', 地道: 'di4 dao5', 大夫: 'dai4 fu5', 不是: 'bu4 shi4', 人家: 'ren2 jia5', 多少: 'duo1 shao5',
  地方: 'di4 fang5', 大意: 'da4 yi5', 兄弟: 'xiong1 di4', 好吃: 'hao3 chi1', 不得了: 'bu4 de2 liao3', 得了: 'de2 le5',
  对头: 'dui4 tou5', 运气: 'yun4 qi5', 生意: 'sheng1 yi5', 买卖: 'mai3 mai5', 下来: 'xia4 lai5',
  起来: 'qi3 lai5', 出来: 'chu1 lai2', 过来: 'guo4 lai5', 回来: 'hui2 lai5',
  地下: 'di4 xia4', 精神: 'jing1 shen2', 便宜: 'pian2 yi5', 还是: 'hai2 shi5', 要是: 'yao4 shi5', 得到: 'de2 dao4',
  觉得: 'jue2 de5', 长大: 'zhang3 da4', 好好: 'hao3 hao3', 只是: 'zhi3 shi4', 一会儿: 'yi1 hui4 r5', 干净: 'gan1 jing4',
  干活: 'gan4 huo2', 干嘛: 'gan4 ma2', 为了: 'wei4 le5', 因为: 'yin1 wei4', 认为: 'ren4 wei2', 一下: 'yi1 xia4',
  一点: 'yi1 dian3', 了解: 'liao3 jie3', 着急: 'zhao2 ji2', 睡着: 'shui4 zhao2', 差不多: 'cha4 bu5 duo1',
  教室: 'jiao4 shi4', 头发: 'tou2 fa5', 爱好: 'ai4 hao4', 重新: 'chong2 xin1', 应该: 'ying1 gai1', 空调: 'kong1 tiao2',
  有空: 'you3 kong4', 银行: 'yin2 hang2', 不行: 'bu4 xing2', 音乐: 'yin1 yue4', 快乐: 'kuai4 le4',
  疏散: 'shu1 san4', 当天: 'dang4 tian1', 当晚: 'dang4 wan3',
  // 妻子 qīzi "wife", not qīzǐ "wife and children" (round 3B review of the 301st to 600th most heard words).
  妻子: 'qi1 zi5',
  // 告诉 gào su "to tell", not gào sù "to press charges".
  告诉: 'gao4 su5',
}

// First sense to show for a reading when CC-CEDICT's order leads with a rare meaning.
const SENSE_OVERRIDES: Record<string, string> = {
  '干 gan4': 'to do; to work',
  '行 xing2': 'OK; all right; capable',
  '长 zhang3': 'to grow; chief',
  '得 dei3': 'to have to; must',
  '还 huan2': 'to give back; to return',
  '觉 jiao4': 'a sleep; a nap',
  '都 du1': 'capital city',
  '过 guo5': '(experienced action marker)',
  '地 de5': '(adverb marker) -ly',
  '只 zhi1': '(classifier for animals, one of a pair)',
  '种 zhong4': 'to plant; to grow',
  '要 yao4': 'to want; will; need to',
  '好 hao3': 'good; well; OK',
  // Moves an existing sense first: in speech 先生 is "Mr.; sir; husband", and 好热 is "so hot".
  '先生 xian1 sheng5': 'gentleman; sir; mister (Mr.)',
  '热 re4': 'hot (of weather)',
  // The 300 most heard words (2026-12-07 review, docs/learning-core.md "Meaning in this sentence"): the meaning a
  // word has most often in everyday speech goes first, where CC-CEDICT leads with a rarer or older one
  // (才 "ability", 别 "to leave", 后 "empress", 当 "ding dong", 被 "quilt"). The first part, up to ";", is the
  // word's short gloss everywhere; the meaning in a sentence still follows the context rules (src/core/sense.ts).
  '不 bu4': 'not; no',
  '在 zai4': 'at; in; to be (at)',
  '想 xiang3': 'to want to; to think; to miss',
  '做 zuo4': 'to do; to make',
  '给 gei3': 'to give; for; to',
  '让 rang4': 'to let; to make (someone)',
  '上 shang4': 'on; up; to go to; last (week)',
  '下 xia4': 'down; under; next (week); to get off',
  '个 ge4': '(measure word)',
  '被 bei4': 'passive marker: by; quilt',
  '跟 gen1': 'with; and; to follow',
  '过 guo4': 'to pass; to cross; to spend (time)',
  '就 jiu4': 'then; just; right away',
  '还 hai2': 'still; also; even more',
  '快 kuai4': 'fast; quick; soon; almost',
  '找 zhao3': 'to look for; to find',
  '才 cai2': 'only then; just; only',
  '死 si3': 'to die; dead; extremely',
  '请 qing3': 'please; to invite; to treat',
  '里 li3': 'in; inside',
  '们 men5': '(plural)',
  '可 ke3': 'but; really; can',
  '哪 na3': 'which',
  '太 tai4': 'too; so',
  '当 dang1': 'to be (a role); when; as',
  '最 zui4': 'most; -est',
  '带 dai4': 'to bring; to take; belt',
  '并 bing4': 'and; (not) at all',
  '点 dian3': "a bit; o'clock; to order; dot",
  '钱 qian2': 'money; cash',
  '后 hou4': 'after; behind; back',
  '嗨 hai1': 'hi; hey',
  '号 hao4': 'number; date (of the month)',
  '于 yu2': 'at; in; to',
  '呃 e4': 'er; um',
  '您 nin2': 'you (polite)',
  '先 xian1': 'first; earlier',
  '以 yi3': 'with; by; in order to',
  '别 bie2': "don't; other",
  '叫 jiao4': 'to call; to be called; to ask',
  '比 bi3': 'than; to compare',
  '或 huo4': 'or; maybe',
  '坐 zuo4': 'to sit; to take (a bus etc)',
  '那 na4': 'that; then (so)',
  '得 de5': '(links a verb to how)',
  '一起 yi1 qi3': 'together',
  '一直 yi1 zhi2': 'all along; always; straight on',
  '一次 yi1 ci4': 'once; one time',
  '还是 hai2 shi5': 'still; or; had better',
  '还有 hai2 you3': 'and also; still have',
  '当然 dang1 ran2': 'of course',
  '明白 ming2 bai5': 'to understand; clear',
  '没事 mei2 shi4': "it's OK; never mind; free",
  '不会 bu4 hui4': "won't; can't; unlikely",
  '不过 bu4 guo4': 'but; however; only',
  '不错 bu4 cuo4': 'not bad; pretty good',
  '不在 bu4 zai4': 'not here; not in',
  '不用 bu4 yong4': "no need to; don't bother",
  '不行 bu4 xing2': 'no; not OK; no good',
  '准备 zhun3 bei4': 'to prepare; to plan to',
  '意思 yi4 si5': 'meaning; idea',
  '你们 ni3 men5': 'you all',
  '谢谢 xie4 xie5': 'thanks; thank you',
  '这么 zhe4 me5': 'so; like this',
  '工作 gong1 zuo4': 'work; job; to work',
  '正在 zheng4 zai4': '-ing right now',
  '快点 kuai4 dian3': 'hurry up; faster',
  '最好 zui4 hao3': 'had better; best',
  '等等 deng3 deng3': 'wait a sec; and so on',
  '肯定 ken3 ding4': 'definitely; surely',
  '过来 guo4 lai5': 'to come over',
  '过期 guo4 qi1': 'to expire; to be overdue',
  '是不是 shi4 bu5 shi4': "is it…?; isn't it?",
  '到底 dao4 di3': 'after all; on earth; finally',
  '知道了 zhi1 dao4 le5': 'got it; OK',
  '对了 dui4 le5': 'oh right; by the way',
  '有了 you3 le5': "got it!; I've got it",
  '那是 na4 shi5': 'of course; sure',
  // Grammar words and complements (same review).
  '关 guan1': 'to close; to turn off',
  '错 cuo4': 'wrong; mistake',
  '坏 huai4': 'broken; bad',
  '进 jin4': 'to go in; to enter',
  '满 man3': 'full',
  '一点儿 yi1 dian3 r5': 'a bit; a little',
  '再说 zai4 shuo1': 'later; besides; to say again',
  '门 men2': 'door; gate',
  '拿 na2': 'to take; to get; to hold',
  '年 nian2': 'year',
  '月 yue4': 'month; moon',
  '地 di4': 'ground; floor; earth',
  // Round 2 (reviewer's offline probe): what these mean said to someone at home. The other uses stay as senses and the
  // context rules pick them (加油 at the petrol station, 不好意思 + a verb, 厉害 after 得; src/core/sense.ts).
  '加油 jia1 you2': 'come on!; keep going; to refuel',
  '不好意思 bu4 hao3 yi4 si5': 'sorry; excuse me; embarrassed',
  '慢走 man4 zou3': 'take care; bye (to someone leaving)',
  '辛苦 xin1 ku3': 'hard; tiring; to work hard',
  '厉害 li4 hai5': 'amazing; formidable; severe',
  // Round 3B (2026-12-08): the next 300 most heard words (rank 301 to 600 by cost), checked by hand the same way.
  // 穿 led with "to bore through" and lost "to wear" to the four-sense limit; 倒 dào led with "to invert".
  '穿 chuan1': 'to wear; to put on (clothes, shoes etc.)',
  '倒 dao4': 'to pour out; to tip out; to dump',
  '刚 gang1': 'just; only a short while ago',
  '话 hua4': 'words; what someone said; speech',
  '啥 sha2': 'what',
  '挺 ting3': 'quite; very; straight',
  '好好 hao3 hao3': 'well; thoroughly; carefully; properly',
  '家伙 jia1 huo5': 'guy; chap',
  '宝贝 bao3 bei4': 'darling; baby; treasure',
  '太太 tai4 tai5': 'wife; Mrs.',
  '根本 gen1 ben3': '(not) at all; simply; fundamental',
  '确定 que4 ding4': 'sure; to make sure; definite',
  '不管 bu4 guan3': 'no matter; regardless of',
  '担心 dan1 xin1': 'to worry; worried',
  '帮助 bang1 zhu4': 'to help; to assist',
  '关于 guan1 yu2': 'about; concerning',
  '愿意 yuan4 yi4': 'to be willing; to want to',
  '拜托 bai4 tuo1': 'please!; to ask a favor',
  '作为 zuo4 wei2': 'as (in the capacity of)',
  '主意 zhu3 yi5': 'idea; plan',
  '特别 te4 bie2': 'very; especially; particularly',
  '大概 da4 gai4': 'probably; roughly; about',
  '绝对 jue2 dui4': 'absolutely; absolute',
  '由 you2': 'by; from; because of',
}

/** Spoken words CC-CEDICT lacks (each also one-clause-only, below). */
const EXTRA_ENTRIES: readonly { readonly word: string; readonly pinyin: string; readonly senses: readonly string[] }[] = [
  { word: '好的', pinyin: 'hao3 de5', senses: ['OK; sure; all right'] },
]

// Words that are a word only as a clause of their own (with particles at most): 好的 "OK" but 好的东西 "good
// things"; 知道了 "got it" but 我知道了 "I know (now)"; 对了 "by the way" but 你说对了 "you got it right";
// 那是 "of course" but 那是什么 "what is that"; a greeting is a clause of its own, so 你好厉害 is 你 好 厉害 "you're so
// good", not "hello" + 厉害. Inside a longer clause the splitter divides them.
const ALONE = new Set('好的 知道了 对了 有了 那是 是的 你好'.split(' '))

// Dictionary entries whose idiomatic sense is far rarer in speech than the
// two words they are made of (我去 "WTF" vs 我 去 "I go"; 坏了 "shoot!" vs 坏 了
// "broke"). Splitting them is the safer default.
// 不想 "unexpectedly" is 不 想 "don't want to" in speech; the others swallow an ordinary pair (你等一下 is not
// 你等 "you all", 我跟人说 not 跟人 "to marry", 把门关上 not 把门 "to keep goal").
const PREFER_SPLIT = new Set('我去 家的 坏了 完了 水下 到家 个人 好多 放进 没了 到了 想睡 得很 穿着 不想 你我 了了 很是 走你 你等 我等 把门 跟人 给事 在教 到得 对地'.split(' '))
const PREFER_SPLIT_PENALTY = 3

// Function words that are never coloured or counted.
const PARTICLES = new Set(
  '的 地 得 了 着 过 吗 呢 吧 啊 呀 啦 嘛 哦 噢 喔 嗯 哎 唉 哈 呗 咯 嘞 哇 么 哟 呐 嘿 诶 欸 哼 喽 啰 嗬'.split(' '),
)
// 过/得/着/地 are content words in some readings; the sentence layer decides per token.

// ---------------------------------------------------------------- read sources
function lines(path: string): string[] {
  return readFileSync(path, 'utf8').split(/\r?\n/)
}

interface RawReading {
  pinyin: string
  senses: string[]
  order: number
  /** The traditional forms merged into this reading, each with its own senses (see `mergeTraditionalForms`). */
  forms?: { traditional: string; senses: string[] }[]
}

const cedict = new Map<string, RawReading[]>()
/** Every CC-CEDICT line as [traditional, simplified], to weigh traditional forms by the heard words that use them. */
const headwords: [string, string][] = []
let order = 0
const cedictLine = /^(\S+) (\S+) \[([^\]]*)\] \/(.*)\/$/
for (const line of lines(join(sourcesDir, 'cedict.txt'))) {
  if (line.startsWith('#') || line.length === 0) continue
  const match = cedictLine.exec(line)
  if (match === null) continue
  const traditional = match[1]!
  const simplified = match[2]!
  headwords.push([traditional, simplified])
  const pinyin = match[3]!.replace(/·/g, ' ').replace(/\s+/g, ' ').trim()
  const senses = match[4]!.split('/').filter((sense) => sense.length > 0)
  const list = cedict.get(simplified) ?? []
  const same = list.find((reading) => reading.pinyin === pinyin)
  if (same !== undefined) {
    // Same reading from another traditional form (咸 "all" and 鹹 "salty" are both 咸 xián): ordered once counts are loaded.
    same.forms ??= [{ traditional: simplified, senses: same.senses }]
    same.forms.push({ traditional, senses })
  } else list.push({ pinyin, senses, order: order++, forms: traditional === simplified ? undefined : [{ traditional, senses }] })
  cedict.set(simplified, list)
}

for (const extra of EXTRA_ENTRIES) if (!cedict.has(extra.word)) cedict.set(extra.word, [{ pinyin: extra.pinyin, senses: [...extra.senses], order: order++ }])

const subtitleCounts = new Map<string, number>()
let subtitleTotal = 0
for (const line of lines(join(sourcesDir, 'fw_zh_cn_full.txt'))) {
  const space = line.lastIndexOf(' ')
  if (space <= 0) continue
  const count = Number(line.slice(space + 1))
  if (!Number.isFinite(count)) continue
  const word = line.slice(0, space)
  subtitleCounts.set(word, (subtitleCounts.get(word) ?? 0) + count)
  subtitleTotal += count
}

const jiebaCounts = new Map<string, number>()
const jiebaPos = new Map<string, string>()
let jiebaTotal = 0
for (const line of lines(join(sourcesDir, 'jieba_dict.txt'))) {
  const [word, countText, pos] = line.split(' ')
  if (word === undefined || countText === undefined) continue
  const count = Number(countText)
  jiebaCounts.set(word, count)
  if (pos !== undefined) jiebaPos.set(word, pos)
  jiebaTotal += count
}

// Single-character subtitle counts nothing else backs up are not speech. The corpus holds Big5
// subtitles decoded as GBK (是 comes out as 琌; 笵 "bamboo mold" is counted 4,209 times, more
// than 饭) and Cantonese-only characters (佢 嘅 冇 咗). Such a count is dropped when written
// text (jieba) barely knows the character and it is in almost no heard compound.
const UNBACKED_MAX_JIEBA = 10
const UNBACKED_MAX_COMPOUND_SHARE = 0.01
const compoundCounts = new Map<string, number>()
for (const [word, count] of subtitleCounts) {
  if (word.length < 2) continue
  for (const char of new Set(word)) compoundCounts.set(char, (compoundCounts.get(char) ?? 0) + count)
}
const unbacked = new Set<string>()
for (const [word, count] of subtitleCounts) {
  if (word.length !== 1) continue
  if ((jiebaCounts.get(word) ?? 0) <= UNBACKED_MAX_JIEBA && (compoundCounts.get(word) ?? 0) < UNBACKED_MAX_COMPOUND_SHARE * count) unbacked.add(word)
}
for (const word of unbacked) subtitleCounts.delete(word)

/**
 * A simplified reading merged from several traditional forms keeps CC-CEDICT's line order, which says nothing about
 * use, unless the heard words written with another form outweigh the first form's by FORM_EVIDENCE_RATIO: each form is
 * weighed by how often the longer words written with it are heard (鹹 in 鹹菜, 鹹魚… 297; 咸 62), so 咸 xián leads
 * with "salty", not "all; everyone". A first form in no heard word at all (喂, said on its own) has no evidence against
 * it and stays first. Forms that are only "variant of" go last. Measured 2026-12-07: at 4x the reorders are 咸 云 松 丰
 * 尸 筑 准 划 御 辟 (于 后 have overrides); below it they go wrong (游 "to walk" 3.4x, 奸 3.0x, 熏 1.8x).
 */
const FORM_EVIDENCE_RATIO = 4
function mergeTraditionalForms(): void {
  const merged: RawReading[] = []
  const formLengths = new Set<number>()
  const weight = new Map<string, number>()
  for (const readings of cedict.values()) {
    for (const reading of readings) {
      if (reading.forms === undefined || reading.forms.length < 2) continue
      merged.push(reading)
      for (const form of reading.forms) {
        formLengths.add(form.traditional.length)
        weight.set(form.traditional, 0)
      }
    }
  }
  for (const [traditional, simplified] of headwords) {
    const heard = subtitleCounts.get(simplified) ?? 0
    if (heard === 0) continue
    for (const length of formLengths) {
      if (length >= traditional.length) continue
      for (let i = 0; i + length <= traditional.length; i++) {
        const piece = traditional.slice(i, i + length)
        const current = weight.get(piece)
        if (current !== undefined) weight.set(piece, current + heard)
      }
    }
  }
  for (const reading of merged) {
    const forms = reading.forms!.map((form, index) => ({ form, index, variant: isVariantOnly(form.senses), heard: weight.get(form.traditional) ?? 0 }))
    const lead = forms.find((item) => !item.variant)
    const outweighs = (item: (typeof forms)[number]) => lead !== undefined && lead.heard > 0 && item.heard >= FORM_EVIDENCE_RATIO * lead.heard
    forms.sort((a, b) => Number(a.variant) - Number(b.variant) || Number(outweighs(b)) - Number(outweighs(a)) || (outweighs(a) ? b.heard - a.heard : 0) || a.index - b.index)
    reading.senses = forms.flatMap((item) => item.form.senses)
  }
}
mergeTraditionalForms()

const hskLevel = new Map<string, number>()
for (let level = 1; level <= 6; level++) {
  const list = JSON.parse(readFileSync(join(sourcesDir, `hsk_old_${level}.json`), 'utf8')) as { s: string }[]
  for (const item of list) if (!hskLevel.has(item.s)) hskLevel.set(item.s, level)
}

// ---------------------------------------------------------------- senses
function isVariantOnly(senses: readonly string[]): boolean {
  return senses.every((sense) => /^(old |archaic |unofficial |Japanese |erroneous )?variant of /i.test(sense) || /^used in /.test(sense))
}

/** A sense that is only a note on how the word is said: "Beijing pr. [zhu2 yi5]", "coll. pr.", "ancient pr.". */
const isPronunciationNote = (sense: string) => /^(\S+\.? )?pr\.$/.test(sense)

function cleanSense(sense: string): string {
  return sense
    // A whole bracketed note: "outside (also pr. [wai4 mian5] for this sense)" left "outside for this sense)".
    .replace(/\((colloquial|Taiwan|also|Beijing) pr\.[^()]*\)/g, '')
    .replace(/\(?(colloquial|Taiwan|also) pr\.( \[[^\]]*\]( or \[[^\]]*\])?)?\)?/g, '')
    .replace(/[^\s|,;/()\[\]]+\|([^\s|,;/()\[\]]+)\[/g, '$1[')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\(CL:[^)]*\)/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([;,.)])/g, '$1')
    .trim()
}

const isMinorSense = (sense: string) => /^\((bound form|literary|archaic|old)\)/.test(sense)
const isVariantSense = (sense: string) => /variant of /.test(sense)

function cleanSenses(senses: readonly string[], maxSenses: number, maxChars: number): string[] {
  const cleaned = senses.filter((sense) => !/^CL:/.test(sense)).map(cleanSense).filter((sense) => sense.length > 0 && !isPronunciationNote(sense))
  const real = cleaned.filter((sense) => !isVariantSense(sense))
  const pool = real.length > 0 ? real : cleaned
  // A word heard on its own is never a bound form, so those senses go last.
  const ordered = [...pool.filter((sense) => !isMinorSense(sense)), ...pool.filter(isMinorSense)]
  const out: string[] = []
  let total = 0
  for (const sense of ordered) {
    if (out.includes(sense)) continue
    if (out.length > 0 && (total + sense.length > maxChars || out.length >= maxSenses)) break
    out.push(sense)
    total += sense.length
  }
  return out
}

// ---------------------------------------------------------------- reading order
const isProper = (pinyin: string) => /^[A-Z]/.test(pinyin)
const isSurnameOnly = (senses: readonly string[]) => senses.every((sense) => /^surname /.test(sense))

/**
 * Every sense is literary, archaic or old: a reading people do not say. ("Bound
 * form" is not counted: CC-CEDICT marks every sense of 术 shù that way, which
 * says 术 is not a word on its own, not that the reading is rare.)
 */
const isMinorOnly = (senses: readonly string[]) =>
  senses.filter((sense) => !/^CL:/.test(sense)).every((sense) => /^\((literary|archaic|old|classical)\)/.test(sense) || /^(old|archaic) /.test(sense))

/**
 * What kind of reading it is: ordinary readings first, then literary-only,
 * surname-only, variant-only and proper-noun readings. How common a reading is
 * decides between readings of the same kind (see `orderReadings`), never the
 * number of senses CC-CEDICT happens to list: 雨 yù "(literary) to rain; to
 * fall; to precipitate; to wet" has more senses than 雨 yǔ "rain".
 */
function readingScore(reading: RawReading): number {
  let score = 0
  if (!isProper(reading.pinyin)) score += 100
  if (isVariantOnly(reading.senses)) score -= 60
  if (isSurnameOnly(reading.senses)) score -= 40
  if (isMinorOnly(reading.senses)) score -= 20
  return score
}
const senseCount = (reading: RawReading) => reading.senses.filter((sense) => !/^CL:/.test(sense)).length

// Character readings weighted by how often the compounds that use them are heard.
const charReadingWeight = new Map<string, number>()
for (const [word, readings] of cedict) {
  if (word.length < 2) continue
  const count = subtitleCounts.get(word) ?? 0
  if (count === 0) continue
  const syllables = readings[0]!.pinyin.toLowerCase().split(' ')
  if (syllables.length !== word.length) continue
  for (let i = 0; i < word.length; i++) {
    const key = word[i] + ' ' + syllables[i]
    charReadingWeight.set(key, (charReadingWeight.get(key) ?? 0) + count)
  }
}

/** Default readings that name no reading of their word would silently do nothing: fail the build instead. */
const deadDefaults: string[] = []
for (const [table, defaults] of [['CHAR_DEFAULTS', CHAR_DEFAULTS], ['WORD_DEFAULTS', WORD_DEFAULTS]] as const) {
  for (const [word, pinyin] of Object.entries(defaults)) {
    const readings = cedict.get(word) ?? []
    if (!readings.some((reading) => reading.pinyin === pinyin)) deadDefaults.push(`${table}: ${word} "${pinyin}" is not one of [${readings.map((reading) => reading.pinyin).join(' | ')}]`)
  }
}
for (const key of Object.keys(SENSE_OVERRIDES)) {
  const space = key.indexOf(' ')
  const word = key.slice(0, space)
  if (!(cedict.get(word) ?? []).some((reading) => reading.pinyin === key.slice(space + 1))) deadDefaults.push(`SENSE_OVERRIDES: "${key}" names no reading`)
}
for (const word of ALONE) if (!cedict.has(word)) deadDefaults.push(`ALONE: ${word} is not a headword`)
if (deadDefaults.length > 0) throw new Error('Default readings that match no CC-CEDICT reading:\n' + deadDefaults.join('\n'))

function orderReadings(word: string, readings: RawReading[]): RawReading[] {
  const preferred = word.length === 1 ? CHAR_DEFAULTS[word] : WORD_DEFAULTS[word]
  return readings.slice().sort((a, b) => {
    if (preferred !== undefined) {
      if (a.pinyin === preferred && b.pinyin !== preferred) return -1
      if (b.pinyin === preferred && a.pinyin !== preferred) return 1
    }
    const score = readingScore(b) - readingScore(a)
    if (score !== 0) return score
    if (word.length === 1) {
      // How often the compounds that use each reading are heard.
      const weight =
        (charReadingWeight.get(word + ' ' + b.pinyin.toLowerCase()) ?? 0) -
        (charReadingWeight.get(word + ' ' + a.pinyin.toLowerCase()) ?? 0)
      if (weight !== 0) return weight
    }
    const senses = Math.min(10, senseCount(b)) - Math.min(10, senseCount(a))
    if (senses !== 0) return senses
    return a.order - b.order
  })
}

// ---------------------------------------------------------------- costs
const costs = new Map<string, number>()
const words = Array.from(cedict.keys()).sort((a, b) => a.length - b.length)
const unknownCost = -Math.log(0.5 / subtitleTotal)

function bestSplitCost(word: string): number {
  const best = new Array<number>(word.length + 1).fill(Infinity)
  best[0] = 0
  for (let i = 0; i < word.length; i++) {
    if (best[i] === Infinity) continue
    for (let j = i + 1; j <= word.length && j - i < word.length; j++) {
      const piece = word.slice(i, j)
      const cost = costs.get(piece) ?? (j - i === 1 ? unknownCost : undefined)
      if (cost === undefined) continue
      if (best[i]! + cost < best[j]!) best[j] = best[i]! + cost
    }
  }
  return best[word.length]!
}

for (const word of words) {
  const subtitle = subtitleCounts.get(word)
  const jieba = jiebaCounts.get(word)
  let cost = Infinity
  if (subtitle !== undefined && subtitle > 0) cost = -Math.log(subtitle / subtitleTotal)
  if (jieba !== undefined && jieba > 0) cost = Math.min(cost, -Math.log(jieba / jiebaTotal) + JIEBA_PENALTY)
  if (word.length > 1 && (!BONUS_ONLY_UNHEARD || subtitle === undefined)) cost = Math.min(cost, bestSplitCost(word) - COMPOSITION_BONUS)
  if (cost === Infinity) cost = unknownCost
  if (PREFER_SPLIT.has(word)) cost = Math.max(cost, bestSplitCost(word) + PREFER_SPLIT_PENALTY)
  costs.set(word, cost)
}

// ---------------------------------------------------------------- pack
const entries: SourceEntry[] = []
let droppedProper = 0
for (const word of words) {
  const raw = orderReadings(word, cedict.get(word)!)
  const heard = subtitleCounts.get(word) ?? 0
  const properOnly = raw.every((reading) => isProper(reading.pinyin))
  // Names and places nobody says in the subtitle corpus are dropped to keep the asset small.
  if (properOnly && heard === 0 && !jiebaCounts.has(word) && word.length > 1) {
    droppedProper++
    continue
  }
  const rare = heard < RARE_COUNT
  const readings: SourceReading[] = raw.map((reading) => {
    const override = SENSE_OVERRIDES[word + ' ' + reading.pinyin]
    const senses = cleanSenses(reading.senses, rare ? RARE_MAX_SENSES : MAX_SENSES, rare ? RARE_MAX_READING_CHARS : MAX_READING_CHARS)
    return { pinyin: reading.pinyin, senses: override === undefined ? senses : [override, ...senses.filter((sense) => sense !== override)] }
  })
  const pos = jiebaPos.get(word)
  entries.push({
    word,
    readings,
    cost: costs.get(word)!,
    hsk: hskLevel.get(word) ?? 0,
    particle: PARTICLES.has(word) || (word.length === 1 && (pos === 'y' || pos === 'e')),
    properOnly,
    alone: ALONE.has(word),
  })
}

const notice =
  'CC-CEDICT (MDBG, CC BY-SA 4.0); word counts from FrequencyWords OpenSubtitles 2018 zh_cn (Hermit Dave, CC BY-SA 4.0) and jieba dict.txt (MIT); HSK 2.0 lists from complete-hsk-vocabulary (MIT). See src/assets/dict/NOTICE.md.'
const data = packDictionary(entries, {
  costMin: COST_MIN,
  costStep: COST_STEP,
  unknownCost: Math.max(unknownCost, COST_MIN + COST_STEP * 89),
  notice,
})

const header = `// Generated by tools/dict/build.ts. Do not edit by hand.\n// ${notice}\nimport type { DictionaryData } from '../../core/dict/format'\n\n`
const body = `const data: DictionaryData = ${JSON.stringify(data)}\n\nexport default data\n`
writeFileSync(outFile, header + body)
console.log(
  JSON.stringify(
    {
      entries: entries.length,
      droppedProper,
      maxWordLength: data.words.length - 1,
      bytes: statSync(outFile).size,
      unbackedSubtitleCounts: unbacked.size,
      wordsChars: data.words.reduce((sum, packed) => sum + packed.length, 0),
      dataChars: data.data.length,
      subtitleTotal,
      jiebaTotal,
    },
    null,
    2,
  ),
)
