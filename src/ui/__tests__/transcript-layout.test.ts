import { describe, expect, test } from 'bun:test'
import { color, readingAid, size, zh } from '../../theme/tokens'
import {
  aidContent,
  bandHeight,
  dotOffsets,
  glyphWidth,
  lineMetrics,
  lockedMinWidth,
  lockKey,
  nextLock,
  pitchLine,
  pitchSegments,
  planWordBox,
  wordAppearance,
  type AppearanceInput,
} from '../transcript/layout'

const HONGSHAOROU = [
  { respelling: 'hoong', pinyin: 'hóng', tone: 2 },
  { respelling: 'shaow', pinyin: 'shāo', tone: 1 },
  { respelling: 'roh', pinyin: 'ròu', tone: 4 },
]

describe('line metrics and touch area', () => {
  test('bands follow section 6: respelling modes add 7 for the pitch line', () => {
    expect(bandHeight('soundItOut')).toBe(25)
    expect(bandHeight('both')).toBe(41)
    expect(bandHeight('pinyin')).toBe(18)
    expect(bandHeight('none')).toBe(8)
  })

  test('every live word box is at least the 48 pt minimum target, in every mode', () => {
    for (const mode of ['soundItOut', 'pinyin', 'both', 'none'] as const) {
      const m = lineMetrics(mode)
      expect(m.box).toBe(bandHeight(mode) + zh.live.lineHeight)
      expect(m.box).toBeGreaterThanOrEqual(size.minTarget)
    }
    expect(lineMetrics('none').box).toBe(48)
    expect(lineMetrics('soundItOut').box).toBe(65)
    expect(lineMetrics('both').box).toBe(81)
  })

  test('hit padding on both sides adds up to the word gap, so neighbouring boxes touch', () => {
    const m = lineMetrics('soundItOut')
    expect(m.hitPad * 2).toBe(size.wordGap)
  })

  test('the band holds the stacked aid exactly: pitch + gap + ruby (+ pinyin line in Both)', () => {
    const pitch = pitchLine.ruby.height + pitchLine.ruby.gap
    expect(bandHeight('soundItOut')).toBe(pitch + readingAid.ruby.lineHeight)
    expect(bandHeight('both')).toBe(pitch + readingAid.ruby.lineHeight + readingAid.rubySecond.lineHeight)
    expect(bandHeight('pinyin')).toBe(readingAid.ruby.lineHeight)
  })

  test('suggestion and sentence variants use their own glyph sizes', () => {
    expect(lineMetrics('soundItOut', 'suggestion').glyph).toBe(zh.suggestion)
    const sentence = lineMetrics('soundItOut', 'sentence')
    expect(sentence.glyph).toBe(zh.row)
    expect(sentence.band).toBe(0)
  })
})

describe('aid content by mode', () => {
  test('sound it out shows the respelling as given, with tones, and no pinyin', () => {
    const c = aidContent(HONGSHAOROU, 'soundItOut')
    expect(c.syllables).toEqual([
      { text: 'hoong', tone: 2 },
      { text: 'shaow', tone: 1 },
      { text: 'roh', tone: 4 },
    ])
    expect(c.pinyin).toBeNull()
  })

  test('the kit never adds an accent to a respelling', () => {
    const c = aidContent([{ respelling: 'shyeh', pinyin: 'xiè', tone: 4 }], 'soundItOut')
    expect(c.syllables?.[0]?.text).toBe('shyeh')
  })

  test('pinyin mode shows joined pinyin with its own marks and no syllables (so no pitch lines)', () => {
    const c = aidContent(HONGSHAOROU, 'pinyin')
    expect(c.syllables).toBeNull()
    expect(c.pinyin).toBe('hóngshāoròu')
  })

  test('both shows respelling and pinyin; none shows nothing', () => {
    const both = aidContent(HONGSHAOROU, 'both')
    expect(both.syllables).toHaveLength(3)
    expect(both.pinyin).toBe('hóngshāoròu')
    expect(aidContent(HONGSHAOROU, 'none')).toEqual({ syllables: null, pinyin: null })
    expect(aidContent(undefined, 'both')).toEqual({ syllables: null, pinyin: null })
  })
})

