import { describe, expect, test } from 'bun:test'
import { colors, peek, readingAid, wordMark, zh } from '../../theme/tokens'
import {
  aidContent,
  charCells,
  dotOffsets,
  glyphWidth,
  lineMetrics,
  pitchLine,
  pitchSegments,
  stepInk,
  wordAppearance,
  PITCH_ROOM,
} from '../transcript/layout'

const HONGSHAOROU = [
  { respelling: 'hoong', pinyin: 'hóng', tone: 2 },
  { respelling: 'shaow', pinyin: 'shāo', tone: 1 },
  { respelling: 'roh', pinyin: 'ròu', tone: 4 },
]

describe('line metrics (calm transcript: no band, one box per character)', () => {
  test('one transcript size (owner, 2026-12-07): Chinese 34/46 semibold; no band is reserved', () => {
    expect(lineMetrics('live').glyph).toBe(zh.transcript)
    expect([zh.transcript.size, zh.transcript.lineHeight, zh.transcript.weight]).toEqual([34, 46, 'semibold'])
    expect(Object.keys(lineMetrics('live'))).toEqual(['glyph'])
  })
  test('the said ladder is roles, and each step is a distinct, quieter tone in both appearances', () => {
    for (const c of [colors.dark, colors.light]) {
      const tones = ['ink', 'inkSecondary', 'inkTranslation', 'inkTertiary', 'inkQuiet'].map((r) => c[r as keyof typeof c])
      expect(new Set(tones).size).toBe(tones.length)
    }
  })
  test('said text is one step down the ink ladder; the end of the ladder holds', () => {
    expect(stepInk('ink', 1)).toBe('inkSecondary')
    expect(stepInk('inkSecondary', 1)).toBe('inkTranslation')
    expect(stepInk('inkTertiary', 1)).toBe('inkQuiet')
    expect(stepInk('inkQuiet', 1)).toBe('inkQuiet')
    expect(stepInk('accent', 1)).toBe('accent')
    expect(stepInk('ink', 0)).toBe('ink')
  })
  test('suggestion and sentence variants use their own glyph sizes', () => {
    expect(lineMetrics('suggestion').glyph).toBe(zh.suggestion)
    expect(zh.suggestion.size).toBe(20)
    expect(lineMetrics('sentence').glyph).toBe(zh.row)
  })
  test('the hold band (13.1): 8 clear of the line above, the peek row (pitch line, 2, text), 24 clear of the held line', () => {
    expect(peek.row).toBe(PITCH_ROOM + peek.text.lineHeight)
    expect(readingAid.peekBand).toBe(peek.above + peek.row + peek.below)
    expect(readingAid.peekBand).toBe(64)
  })
})

describe('characters: one box each, punctuation in the last', () => {
  test('a word is split into its characters; the last carries the punctuation', () => {
    expect(charCells({ text: '红烧肉', trailing: '，' })).toEqual([
      { text: '红', glyph: '红', first: true, last: false },
      { text: '烧', glyph: '烧', first: false, last: false },
      { text: '肉，', glyph: '肉', first: false, last: true },
    ])
  })
  test('a one-character word is first and last', () => {
    expect(charCells({ text: '吃' })).toEqual([{ text: '吃', glyph: '吃', first: true, last: true }])
    // A Latin run inside Chinese is one box (it never breaks inside itself); each Han character is its own.
    expect(charCells({ text: '去Costco' }).map((c) => c.glyph)).toEqual(['去', 'Costco'])
    expect(charCells({ text: 'iPhone 16', trailing: '。' }).map((c) => c.text)).toEqual(['iPhone 16。'])
    expect(charCells({ text: '𠀀a' }).map((c) => c.glyph)).toEqual(['𠀀', 'a'])
  })
})

describe('aid content by mode (peek, gloss, suggestion line)', () => {
  test('sound it out shows the respelling as given, with tones, and no pinyin', () => {
    const c = aidContent(HONGSHAOROU, 'soundItOut')
    expect(c.syllables?.map((x) => x.text)).toEqual(['hoong', 'shaow', 'roh'])
    expect(c.syllables?.map((x) => x.tone)).toEqual([2, 1, 4])
    expect(c.pinyin).toBeNull()
  })
  test('pinyin mode shows joined pinyin and no syllables (so no pitch lines)', () => {
    const c = aidContent(HONGSHAOROU, 'pinyin')
    expect(c.syllables).toBeNull()
    expect(c.pinyin).toBe('hóngshāoròu')
  })
  test('both shows respelling and pinyin; the retired "none" reads as sound it out', () => {
    const both = aidContent(HONGSHAOROU, 'both')
    expect(both.syllables).not.toBeNull()
    expect(both.pinyin).toBe('hóngshāoròu')
    expect(aidContent(HONGSHAOROU, 'none')).toEqual(aidContent(HONGSHAOROU, 'soundItOut'))
  })
})

describe('word appearance (section 5): spotlight, dots, plain, partial', () => {
  const final = { isPartial: false }
  test('every word is plain ink whatever its state, unless it is the spotlight or dotted', () => {
    expect(wordAppearance({ word: final, variant: 'live' })).toEqual({ ink: 'ink', underline: 'none' })
    expect(wordMark.new.ink).toBe('ink')
    expect(wordMark.heard.ink).toBe('ink')
  })
  test('the spotlight is the only accent', () => {
    expect(wordAppearance({ word: { ...final, spotlight: true }, variant: 'live' }).ink).toBe('accent')
    expect(wordMark.spotlight.ink).toBe('accent')
  })
  test('a practising word on first appearance is ink with dots', () => {
    expect(wordAppearance({ word: { ...final, dots: true }, variant: 'live' })).toEqual({ ink: 'ink', underline: 'dotted' })
  })
  test('partial text is tertiary with no marks, even a spotlight or dotted word', () => {
    expect(wordAppearance({ word: { isPartial: true, spotlight: true, dots: true }, variant: 'live' })).toEqual({ ink: 'inkTertiary', underline: 'none' })
  })
  test('a held word takes a solid underline; the spotlight keeps its colour', () => {
    expect(wordAppearance({ word: final, variant: 'live', highlighted: true }).underline).toBe('solid')
    expect(wordAppearance({ word: { ...final, spotlight: true }, variant: 'live', highlighted: true })).toEqual({ ink: 'accent', underline: 'solid' })
  })
  test('suggestion is secondary; the sentence highlights its target', () => {
    expect(wordAppearance({ word: { ...final, spotlight: true }, variant: 'suggestion' }).ink).toBe('inkSecondary')
    expect(wordAppearance({ word: final, variant: 'sentence', highlighted: true })).toEqual({ ink: 'ink', underline: 'solid' })
    expect(wordAppearance({ word: final, variant: 'sentence' }).ink).toBe('inkSecondary')
  })
  test('appearances are shared objects, so a word compares by identity', () => {
    expect(wordAppearance({ word: final, variant: 'live' })).toBe(wordAppearance({ word: { isPartial: false }, variant: 'live' }))
  })
})

describe('dotted underline', () => {
  test('Han glyphs are one em each', () => {
    expect(glyphWidth('一点', zh.transcript.size)).toBe(68)
    expect(glyphWidth('红烧肉', zh.transcript.size)).toBe(102)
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
