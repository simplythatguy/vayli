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
import { contentStems, isVulgar, MAX_MEANING_LENGTH, plainMeaning, splitVulgar, VULGAR_WORD } from '../../src/core/sense'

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
  // Round 6: 老公 is "husband" (lǎogōng). CC-CEDICT's lǎogong "eunuch" led because it has more senses ("see also 老公").
  老公: 'lao3 gong1',
  // Round 7: 这样省事 "saves trouble" (shěngshì); CC-CEDICT's xǐngshì "perceptive" led.
  省事: 'sheng3 shi4',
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
  // Round 4 (2026-12-08). Household meanings a reviewer found wrong with no translation: 修 led with "to decorate" (叫人来
  // 修 is "to repair"), 刷 with "a brush" (锅还没刷 is "to scrub"), 一会儿 with "a moment" but its "now...now..." matched
  // "just now" in a translation (the rule in sense.ts decides it; this is its short gloss).
  '修 xiu1': 'to repair; to fix',
  '刷 shua1': 'to scrub; to brush',
  '一会儿 yi1 hui4 r5': 'a moment; in a moment; a while',
  // A short gloss now shows a second sense only from the same sense (sense.ts, `fallback`). The 1,200 most heard words
  // were compared before and after that change; these had shown their everyday meaning only as the second sense
  // (走 "to walk; to go", 赢 "to beat; to win"), or never (接下来 "to accept", 男 "baron", 不然 "not so").
  '湿 shi1': 'wet; damp; moist',
  '走 zou3': 'to go; to leave; to walk',
  '赢 ying2': 'to win; to beat',
  '一般 yi1 ban1': 'ordinary; general; so-so',
  '队 dui4': 'team; squad; group',
  '晚饭 wan3 fan4': 'dinner; supper; evening meal',
  '男 nan2': 'male; man',
  '接下来 jie1 xia4 lai2': 'next; following',
  '不然 bu4 ran2': 'otherwise; or else',
  // The round-4 blind set's one dictionary error: 门铃响了 is the bell ringing, not an "echo".
  '响 xiang3': 'to make a sound; to ring; loud',
  // Merged written forms (see mergeTraditionalForms): every heard character whose reading merges several traditional
  // forms was checked by hand for its sense said on its own (132 characters with a subtitle count, 2026-12-08). Moved:
  // 困 睏 "sleepy" (很困 184, 好困 64 in the subtitles; 困 alone is never "to trap" at home), 面 麵 "noodles" (吃面),
  // 表 錶 "watch", 周 週 "week", 丑 醜 "ugly", 闲 閒 "idle" (was "enclosure"), 台 臺 "platform" (was "(classical) you"),
  // 冲 "to rinse", 布 "cloth", 克 "gram", 链 "chain" (was "cable length"), 赞 "to praise", 麻 "numb", 烟 "cigarette";
  // 喂 keeps "hey", which the evidence rule would now give to 餵 "to feed". Each override names one meaning (its parts
  // are synonyms: the short gloss shows them together); the word's other senses follow it.
  '困 kun4': 'sleepy; tired',
  '面 mian4': 'noodles',
  '表 biao3': 'watch (timepiece)',
  '周 zhou1': 'week',
  '丑 chou3': 'ugly',
  '闲 xian2': 'idle; not busy; leisure',
  '台 tai2': 'platform; stage',
  '冲 chong1': 'to rinse',
  '布 bu4': 'cloth',
  '克 ke4': 'gram',
  '链 lian4': 'chain',
  '赞 zan4': 'to praise',
  '麻 ma2': 'numb; tingling; hemp',
  '烟 yan1': 'cigarette; smoke; tobacco',
  '喂 wei4': 'hey',
  // Round 5 (2026-12-08), a reviewer's household sentences with no translation: 装修 led with "to decorate" (房东要装修厨房
  // is renovating), 那 with "that; then (so)" as one sense (the short gloss showed both; "then" is a context rule in
  // sense.ts), 饭 with "cooked rice" (饭快好了 is the meal; "rice" is a context rule), 烫 with "to scald" (水太烫了, 小心烫
  // are "scalding hot"; ironing and perming are context rules).
  '装修 zhuang1 xiu1': 'to renovate; to fit out (a home)',
  '那 na4': 'that',
  '饭 fan4': 'meal; food',
  '烫 tang4': 'scalding hot; very hot',
  // The round-5 blind set, scored without a translation: 我们轮流洗碗 is taking turns; 这袋垃圾有点臭 is smelly.
  '轮流 lun2 liu2': 'to take turns; to alternate',
  '臭 chou4': 'smelly; stinky',
  // Seen while scoring it: 这袋垃圾 showed the measure 袋 as "pouch".
  '袋 dai4': 'bag; sack; pouch',
  // Round 6 (council round 6, A-1): 保安 at home is the person at the gate ("to ensure public security" led); 次 said on
  // its own is the count of times (这次, 下次, 三次), CC-CEDICT's "classifier for enumerated events: time" came last
  // and was cut; 属 before an animal is the year one was born in (我属狗); 早点 before a verb is "a bit earlier" (我妈让我
  // 早点回家; CC-CEDICT has that sense only under 早点儿), and "breakfast" stays as its second sense (sense.ts decides).
  '保安 bao3 an1': 'security guard',
  '次 ci4': 'time; occasion',
  '属 shu3': 'to be born in the year of (one of the 12 animals)',
  '早点 zao3 dian3': 'a bit earlier; early',
  // Seen with 这道题: 题 said on its own is a question to answer (CC-CEDICT leads with "topic").
  '题 ti2': 'question; problem (to solve)',
  // Seen with 同学们好: 同学 is the person (CC-CEDICT leads with "to study at the same school").
  '同学 tong2 xue2': 'classmate; fellow student',
  // The round-6 blind set, scored once, then fixed: 出差 was cut ("to go on an official or…"), 半天 is most often "a
  // long time" in speech (找了半天), 擦 at home is wiping (把桌子擦一下; CC-CEDICT leads with "to rub").
  '出差 chu1 chai1': 'to go on a business trip',
  '半天 ban4 tian1': 'a long time; half of the day',
  '擦 ca1': 'to wipe; to rub',
  // Seen while attacking it: 三号楼 is building number three (CC-CEDICT leads with "house with more than 1 story").
  '楼 lou2': 'building; floor (story)',
  // Round 6B, family words said alone or after 我/你/他 (我妈让我早点回家): CC-CEDICT leads 妈 with "ma", 奶 with
  // "breast" and 婆 with the slang "femme"; 婶's only sense did not fit the line.
  '妈 ma1': 'mom; mother',
  '奶 nai3': 'milk',
  '婆 po2': 'old woman; mother-in-law (husband\'s mother)',
  '婶 shen3': "aunt (father's younger brother's wife)",
  // The round-6B blind set, scored once, then fixed: 拧紧 is twisting tight (CC-CEDICT leads 拧 nǐng with "mistake"),
  // 吸尘器吸不动 sucks (it led with "to breathe"), 搬走 is moving out (its only sense was "to carry"), 定位 is the
  // location a phone sends (it led with "to orientate"), 包裹 a parcel (it led with "to wrap up"), 平摊 splitting costs
  // (it led with "to spread out").
  '拧 ning3': 'to twist; to screw',
  '吸 xi1': 'to suck in; to absorb; to inhale',
  '搬走 ban1 zou3': 'to move out; to move away; to carry away',
  '定位 ding4 wei4': 'location; to locate; to position',
  '包裹 bao1 guo3': 'parcel; package',
  '平摊 ping2 tan1': 'to split (costs) equally; to share equally',
  // Seen while fixing it (一度电, 两百度电): at home 电 is electricity (CC-CEDICT leads with "lightning").
  '电 dian4': 'electricity; electric',
  // Round 7 (council round 7, A-3, and the round-7 families): what these are said for at home. 划算 led with "to
  // calculate" (这个挺划算的 is "a good deal"), 实惠 with "tangible benefit", 值 with "value" (值吗？ "is it worth it?"),
  // 拿下 with "to arrest" (拿下耳机 "take your earphones off"); 电费 and 话费 are the bills.
  '划算 hua2 suan4': 'worth it; a good deal',
  '实惠 shi2 hui4': 'affordable; good value',
  '值 zhi2': '(to be) worth; value',
  '拿下 na2 xia4': 'to take down; to take off',
  '电费 dian4 fei4': 'electricity bill',
  '话费 hua4 fei4': 'phone bill; call charges',
  // 刷手机's first sense ("to scroll on one's smartphone") is one character over the line, which then showed its second.
  '刷手机 shua1 shou3 ji1': "to scroll on one's phone",
  // 学好中文 is learning it well (CC-CEDICT: "to follow good examples"); 一份饺子 is a serving (its only sense was the
  // measure for gifts and papers).
  '学好 xue2 hao3': 'to learn well; to master',
  '份 fen4': 'portion; serving; share',
  // The round-7 blind set, scored once, then fixed: what each is said for at home. 今天几号？ is the date (CC-CEDICT's only
  // sense of 几号 is slang for heroin); 把定位发给我 sends it (发给 led with "to issue"); 存钱 deposits (存 led with "to
  // exist"); 晒被子 dries it in the sun; 请客 treats someone; 涨价 goes up in price; 粘锅 sticks; 语音 is a voice message;
  // 咸 is salty (a translation with "salt" in it picked "salted").
  '几号 ji3 hao4': 'what date?; which number?',
  '发给 fa1 gei3': 'to send to; to give to',
  '存 cun2': 'to deposit; to save; to store',
  '晒 shai4': 'to dry in the sun; to bask in the sun',
  '请客 qing3 ke4': 'to treat (someone); to pay for a meal',
  '涨价 zhang3 jia4': 'to go up in price; to raise prices',
  '粘 zhan1': 'to stick (to); to adhere',
  '语音 yu3 yin1': 'voice message; voice',
  '咸 xian2': 'salty',
  '回老家 hui2 lao3 jia1': "to go back to one's hometown",
  // Round 8 (council round 8): 把盘子洗一下 washes the plates (盘子 led with "tray"); 转发给我 forwards a message (转发 led
  // with "to transmit").
  '盘子 pan2 zi5': 'plate; dish',
  '转发 zhuan3 fa1': 'to forward (a message)',
}