describe('word state → appearance (section 5)', () => {
  const base: AppearanceInput = { state: 'new', isPartial: false, hasAid: true, mode: 'soundItOut', variant: 'live' }

  test('new: accent glyphs, accent aid shown, no underline', () => {
    const a = wordAppearance(base)
    expect(a.ink).toBe(color.accent)
    expect(a.reservesAid && a.aidVisible).toBe(true)
    expect(a.aidInk).toBe(color.accent)
    expect(a.underline).toBe('none')
  })

  test('heard: accent glyphs, no aid', () => {
    const a = wordAppearance({ ...base, state: 'heard' })
    expect(a.ink).toBe(color.accent)
    expect(a.reservesAid).toBe(false)
  })

  test('practising: white with dotted underline; known: plain white', () => {
    const p = wordAppearance({ ...base, state: 'practising' })
    expect(p.ink).toBe(color.ink)
    expect(p.underline).toBe('dotted')
    const k = wordAppearance({ ...base, state: 'known' })
    expect(k.ink).toBe(color.ink)
    expect(k.underline).toBe('none')
    expect(k.reservesAid).toBe(false)
    expect(k.longPressable).toBe(false)
  })

  test('partial: tertiary, aid space reserved but invisible, no marks, not tappable', () => {
    const a = wordAppearance({ ...base, isPartial: true })
    expect(a.ink).toBe(color.inkTertiary)
    expect(a.reservesAid).toBe(true)
    expect(a.aidVisible).toBe(false)
    expect(a.underline).toBe('none')
    expect(a.tappable).toBe(false)
  })

  test('a partial practising word gets its dots only when final', () => {
    expect(wordAppearance({ ...base, state: 'practising', isPartial: true }).underline).toBe('none')
  })

  test('the four final states stay apart on two cues (colour group and aid/underline)', () => {
    const cues = (['new', 'heard', 'practising', 'known'] as const).map((state) => {
      const a = wordAppearance({ ...base, state })
      return `${a.ink === color.accent ? 'accent' : 'white'}|${a.aidVisible}|${a.underline}`
    })
    expect(new Set(cues).size).toBe(4)
  })

  test('mode none: no aid even for a new word', () => {
    expect(wordAppearance({ ...base, mode: 'none' }).reservesAid).toBe(false)
  })

  test('particles (state null) are white, tappable, never long-pressable', () => {
    const a = wordAppearance({ ...base, state: null, hasAid: false })
    expect(a.ink).toBe(color.ink)
    expect(a.tappable).toBe(true)
    expect(a.longPressable).toBe(false)
  })

  test('suggestion: secondary glyphs with a quiet aid over every word', () => {
    const a = wordAppearance({ ...base, state: null, variant: 'suggestion' })
    expect(a.ink).toBe(color.inkSecondary)
    expect(a.aidVisible).toBe(true)
    expect(a.aidInk).toBe(color.inkTertiary)
  })

  test('sentence: target word in ink with a solid underline, others secondary', () => {
    const target = wordAppearance({ ...base, variant: 'sentence', highlighted: true })
    expect([target.ink, target.underline]).toEqual([color.ink, 'solid'])
    const other = wordAppearance({ ...base, variant: 'sentence' })
    expect([other.ink, other.underline]).toEqual([color.inkSecondary, 'none'])
  })
})

describe('word box: aid wider than word', () => {
  test('a narrower aid is centred over the glyphs; the box is the glyph width', () => {
    expect(planWordBox(64, 40)).toEqual({ width: 64, aidX: 12, glyphX: 0 })
  })

  test('a wider aid starts at the glyph edge and the box takes its width (extra falls after the word)', () => {
    expect(planWordBox(64, 90)).toEqual({ width: 90, aidX: 0, glyphX: 0 })
  })

  test('a locked width keeps the box from shrinking after the aid hides', () => {
    expect(planWordBox(64, 0, 90).width).toBe(90)
  })
})

