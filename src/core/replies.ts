import type { Analyzer } from './analyzer'
import { requestJson, type GeminiOptions } from './gemini'
import type { Language } from './log'
import type { PhraseBank, Reply } from './phrases'

export interface ConversationLine {
  readonly text: string
  readonly language: Language
  /** Speaker id; "owner" marks the owner's own lines. */
  readonly speaker?: string
}

export const OWNER_SPEAKER = 'owner'

interface BuiltinRule {
  readonly match: RegExp
  readonly replies: readonly (readonly [zh: string, en: string])[]
}

/** Common household exchanges, used when the phrase bank has nothing for the line. */
const BUILTIN: readonly BuiltinRule[] = [
  { match: /谢谢|多谢|辛苦了/, replies: [['不客气', "You're welcome"], ['没事', 'No problem']] },
  { match: /对不起|不好意思|抱歉/, replies: [['没关系', "It doesn't matter"], ['没事', "It's nothing"]] },
  { match: /吃了吗|吃饭了吗|吃了没/, replies: [['吃了', "I've eaten"], ['还没', 'Not yet'], ['还没，一起吃吧', "Not yet, let's eat together"]] },
  { match: /早上好|早安|^早/, replies: [['早上好', 'Good morning'], ['早', 'Morning']] },
  { match: /晚安/, replies: [['晚安', 'Good night'], ['明天见', 'See you tomorrow']] },
  { match: /再见|拜拜|明天见/, replies: [['再见', 'Bye'], ['明天见', 'See you tomorrow']] },
  { match: /你好|您好|嗨/, replies: [['你好', 'Hello']] },
  { match: /生日快乐/, replies: [['谢谢！', 'Thank you!']] },
  { match: /怎么样|好不好吃|好吃吗/, replies: [['很好', 'Very good'], ['还行', "It's OK"], ['很好吃', 'Delicious']] },
  { match: /要不要|想不想/, replies: [['要，谢谢', 'Yes, thanks'], ['不用了，谢谢', 'No need, thanks']] },
  { match: /好不好|行不行|可以吗|好吗|行吗|可不可以/, replies: [['好的', 'OK'], ['可以', 'Sure'], ['不行', "That won't work"]] },
  { match: /是不是|对不对|对吗|是吗/, replies: [['对', "That's right"], ['不是', 'No']] },
  { match: /干什么|干嘛|做什么/, replies: [['没干什么', 'Nothing much'], ['我在做饭', "I'm cooking"]] },
  { match: /几点/, replies: [['我不知道', "I don't know"]] },
  { match: /[吗么][？?]?$/, replies: [['好的', 'OK'], ['我不知道', "I don't know"]] },
]

/** Always useful while learning. */
const FALLBACK: readonly (readonly [string, string])[] = [
  ['好的', 'OK'],
  ['我听不懂', "I don't understand"],
  ['请再说一遍', 'Please say that again'],
]

function lastHeardChinese(lines: readonly ConversationLine[]): ConversationLine | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!
    if (line.language === 'zh' && line.speaker !== OWNER_SPEAKER) return line
  }
  return undefined
}

function pushUnique(out: Reply[], reply: Reply, max: number): void {
  if (out.length >= max) return
  if (out.some((existing) => existing.zh === reply.zh)) return
  out.push(reply)
}

/**
 * Offline replies: typical replies stored for phrases in the last Chinese
 * line (longest phrase first), then built-in household exchanges, then
 * general learner replies. Always returns 1 to `max` replies.
 */
export function suggestRepliesOffline(lines: readonly ConversationLine[], bank: PhraseBank, analyzer: Analyzer, max = 3): Reply[] {
  const out: Reply[] = []
  const line = lastHeardChinese(lines)
  if (line !== undefined) {
    const text = line.text
    for (const { meaning } of bank.enrichedPhrasesIn(text)) for (const reply of meaning.replies) pushUnique(out, { ...reply, source: 'bank' }, max)
    for (const rule of BUILTIN) {
      if (!rule.match.test(text.trim())) continue
      for (const [zh, en] of rule.replies) pushUnique(out, { zh, en, pinyin: analyzer.pinyin(zh), respelling: analyzer.respelling(zh), source: 'builtin' }, max)
    }
  }
  for (const [zh, en] of FALLBACK) {
    if (out.length > 0 && line !== undefined) break
    pushUnique(out, { zh, en, pinyin: analyzer.pinyin(zh), respelling: analyzer.respelling(zh), source: 'builtin' }, max)
  }
  return out
}

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    replies: {
      type: 'array',
      items: { type: 'object', properties: { zh: { type: 'string' }, en: { type: 'string' } }, required: ['zh', 'en'] },
    },
  },
  required: ['replies'],
}

const HAN = /\p{Script=Han}/u

/** Replies with Chinese in `zh` and English in `en`; undefined when there is none (the call is then retried once). */
function parseReplies(value: unknown): { zh: string; en: string }[] | undefined {
  const replies = (value as { replies?: unknown } | undefined)?.replies
  if (!Array.isArray(replies)) return undefined
  const out: { zh: string; en: string }[] = []
  for (const raw of replies as unknown[]) {
    if (typeof raw !== 'object' || raw === null) continue
    const reply = raw as { zh?: unknown; en?: unknown }
    if (typeof reply.zh !== 'string' || typeof reply.en !== 'string') continue
    const zh = reply.zh.trim()
    const en = reply.en.trim()
    if (!HAN.test(zh) || en.length === 0 || HAN.test(en)) continue
    out.push({ zh, en })
  }
  return out.length > 0 ? out : undefined
}

/**
 * Replies from the phrase bank first; when a Gemini key is present, Gemini
 * suggestions fill the remaining slots and come first if the bank had only
 * generic fallbacks. Never rejects: with no key or no network it returns the
 * offline replies.
 */
export async function suggestReplies(
  lines: readonly ConversationLine[],
  bank: PhraseBank,
  analyzer: Analyzer,
  gemini: GeminiOptions,
  max = 3,
): Promise<Reply[]> {
  const offline = suggestRepliesOffline(lines, bank, analyzer, max)
  const specific = offline.filter((reply) => reply.source === 'bank')
  if (specific.length >= max || gemini.apiKey === undefined || gemini.apiKey.length === 0) return offline
  const recent = lines.slice(-6)
  if (recent.length === 0) return offline
  const prompt = [
    'An English speaker learning Mandarin lives with Chinese roommates. Here is the latest conversation at home.',
    'Lines marked OWNER are the learner; others are roommates.',
    ...recent.map((line) => `${line.speaker === OWNER_SPEAKER ? 'OWNER' : 'ROOMMATE'}: ${line.text}`),
    `Suggest ${max} short, natural replies in simplified Chinese the learner could say next, each with an English translation.`,
    'Keep them simple enough for a beginner.',
  ].join('\n')
  const result = await requestJson({ task: 'replies', prompt, schema: REPLY_SCHEMA, parse: parseReplies }, gemini)
  if (!result.ok) return offline
  const out: Reply[] = [...specific]
  for (const { zh, en } of result.value) pushUnique(out, { zh, en, pinyin: analyzer.pinyin(zh), respelling: analyzer.respelling(zh), source: 'gemini' }, max)
  for (const reply of offline) pushUnique(out, reply, max)
  return out
}