/** Spoken words CC-CEDICT lacks. 好的 is also one-clause-only (below). */
const EXTRA_ENTRIES: readonly { readonly word: string; readonly pinyin: string; readonly senses: readonly string[] }[] = [
  { word: '好的', pinyin: 'hao3 de5', senses: ['OK; sure; all right'] },
  // Round 5: 我等会儿再洗 split as 等 + 会儿 ("to wait" + "a short while"). CC-CEDICT has 待会儿 and 等一会儿 but not
  // these two everyday forms; before a verb they mean "in a moment" (sense.ts decides "wait a moment" at a clause end).
  { word: '等会儿', pinyin: 'deng3 hui4 r5', senses: ['in a moment; later', 'wait a moment'] },
  { word: '等会', pinyin: 'deng3 hui4', senses: ['in a moment; later', 'wait a moment'] },
  // The round-5 blind set: 这个周末我们大扫除吧 split as 大 扫除 ("big" + "to clean").
  { word: '大扫除', pinyin: 'da4 sao3 chu2', senses: ['a thorough cleaning (of the home); to clean the whole place'] },
  // Round 6B: written with a Latin letter and kept whole by the splitter (segment.ts, `mixedWordFrom`); CC-CEDICT lacks it.
  { word: 'A4纸', pinyin: 'A si4 zhi3', senses: ['A4 paper'] },
  // Round 7: a household bill is one word, thing + 费 (网费 split as 网 + 费 "to cost"). CC-CEDICT has 电费, 水费, 话费,
  // 物业费, 学费, 房费, 运费, 服务费 and 管理费, and lacks these.
  { word: '网费', pinyin: 'wang3 fei4', senses: ['internet bill; internet fee'] },
  { word: '水电费', pinyin: 'shui3 dian4 fei4', senses: ['water and electricity bills; utilities'] },
  { word: '煤气费', pinyin: 'mei2 qi4 fei4', senses: ['gas bill'] },
  { word: '燃气费', pinyin: 'ran2 qi4 fei4', senses: ['gas bill'] },
  { word: '暖气费', pinyin: 'nuan3 qi4 fei4', senses: ['heating bill'] },
  { word: '取暖费', pinyin: 'qu3 nuan3 fei4', senses: ['heating bill'] },
  { word: '宽带费', pinyin: 'kuan1 dai4 fei4', senses: ['broadband bill'] },
  { word: '电话费', pinyin: 'dian4 hua4 fei4', senses: ['phone bill'] },
  { word: '手机费', pinyin: 'shou3 ji1 fei4', senses: ['phone bill'] },
  { word: '停车费', pinyin: 'ting2 che1 fei4', senses: ['parking fee'] },
  { word: '快递费', pinyin: 'kuai4 di4 fei4', senses: ['delivery fee; shipping fee'] },
  { word: '配送费', pinyin: 'pei4 song4 fei4', senses: ['delivery fee'] },
  { word: '打包费', pinyin: 'da3 bao1 fei4', senses: ['packaging fee'] },
  { word: '中介费', pinyin: 'zhong1 jie4 fei4', senses: ["agency fee; broker's fee"] },
  { word: '维修费', pinyin: 'wei2 xiu1 fei4', senses: ['repair fee; repair costs'] },
  { word: '垃圾费', pinyin: 'la1 ji1 fei4', senses: ['garbage collection fee'] },
  { word: '卫生费', pinyin: 'wei4 sheng1 fei4', senses: ['sanitation fee'] },
  // Round 7: 他挺好说话的 "easy to talk to" (挺 + 好说话, not 挺好 "very good" + 说话); segment.ts joins 好 + a verb after a
  // degree word when the dictionary has the pair.
  { word: '好说话', pinyin: 'hao3 shuo1 hua4', senses: ['easygoing; easy to talk to'] },
  // Round 7: 你是第几个到的 split as 第 + 几个 "a few"; 第几 asks which in order (segment.ts, `mergeOrdinal`).
  { word: '第几', pinyin: 'di4 ji3', senses: ['which number?'] },
  // The round-7 blind set: 真的假的？ "really?" is one set reaction, not 真的 + 假 + 的.
  { word: '真的假的', pinyin: 'zhen1 de5 jia3 de5', senses: ['really?; are you serious?'] },
]