describe('width lock', () => {
  const word = { text: '冰箱', trailing: undefined }
  const key = lockKey(word, 'soundItOut', 'live')

  test('first measure sets the lock; later measures only grow it', () => {
    const a = nextLock(undefined, key, 90)
    expect(a.width).toBe(90)
    expect(nextLock(a, key, 64)).toBe(a)
    expect(nextLock(a, key, 100).width).toBe(100)
  })

  test('the lock applies only to the same text in the same mode', () => {
    const lock = nextLock(undefined, key, 90)
    expect(lockedMinWidth(lock, key)).toBe(90)
    expect(lockedMinWidth(lock, lockKey(word, 'both', 'live'))).toBeUndefined()
    expect(lockedMinWidth(lock, lockKey({ text: '冰', trailing: undefined }, 'soundItOut', 'live'))).toBeUndefined()
    // A revised partial word starts over, so it may shrink while it is still the line's tail.
    expect(nextLock(lock, lockKey({ text: '冰', trailing: undefined }, 'soundItOut', 'live'), 32).width).toBe(32)
  })
})

describe('dotted underline', () => {
  test('Han glyphs are one em each', () => {
    expect(glyphWidth('一点', zh.live.size)).toBe(64)
    expect(glyphWidth('红烧肉', zh.live.size)).toBe(96)
    expect(glyphWidth('谁？', 32)).toBe(64)
  })

  test('2 pt dots at a 5 pt pitch, centred, inside the width', () => {
    const dots = dotOffsets(64)
    expect(dots).toHaveLength(13)
    for (let i = 1; i < dots.length; i++) expect(dots[i]! - dots[i - 1]!).toBeCloseTo(5)
    expect(dots[0]!).toBeGreaterThanOrEqual(0)
    expect(dots[dots.length - 1]! + 2).toBeLessThanOrEqual(64)
    expect(dots[0]!).toBeCloseTo(64 - (dots[dots.length - 1]! + 2))
    expect(dotOffsets(1)).toEqual([])
  })
})

describe('pitch lines', () => {
  const { width, height, stroke } = pitchLine.ruby
  const ends = (tone: number) =>
    pitchSegments(tone, width, height, stroke).map((s) => {
      const r = (s.rotate * Math.PI) / 180
      const cx = s.left + s.width / 2
      const cy = s.top + s.height / 2
      const half = (s.width - stroke) / 2
      return { x0: cx - Math.cos(r) * half, y0: cy - Math.sin(r) * half, x1: cx + Math.cos(r) * half, y1: cy + Math.sin(r) * half }
    })

  test('tone 1 is flat at the top', () => {
    const [s] = pitchSegments(1, width, height, stroke)
    expect(s!.rotate).toBeCloseTo(0)
    expect(s!.top + s!.height / 2).toBeCloseTo(stroke / 2)
  })

  test('tone 2 rises left to right, tone 4 falls', () => {
    const [rise] = ends(2)
    expect(rise!.y1).toBeLessThan(rise!.y0)
    const [fall] = ends(4)
    expect(fall!.y1).toBeGreaterThan(fall!.y0)
  })

  test('tone 3 dips: down, then up past its start', () => {
    const [down, up] = ends(3)
    expect(down!.y1).toBeGreaterThan(down!.y0)
    expect(up!.y1).toBeLessThan(up!.y0)
    expect(up!.y1).toBeLessThan(down!.y0)
    expect(down!.x1).toBeCloseTo(up!.x0)
    expect(down!.y1).toBeCloseTo(up!.y0)
  })

  test('neutral and unknown tones draw nothing', () => {
    expect(pitchSegments(5, width, height, stroke)).toEqual([])
    expect(pitchSegments(0, width, height, stroke)).toEqual([])
  })

  test('every stroke centreline stays inside the box, at both sizes', () => {
    for (const sz of [pitchLine.ruby, pitchLine.large]) {
      for (const tone of [1, 2, 3, 4]) {
        for (const seg of pitchSegments(tone, sz.width, sz.height, sz.stroke)) {
          const r = (seg.rotate * Math.PI) / 180
          const half = (seg.width - sz.stroke) / 2
          const cx = seg.left + seg.width / 2
          const cy = seg.top + seg.height / 2
          for (const sign of [-1, 1]) {
            const x = cx + sign * Math.cos(r) * half
            const y = cy + sign * Math.sin(r) * half
            expect(x).toBeGreaterThanOrEqual(sz.stroke / 2 - 1e-9)
            expect(x).toBeLessThanOrEqual(sz.width - sz.stroke / 2 + 1e-9)
            expect(y).toBeGreaterThanOrEqual(sz.stroke / 2 - 1e-9)
            expect(y).toBeLessThanOrEqual(sz.height - sz.stroke / 2 + 1e-9)
          }
        }
      }
    }
  })
})
