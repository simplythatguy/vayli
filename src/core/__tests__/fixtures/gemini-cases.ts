/**
 * Hand-checked cases for the Gemini text calls (real-key tests in
 * `gemini-live.test.ts`). Each pattern accepts every right answer a careful
 * human checker would accept and nothing else that is likely.
 */

/** Search, English → Chinese: the Mandarin must contain these characters. */
export const TRANSLATE_EN: readonly { readonly en: string; readonly zh: RegExp }[] = [
  { en: 'can you pass the salt', zh: /盐/ },
  { en: 'are you hungry', zh: /饿/ },
  { en: 'the fridge is broken', zh: /冰箱.*坏|坏.*冰箱/ },
  { en: "I'll be home late tonight", zh: /晚/ },
  { en: 'thank you', zh: /谢/ },
  { en: 'good night', zh: /晚安/ },
  { en: 'have you eaten yet', zh: /吃/ },
  { en: 'who took out the trash', zh: /垃圾/ },
  { en: "I'm going to the supermarket", zh: /超市/ },
  { en: 'hello', zh: /你好|您好|嗨|哈喽/ },
  { en: 'the washing machine is done', zh: /洗衣机|洗好|洗完/ },
  { en: 'can you turn the music down', zh: /音乐|声音|小声|小点/ },
]

/** Search, Chinese → English: the literal and the real meaning. */
export const TRANSLATE_ZH: readonly { readonly zh: string; readonly literal: RegExp; readonly meaning: RegExp }[] = [
  { zh: '你好', literal: /^you good$/i, meaning: /^(hello|hi)\b/i },
  { zh: '谢谢', literal: /thank/i, meaning: /thank/i },
  { zh: '你吃了吗', literal: /you eat/i, meaning: /eat|eaten/i },
  { zh: '没关系', literal: /no(t have)? relation|without relation|not have connection|no connection/i, meaning: /(doesn't|does not) matter|no problem|it'?s (ok|okay|fine|alright)|it is (ok|okay|fine|alright)|that'?s (ok|okay|fine)|never mind|no worries/i },
  { zh: '不好意思', literal: /not good (meaning|intention|idea)|not good mean/i, meaning: /sorry|excuse/i },
  { zh: '加油', literal: /add (oil|fuel|gas)/i, meaning: /come on|go\b|you can do it|keep (it up|going)|good luck|cheer|push/i },
  { zh: '小心', literal: /small heart|little heart/i, meaning: /careful|watch out|look out/i },
  { zh: '马马虎虎', literal: /horse.*tiger/i, meaning: /so-so|okay|ok|not bad|careless|sloppy|mediocre/i },
  { zh: '慢走', literal: /slow(ly)? walk|walk slow/i, meaning: /take care|bye|goodbye|safe/i },
  { zh: '随便', literal: /follow|casual|conven/i, meaning: /whatever|anything|up to you|as you (like|wish|please)|casual/i },
  { zh: '辛苦了', literal: /hard|bitter|toil|laborious/i, meaning: /hard work|thank|tired|effort/i },
  { zh: '好久不见', literal: /long.*not see|long time no see/i, meaning: /long time/i },
]

/** Phrase-bank enrichment: literal, real meaning. The owner's own example comes first. */
export const ENRICH: readonly { readonly zh: string; readonly literal: RegExp; readonly meaning: RegExp }[] = [
  { zh: '你好', literal: /^you good$/i, meaning: /^(hello|hi)\b/i },
  { zh: '加油', literal: /add (oil|fuel|gas)/i, meaning: /come on|go\b|you can do it|keep (it up|going)|good luck|cheer|push/i },
  { zh: '马马虎虎', literal: /horse.*tiger/i, meaning: /so-so|okay|ok|not bad|careless|sloppy|mediocre/i },
  { zh: '没关系', literal: /no(t have)? relation|without relation|not have connection|no connection/i, meaning: /(doesn't|does not) matter|no problem|it'?s (ok|okay|fine|alright)|it is (ok|okay|fine|alright)|that'?s (ok|okay|fine)|never mind|no worries/i },
  { zh: '慢走', literal: /slow(ly)? walk|walk slow/i, meaning: /take care|bye|goodbye|safe/i },
  { zh: '不客气', literal: /not (be )?(polite|guest|courteous|stand on ceremony)|no polite|not guest/i, meaning: /welcome|no problem|don'?t mention/i },
  { zh: '辛苦了', literal: /hard|bitter|toil|laborious/i, meaning: /hard work|thank|tired|effort/i },
  { zh: '小心', literal: /small heart|little heart/i, meaning: /careful|watch out|look out/i },
  { zh: '好久不见', literal: /long.*not see|long time no see/i, meaning: /long time/i },
  { zh: '吃饭了吗', literal: /eat.*(meal|rice|food)/i, meaning: /eat|eaten/i },
]

/** Reply suggestions: the last roommate line, and what at least one suggested reply's English must say. */
export const REPLY_LINES: readonly { readonly zh: string; readonly fits: RegExp }[] = [
  { zh: '你吃了吗？', fits: /\beat|\bate\b|not yet|yet|food|hungry|already/i },
  { zh: '你周末有空吗？', fits: /free|busy|weekend|yes|\bno\b|sure|what/i },
  { zh: '晚上一起吃火锅吧！', fits: /hot ?pot|sure|\bok|great|sounds|yes|let'?s|good/i },
  { zh: '谁把垃圾倒了？', fits: /\bme\b|\bI\b|trash|garbage|rubbish|did|know|not/i },
  { zh: '冰箱里的牛奶过期了。', fits: /milk|throw|buy|\boh\b|\bok|really|expired/i },
  { zh: '你能帮我拿个快递吗？', fits: /sure|\bok|yes|no problem|package|parcel|of course|delivery/i },
  { zh: '明天几点出门？', fits: /\d|o'clock|morning|time|not sure|know|\bam\b|\bpm\b|noon|eight|nine|ten|seven/i },
  { zh: '今天好冷啊。', fits: /cold|yes|yeah|really|freezing|chilly/i },
  { zh: '空调太吵了。', fits: /noise|noisy|loud|\boff\b|sorry|turn|yes|really/i },
  { zh: '谢谢你帮我。', fits: /welcome|problem|nothing|worries|pleasure/i },
]