/**
 * Days of the week (星期一, 周一, 礼拜天): CC-CEDICT writes them as proper nouns (Xing1 qi1 yi1), which shows a capital in
 * the pinyin and marks the word a name (never spotlighted, never learnt). Pinyin writes weekdays in lower case.
 * 周日 also has a lower-case "(dialect) weekday" reading; the day's senses go first.
 */
const WEEKDAY = /^(星期|周|礼拜)[一二三四五六日天]$/
function lowerCaseWeekdays(): number {
  let changed = 0
  for (const [word, list] of cedict) {
    if (!WEEKDAY.test(word)) continue
    for (const proper of list.filter((reading) => /^[A-Z]/.test(reading.pinyin))) {
      const lower = proper.pinyin.toLowerCase()
      const same = list.find((reading) => reading.pinyin === lower)
      if (same === undefined) proper.pinyin = lower
      else {
        same.senses = [...proper.senses, ...same.senses]
        same.order = Math.min(same.order, proper.order)
        list.splice(list.indexOf(proper), 1)
      }
      changed++
    }
  }
  return changed
}

// Words that are a word only as a clause of their own (with particles at most): 好的 "OK" but 好的东西 "good
// things"; 知道了 "got it" but 我知道了 "I know (now)"; 对了 "by the way" but 你说对了 "you got it right";
// 那是 "of course" but 那是什么 "what is that"; a greeting is a clause of its own, so 你好厉害 is 你 好 厉害 "you're so
// good", not "hello" + 厉害. Inside a longer clause the splitter divides them.
const ALONE = new Set('好的 知道了 对了 有了 那是 是的 你好'.split(' '))

