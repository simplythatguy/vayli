/**
 * Lin's paragraph from calm-transcript section 12 (`PARA_WORDS`, `PARA_EN`
 * and the timing model `PT` in docs/design/mockups/build.mjs): 11 sentences,
 * 175 characters, 16 chunks with the English of each.
 */
export const PARA_WORDS =
  '跟 你 说， 今天 下午 洗衣机 又 坏了。 我 洗到 一半 它 就 停了， 衣服 和 水 全 在 里面。 我 给 房东 打了 三次 电话， 他 一直 没接。 后来 王先生 发 微信 说 明天 上午 十点 找 人 来 修。 可是 我 明天 上午 要 去 公司 开会， 没办法 在家 等。 你 明天 在家 吗？ 如果 你 在 的话， 能不能 帮 我 开 一下 门， 让 他 进去 看看？ 修好了 你 给 我 发 个 消息 就行， 我 中午 回来 再 洗。 对了， 上次 修 的时候 他 收了 我们 两百 块， 这次 应该 不用 钱， 因为 才 过了 一个 月。 要是 他 还要 收钱， 你 就 说 等 我 回来 跟 他 说。'.split(' ')

export const PARA_EN = [
  'Listen, the washing machine broke again this afternoon.',
  'It stopped halfway through my wash,',
  'with the clothes and water still inside.',
  'I called the landlord three times,',
  'and he never picked up.',
  'Then Mr. Wang texted that someone will come at ten tomorrow morning to fix it.',
  'But I have a meeting at the office tomorrow morning,',
  'so I can’t wait at home.',
  'Will you be home tomorrow?',
  'If you are, could you open the door for me',
  'and let him in to take a look?',
  'Once it’s fixed, just send me a message,',
  'and I’ll come back at noon and wash again.',
  'Oh, last time he fixed it he charged us two hundred,',
  'but this time it should be free, it’s only been a month.',
  'If he still wants money, tell him to wait and I’ll talk to him.',
]

/** The design's timing model (seconds): speech pace, pauses, text lag, reading. */
export const PT = { cps: 4.8, clause: 0.15, sentence: 0.35, zhLag: 0.9, enLag: 2.0, readCps: 15, readMin: 1.5, takeIn: 1.0 }

/** The 16 chunks of section 12.3, as the design's rule gives them. */
export const PARA_CHUNKS = [
  '跟你说，今天下午洗衣机又坏了。',
  '我洗到一半它就停了，',
  '衣服和水全在里面。',
  '我给房东打了三次电话，',
  '他一直没接。',
  '后来王先生发微信说明天上午十点找人来修。',
  '可是我明天上午要去公司开会，',
  '没办法在家等。',
  '你明天在家吗？',
  '如果你在的话，能不能帮我开一下门，',
  '让他进去看看？',
  '修好了你给我发个消息就行，',
  '我中午回来再洗。',
  '对了，上次修的时候他收了我们两百块，',
  '这次应该不用钱，因为才过了一个月。',
  '要是他还要收钱，你就说等我回来跟他说。',
]
