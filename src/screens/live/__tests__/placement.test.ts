import { describe, expect, test } from 'bun:test'
import { chunkLine, size, space, transcript } from '../../../theme/tokens'
import { DEFAULT_VIEW, transcriptView, type LineWord, type TranscriptLineData } from '../../../ui/transcript/types'
import { restRoomFor } from '../placement'

const word = (id: string, text: string, trailing?: string): LineWord => ({ id, text, state: null, isPartial: false, ...(trailing === undefined ? {} : { trailing }) })
const roommate = (zh: string, english: string): TranscriptLineData => {
  const words = [...zh].map((ch, i) => word(`w${i}`, ch))
  return { id: 't', source: 'roommate', words, english, startedAt: 0, chunks: [{ id: 'c', words, english, closed: false, spoken: 'zh' }] }
}
const WIDTH = 350
const saidTop = transcript.rest.fromBottom - chunkLine.lead.en.lineHeight - size.chunk.inner

describe('placement (calm transcript 12.4)', () => {
  test("the newest chunk's top rests on the rest line: its said line one lead line and 4 under it", () => {
    const room = restRoomFor(roommate('他一直没接。', ''), DEFAULT_VIEW, WIDTH)
    expect(room + chunkLine.secondary.zh.lineHeight).toBe(saidTop)
  })

  test('the English filling in does not change the room: the said line stays, what is above moves up', () => {
    const before = restRoomFor(roommate('他一直没接。', ''), DEFAULT_VIEW, WIDTH)
    const after = restRoomFor(roommate('他一直没接。', 'and he never picked up, not once, not even when I tried again'), DEFAULT_VIEW, WIDTH)
    expect(after).toBe(before)
  })

  test('the said line wrapping to a second line takes one line of room: its first line stays where it was', () => {
    const one = restRoomFor(roommate('他一直没接。', ''), DEFAULT_VIEW, WIDTH)
    const two = restRoomFor(roommate('后来王先生发微信说明天上午十点找人来修。', ''), DEFAULT_VIEW, WIDTH)
    expect(one - two).toBe(chunkLine.secondary.zh.lineHeight)
  })

  test('How it sounds adds its line under the Chinese; nothing above moves', () => {
    const plain = restRoomFor(roommate('他一直没接。', ''), DEFAULT_VIEW, WIDTH)
    const sound = restRoomFor(roommate('他一直没接。', ''), transcriptView({ sound: true, marks: true, said: true }), WIDTH)
    expect(plain - sound).toBe(24)
  })

  test('never less than the bottom padding', () => {
    const long = '我'.repeat(200)
    expect(restRoomFor(roommate(long, ''), DEFAULT_VIEW, WIDTH)).toBe(space.s16)
  })
})

describe('the said line is counted exactly as it wraps', () => {
  test('15 characters wrap to two rows on a 350 pt column at 24 pt (no hanging-punctuation guess)', async () => {
    const { chineseRows } = await import('../placement')
    const words = [...'这次应该不用钱因为才过了一个月吗'].map((ch, i) => word(`w${i}`, ch))
    expect(chineseRows(words.slice(0, 14), 24, WIDTH)).toBe(1)
    expect(chineseRows(words.slice(0, 15), 24, WIDTH)).toBe(2)
    // A comma rides in its character's box; the closing stop hangs and takes no width.
    const withStop = [...words.slice(0, 13), word('x', '吗', '。')]
    expect(chineseRows(withStop, 24, WIDTH)).toBe(1)
    const withComma = [word('a', '这', '，'), ...words.slice(1, 14)]
    expect(chineseRows(withComma, 24, WIDTH)).toBe(2)
  })
})