// Dictionary entries whose idiomatic sense is far rarer in speech than the
// two words they are made of (我去 "WTF" vs 我 去 "I go"; 坏了 "shoot!" vs 坏 了
// "broke"). Splitting them is the safer default.
// 不想 "unexpectedly" is 不 想 "don't want to" in speech; the others swallow an ordinary pair (你等一下 is not
// 你等 "you all", 我跟人说 not 跟人 "to marry", 把门关上 not 把门 "to keep goal"). Round 6: 你来得真早 is not 来得
// "to emerge", 急得直哭 not 得直 "to win an appeal", 我来过三次 not 三次 "third". Round 6B: 你妈在家吗 is "your mom", not
// the curse 你妈. Round 7: 汤里再加点盐 is 加 点 "add a little", not 加点 "to work extra hours"; 三点见 is 三 点 见 "see you
// at three", not 点见 "to check an amount".
const PREFER_SPLIT = new Set('我去 家的 坏了 完了 水下 到家 个人 好多 放进 没了 到了 想睡 得很 穿着 不想 你我 了了 很是 走你 你等 我等 把门 跟人 给事 在教 到得 对地 来得 得直 三次 四次 你妈 加点 点见'.split(' '))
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
  /** The first sense of every merged form that is not only a variant: kept through the sense limit (困 "sleepy"). */
  leads?: string[]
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
const weekdaysLowered = lowerCaseWeekdays()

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
 * with "salty", not "all; everyone". Forms that are only "variant of" go last. Measured 2026-12-07: at 4x the reorders
 * are 咸 云 松 丰 尸 筑 准 划 御 辟 (于 后 have overrides); below it they go wrong (游 "to walk" 3.4x, 奸 3.0x, 熏 1.8x).
 *
 * Round 4: a first form in no heard word at all is outweighed by another form heard in FORM_MIN_EVIDENCE or more
 * (葯 "leaf of the iris" 0 against 藥 "medicine" 16,148; 攷 "to beat" against 考; 証 "to admonish" against 證; 彔 "to
 * carve wood" against 錄). Before, such a form kept its place, which undid round 2's 药 "medicine". 喂 "hey" (0 against
 * 餵 "to feed" 563) is the one first form said on its own; it keeps "hey" through SENSE_OVERRIDES. Every form's first
 * sense is also kept through the sense limit (`leads`): 困 lost 睏 "sleepy" because 困's own five senses filled it.
 * Compound evidence says how a form is used inside words, not how the character is used on its own (困难 outweighs
 * 犯困, yet 困 said alone is "sleepy"), so the heard characters merged from several forms were reviewed by hand
 * (SENSE_OVERRIDES, "Merged written forms").
 */
const FORM_EVIDENCE_RATIO = 4
const FORM_MIN_EVIDENCE = 20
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
    const outweighs = (item: (typeof forms)[number]) =>
      lead !== undefined && item.heard >= (lead.heard > 0 ? FORM_EVIDENCE_RATIO * lead.heard : FORM_MIN_EVIDENCE)
    forms.sort((a, b) => Number(a.variant) - Number(b.variant) || Number(outweighs(b)) - Number(outweighs(a)) || (outweighs(a) ? b.heard - a.heard : 0) || a.index - b.index)
    reading.senses = forms.flatMap((item) => item.form.senses)
    reading.leads = forms.filter((item) => !item.variant && item.form.senses.length > 0).map((item) => item.form.senses.find((sense) => !/^CL:/.test(sense)) ?? item.form.senses[0]!)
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

// ---------------------------------------------------------------- one-line senses
/**
 * A sense is shown under a word on one line of MAX_MEANING_LENGTH characters (src/core/sense.ts). A longer one used to
 * be cut wherever the line ended: 外卖 "to provide a takeout or…", 层 "to pile on top of one…". The build gives such a
 * sense a short head and puts the rest in brackets, which the line leaves out and the word sheet keeps: "to pile on top
 * (of one another)". It cuts only where a phrase ends:
 *   - before ", " when what follows is not the rest of a list and the head does not end on a describing word
 *     ("Beijing municipality (capital of …)", but not "involved in sensitive, confidential work");
 *   - before "who", "which", "where", "whose" ("the head of an institution (whose name ends in 院)");
 *   - for an action, before a preposition other than "of" once the verb has its object ("to rent farmland (from a
 *     landlord)", "to have a smile (on one's face)"), never right after the verb ("to jump to a conclusion" stays);
 *   - for a thing, before "for" once two content words stand ("square bamboo container (for food or clothing)"), unless
 *     the last is a describing word ("a place famous for its scenery" stays).
 *   - a classifier sense, before its list of examples: "classifier for trees (cabbages, plants etc)".
 * A leading article goes first ("(the) traditional Chinese calendar"). The latest such place that fits wins. A sense with no such place is left as it is; `promoteShort` may still put a
 * shorter sense with the same meaning first (外卖 "takeout").
 */
const LINE = MAX_MEANING_LENGTH
const HEAD_FUNCTION = new Set("to a an the of sb sth someone something one oneself one's someone's sb's sth's his her their its your my our and or be is in on at for with by from up out as that this it into onto over about between around through under who which when where whose so not no very more most etc esp e.g i.e such if than".split(' '))
const PREPOSITION = /^(for|to|with|in|on|at|by|from|into|onto|over|about|between|around|through|under|without|after|before|during|against|towards|toward|as)$/
const RELATIVE = /^(who|which|where|whose)$/
/** Endings of describing words (famous, official, tired); not festival, student, restaurant. */
const DESCRIBING = /(ous|ful|ive|able|ible|less|ish|ical|ial|onal|ual|[a-z]{3}ed)$/
/** A head may end on the object placeholder: "to bring something (to someone)". */
const OBJECT = new Set(['sb', 'sth', 'someone', 'something', 'oneself'])
const endsBadly = (last: string) => HEAD_FUNCTION.has(last) && !OBJECT.has(last)
const headWords = (text: string) => plainMeaning(text).toLowerCase().split(/[^a-z'.-]+/).filter((word) => word.length > 0)

function shortPart(part: string): string {
  if (plainMeaning(part).length <= LINE) return part
  // A leading article is the cheapest cut: "(the) traditional Chinese calendar".
  const article = /^(the|a|an) (?=[a-z])/i.exec(part)
  if (article !== null && plainMeaning(part.slice(article[0].length)).length <= LINE) return `(${article[1]}) ${part.slice(article[0].length)}`
  let best: string | undefined
  for (const match of part.matchAll(/, | (?=[a-z]+ )/g)) {
    const at = match.index!
    const head = part.slice(0, at).trim()
    const tail = part.slice(at + match[0].length).trim()
    if (tail.length === 0 || /[()]/.test(tail) || head.split('(').length !== head.split(')').length) continue
    if (plainMeaning(head).length > LINE) break
    const words = headWords(head)
    const last = words[words.length - 1] ?? ''
    const content = words.filter((word) => !HEAD_FUNCTION.has(word))
    if (words.length < 2 || content.length === 0 || endsBadly(last)) continue
    const next = tail.split(' ')[0]!.toLowerCase()
    const action = words[0] === 'to'
    let ok = false
    if (/^classifier for /i.test(head)) ok = match[0] === ', ' || /^(e\.g\.|such|including|esp\.)/.test(next)
    else if (match[0] === ', ') ok = !/\b(and|or|etc)\b|,/.test(tail) && !/^(e\.g\.|i\.e\.|esp\.|usually|often)/.test(tail) && !DESCRIBING.test(last)
    else if (RELATIVE.test(next)) ok = true
    else if (PREPOSITION.test(next) && action) ok = words.length >= 3
    else if (next === 'for' && !action) ok = content.length >= 2 && !DESCRIBING.test(last)
    if (ok) best = `${head} (${tail})`
  }
  return best ?? part
}

/**
 * The last resort, after `promoteShort`: the latest place before "of" or a preposition, or at a comma, where the head ends on a
 * content word that is not a describing one, with at least two words (three for an action): "to pile on top (of one
 * another)", "to act on behalf of someone (in a responsible position)", "chairman of the board (of directors)". It
 * gives up on "wife of father's elder brother" (one word before "of") and "to go on an official or business trip".
 */
function phraseEnd(part: string): string {
  if (plainMeaning(part).length <= LINE) return part
  let best: string | undefined
  for (const match of part.matchAll(/,? (?=[a-z]+ )/g)) {
    const head = part.slice(0, match.index).trim()
    const tail = part.slice(match.index! + match[0].length).trim()
    if (tail.length === 0 || /[()]/.test(tail) || head.split('(').length !== head.split(')').length) continue
    if (plainMeaning(head).length > LINE) break
    const words = headWords(head)
    const last = words[words.length - 1] ?? ''
    const next = tail.split(' ')[0]!.toLowerCase()
    // "or" and "and" join inside a phrase ("a takeout or home delivery meal"), so they are never the place.
    if ((!HEAD_FUNCTION.has(next) || next === 'or' || next === 'and') && !match[0].startsWith(',')) continue
    if (endsBadly(last) || DESCRIBING.test(last) || words.length < (words[0] === 'to' ? 3 : 2)) continue
    best = `${head} (${tail})`
  }
  return best ?? part
}

/**
 * Every ";" part of a sense, each given a one-line head where it has a clean one (`shortPart`). When the first part
 * still does not fit, a part of the same sense that does goes first: CC-CEDICT's parts of one sense are synonyms
 * ("wife of father's elder brother; aunt" → "aunt; wife of father's elder brother").
 */
function shortHead(sense: string): string {
  const parts = sense.split('; ').map(shortPart)
  const fits = (part: string) => plainMeaning(part).length <= LINE
  const better = fits(parts[0]!) ? -1 : parts.findIndex(fits)
  return (better > 0 ? [parts[better]!, ...parts.filter((_, index) => index !== better)] : parts).join('; ')
}

/**
 * When a reading's first sense still does not fit one line, a later sense that fits and shares a content word with it
 * goes first: 外卖 "(of a restaurant) to provide a takeout or home delivery meal" → "takeout (business)" first. Never for a
 * name (开尔文 stays "Lord Kelvin…", not "Kelvin (temperature scale)").
 */
function promoteShort(senses: string[], proper: boolean): string[] {
  const first = senses[0]
  if (first === undefined || proper) return senses
  const lead = first.split('; ')[0]!
  if (plainMeaning(lead).length <= LINE) return senses
  const stems = new Set(contentStems(lead))
  const action = plainMeaning(lead).startsWith('to ')
  // Only a sense that says part of what the first says (every content word of it is in the first: 松山 never becomes
  // "Matsuyama, city in Japan"), never an action for a thing (丈 "measure of length" never becomes "to measure"; a thing
  // may stand for an action, 外卖 "takeout"), and the shortest: 酱 "thick paste of fermented soybean" → "paste".
  let better = -1
  for (const [index, sense] of senses.entries()) {
    // Not a sense that opens with a qualifier: "(fig.) to break off (a relationship)" is not what 掰 means first.
    if (index === 0 || sense.startsWith('(')) continue
    const head = plainMeaning(sense.split('; ')[0]!)
    const own = contentStems(head)
    if (head.length > LINE || (head.startsWith('to ') && !action) || own.length === 0 || !own.every((stem) => stems.has(stem))) continue
    if (better < 0 || head.length < plainMeaning(senses[better]!.split('; ')[0]!).length) better = index
  }
  return better < 0 ? senses : [senses[better]!, ...senses.filter((_, index) => index !== better)]
}

const lastResort = (senses: string[]) => senses.map((sense) => sense.split('; ').map(phraseEnd).join('; '))

const isMinorSense = (sense: string) => /^\((bound form|literary|archaic|old)\)/.test(sense)
const isVariantSense = (sense: string) => /variant of /.test(sense)

function cleanSenses(senses: readonly string[], maxSenses: number, maxChars: number, leads: readonly string[] = []): string[] {
  const cleaned = senses.filter((sense) => !/^CL:/.test(sense)).map(cleanSense).filter((sense) => sense.length > 0 && !isPronunciationNote(sense))
  const real = cleaned.filter((sense) => !isVariantSense(sense))
  const pool = real.length > 0 ? real : cleaned
  // A word heard on its own is never a bound form, so those senses go last; vulgar senses and parts of senses after them
  // (see `markVulgar`): 叫苦不迭 keeps "to complain without stopping" and loses only "to bitch endlessly".
  const split = pool.map(splitVulgar)
  const shown = split.flatMap((parts) => (parts.clean === undefined ? [] : [parts.clean]))
  const vulgar = pool.flatMap((sense, index) => (split[index]!.vulgar === undefined ? [] : [split[index]!.clean === undefined ? sense : split[index]!.vulgar!]))
  const ordered = [...shown.filter((sense) => !isMinorSense(sense)), ...shown.filter(isMinorSense), ...vulgar]
  const out: string[] = []
  let total = 0
  for (const sense of ordered) {
    if (out.includes(sense)) continue
    if (out.length > 0 && (total + sense.length > maxChars || out.length >= maxSenses)) break
    out.push(sense)
    total += sense.length
  }
  // Each merged written form keeps its first sense: it replaces the last sense that is not one.
  const kept = leads.map(cleanSense).filter((sense) => pool.includes(sense) && !isMinorSense(sense))
  for (const lead of kept) {
    if (out.includes(lead)) continue
    let at = out.length - 1
    while (at > 0 && kept.includes(out[at]!)) at--
    if (out.length >= maxSenses && at > 0) out.splice(at, 1)
    out.push(lead)
  }
  return out.map(shortHead)
}

// ---------------------------------------------------------------- reading order
/**
 * A proper noun's pinyin starts with a capital (Xing1 qi1 yi1, Zhang1 San1). A Latin letter in the word is written as
 * it is (T恤 [T xu4], K歌 [K ge1], 卡拉OK [ka3 la1 O K]), so the first syllable of a character decides: one with a tone
 * number (a word of Latin letters only, PK [P K], is judged by its first letter, as before). Round 6B: K歌 and other
 * unheard words with a leading Latin letter were dropped as names nobody says, and T恤 was marked a name (never learnt).
 */
const isProper = (pinyin: string) => /^[A-Z]/.test(pinyin.split(' ').find((syllable) => /[1-5]$/.test(syllable)) ?? pinyin)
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

// ---------------------------------------------------------------- pointer senses
/**
 * A sense that only points at another entry: "erhua variant of 等一會|等一会[deng3 yi1 hui4]", "see 他媽的|他妈的[ta1 ma1
 * de5]", "old variant of 出[chu1]", "abbr. for 體格檢查|体格检查[ti3 ge2 jian3 cha2]", "same as 媽的|妈的[ma1 de5]",
 * optionally followed by the target's gloss ("see 琵琶[pi2 pa5], pipa lute", "abbr. for 立體交叉|立体交叉 overpass"), but not
 * by where it is used ("variant of 扒[pa2] in 扒手", which is no meaning of 扒 on its own). It is not a meaning: 等一会儿 showed
 * "erhua variant of 等一会". When a reading's first shown sense is one, the build replaces it with the target entry's
 * shown senses (`resolvedSenses`).
 */
const POINTER = new RegExp(
  String.raw`^(?:(?:(?:old|archaic|ancient|erhua|Japanese|unofficial|erroneous|Taiwan|non-standard|dialectal|obsolete) )*variant of|see(?: also)?|abbr\. (?:for|of|to)|same as) ` +
    String.raw`(?:[^\s|\[,;]+\|)?(\p{Script=Han}[\p{Script=Han}，·]*)(?:\[([^\]]+)\])?($|[,;]? (?!in |used ).*$)`,
  'u',
)
interface Pointer {
  readonly word: string
  readonly pinyin?: string
  /** What follows the target after a comma, cleaned: "illegal construction". */
  readonly gloss?: string
  /** The raw text after the target. */
  readonly rest?: string
}
function pointerOf(raw: string): Pointer | undefined {
  const match = POINTER.exec(raw)
  if (match === null) return undefined
  const gloss = /^, (.+)$/.exec(match[3] ?? '')?.[1]
  return { word: match[1]!, pinyin: match[2], gloss: gloss === undefined ? undefined : cleanSense(gloss) || undefined, rest: match[3] }
}

/**
 * A heard character's measure-word sense, kept through the sense limit like a merged form's first sense (round 6): it
 * is what the character means after a number or 这/那, and CC-CEDICT lists it last, so the limit dropped it (道 kept
 * "road; path" … and lost "classifier for … questions …, courses in a meal"; 毛 lost "classifier for Chinese fractional
 * monetary unit"). The first classifier sense only.
 */
function measureSense(word: string, senses: readonly string[]): string[] {
  if (word.length !== 1) return []
  const sense = senses.find((item) => /^(\(coll\.\) )?classifier for /.test(item))
  return sense === undefined ? [] : [sense]
}

// ---------------------------------------------------------------- pack
interface BuiltReading extends SourceReading {
  readonly raw: RawReading
  /** How many senses, and characters of them, the reading may keep (fewer for a word nobody says). */
  readonly limit: number
  readonly maxChars: number
}
const built = new Map<string, BuiltReading[]>()
for (const word of words) {
  const rare = (subtitleCounts.get(word) ?? 0) < RARE_COUNT
  built.set(
    word,
    orderReadings(word, cedict.get(word)!).map((reading) => {
      const override = SENSE_OVERRIDES[word + ' ' + reading.pinyin]
      const keep = rare ? reading.leads : [...(reading.leads ?? []), ...measureSense(word, reading.senses)]
      const senses = lastResort(promoteShort(cleanSenses(reading.senses, rare ? RARE_MAX_SENSES : MAX_SENSES, rare ? RARE_MAX_READING_CHARS : MAX_READING_CHARS, keep), isProper(reading.pinyin)))
      // An override's parts are not listed again after it (台 "platform; stage; desk", not "… / desk; table / platform").
      const parts = override?.split('; ') ?? []
      return { pinyin: reading.pinyin, raw: reading, limit: rare ? RARE_MAX_SENSES : MAX_SENSES, maxChars: rare ? RARE_MAX_READING_CHARS : MAX_READING_CHARS, senses: override === undefined ? senses : [override, ...senses.filter((sense) => sense !== override && !parts.includes(sense))] }
    }),
  )
}

/** The raw sense a shown sense came from, when it is a pointer. */
function shownPointer(reading: BuiltReading, shown: string): Pointer | undefined {
  for (const raw of reading.raw.senses) {
    const target = pointerOf(raw)
    // The shown sense may have been shortened, so match on the pointer itself ("abbr. for 众议院").
    if (target === undefined) continue
    const head = cleanSense(raw.slice(0, raw.length - (target.rest?.length ?? 0)))
    if (shown === head || /^[ ,;]/.test(shown.slice(head.length)) && shown.startsWith(head)) return target
  }
  return undefined
}

/**
 * The senses a reading shows once a leading pointer is followed to its target: the target reading's own shown senses
 * (the one with the pointer's pinyin, else its first), then the reading's own senses that are not pointers. A chain is
 * followed (a variant of a variant); a loop, or a target CC-CEDICT does not have, leaves the reading as it is.
 */
const pointerCounts = { resolved: 0, chains: 0, loops: 0, missing: 0 }
function resolvedSenses(reading: BuiltReading, seen: Set<string>): readonly string[] {
  const first = reading.senses[0]
  const target = first === undefined ? undefined : shownPointer(reading, first)
  if (target === undefined) return reading.senses
  const candidates = built.get(target.word)
  if (candidates === undefined) {
    // No such entry: the pointer's own gloss, when it has one ("abbr. for 违章建筑, illegal construction").
    pointerCounts.missing++
    return target.gloss === undefined ? reading.senses : [shortHead(target.gloss), ...reading.senses.slice(1)]
  }
  const pinyin = target.pinyin?.replace(/\s+/g, ' ').trim().toLowerCase()
  const next = candidates.find((candidate) => candidate.pinyin.toLowerCase() === pinyin) ?? candidates[0]!
  const key = `${target.word} ${next.pinyin}`
  if (seen.has(key)) {
    pointerCounts.loops++
    return reading.senses
  }
  seen.add(key)
  if (seen.size > 2) pointerCounts.chains++
  const targetSenses = resolvedSenses(next, seen)
  if (targetSenses[0] !== undefined && shownPointer(next, targetSenses[0]) !== undefined) return reading.senses
  const own = reading.senses.slice(1).filter((sense) => shownPointer(reading, sense) === undefined)
  // Within the reading's own limits, as `cleanSenses` keeps them: the first sense always, then while they fit.
  const out: string[] = []
  let total = 0
  for (const sense of [...targetSenses, ...own.filter((sense) => !targetSenses.includes(sense))]) {
    if (out.length > 0 && (out.length >= reading.limit || total + sense.length > reading.maxChars)) break
    out.push(sense)
    total += sense.length
  }
  return out
}
/**
 * Vulgar senses (CC-CEDICT's "(vulgar)" or "(taboo …)" mark, or an English obscenity: 草 cào "to fuck", 鸡巴 "dick") are
 * never a reading's first sense, so never a short gloss: they go last, each marked "(vulgar)" for the word sheet, and a
 * reading with nothing else leads with "(vulgar word)". The app is for all audiences (round 5).
 */
const vulgarCounts = { entries: 0, readings: 0, firstSenseBefore: 0, onlyVulgar: 0, heardEntries: 0, heardFirstSenseBefore: 0 }
function markVulgar(senses: readonly string[]): readonly string[] {
  if (!senses.some(isVulgar)) return senses
  vulgarCounts.readings++
  if (isVulgar(senses[0]!)) vulgarCounts.firstSenseBefore++
  const clean: string[] = []
  const marked: string[] = []
  for (const sense of senses) {
    const parts = splitVulgar(sense)
    if (parts.clean !== undefined && !clean.includes(parts.clean)) clean.push(parts.clean)
    if (parts.vulgar !== undefined) marked.push(`(vulgar) ${parts.vulgar}`)
  }
  if (clean.length === 0) vulgarCounts.onlyVulgar++
  return clean.length === 0 ? [VULGAR_WORD, ...marked] : [...clean, ...marked]
}
const resolved = new Map<string, SourceReading[]>()
for (const [word, readings] of built) {
  let vulgar = false
  let vulgarFirst = false
  resolved.set(
    word,
    readings.map((reading, index) => {
      const followed = resolvedSenses(reading, new Set([`${word} ${reading.pinyin}`]))
      if (followed !== reading.senses) pointerCounts.resolved++
      const senses = markVulgar(followed)
      if (senses !== followed) {
        vulgar = true
        if (index === 0 && isVulgar(followed[0]!)) vulgarFirst = true
      }
      return { pinyin: reading.pinyin, senses }
    }),
  )
  if (vulgar) {
    vulgarCounts.entries++
    const heard = (subtitleCounts.get(word) ?? 0) >= RARE_COUNT
    if (heard) vulgarCounts.heardEntries++
    if (heard && vulgarFirst) vulgarCounts.heardFirstSenseBefore++
  }
}

const entries: SourceEntry[] = []
let droppedProper = 0
for (const word of words) {
  const raw = cedict.get(word)!
  const heard = subtitleCounts.get(word) ?? 0
  const properOnly = raw.every((reading) => isProper(reading.pinyin))
  // Names and places nobody says in the subtitle corpus are dropped to keep the asset small.
  if (properOnly && heard === 0 && !jiebaCounts.has(word) && word.length > 1) {
    droppedProper++
    continue
  }
  const readings = resolved.get(word)!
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
      pointers: pointerCounts,
      vulgar: vulgarCounts,
      weekdaysLowered,
    },
    null,
    2,
  ),
)
