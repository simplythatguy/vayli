// Where the newest chunk rests while Live follows the conversation (calm transcript 12.4). Pure, so it is tested
// without the native List: the room under the newest row, predicted from the newest chunk's own text.

import { chunkLine, gloss, size, soundLine, space, transcript } from '../../theme/tokens'
import { charCells, glyphWidth, scaledType } from '../../ui/transcript/layout'
import type { LineWord, TranscriptLineData, TranscriptView } from '../../ui/transcript/types'

/**
 * How many rows a Chinese line takes: the same greedy wrap the line's flex row does, over the same boxes (one per
 * character; trailing punctuation rides in its character's box; the chunk's closing punctuation hangs, taking no width).
 */
export function chineseRows(words: readonly LineWord[], size: number, width: number): number {
  let rows = 1
  let x = 0
  words.forEach((word, w) => {
    const cells = charCells(word)
    cells.forEach((cell, c) => {
      const hang = w === words.length - 1 && c === cells.length - 1
      const box = glyphWidth(cell.glyph, size) + (hang ? 0 : glyphWidth(cell.text.slice(cell.glyph.length), size))
      if (x > 0 && x + box > width + 0.5) {
        rows += 1
        x = 0
      }
      x += box
    })
  })
  return rows
}

/** Width in ems of a run of text: a Han character or full-width mark is 1, anything else about half. */
function ems(text: string): number {
  let n = 0
  for (const ch of text) n += /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/.test(ch) ? 1 : 0.5
  return n
}

/**
 * The room under the newest row while following (12.4): the newest chunk's top on the rest line, so its said line
 * sits one lead line (and 4) under it. The room is what is left under the said line's top once the said lines, the
 * sound line and the gloss below it are counted. Pure: the layout's own numbers, predicted from the text.
 */
export function restRoomFor(line: TranscriptLineData | undefined, view: TranscriptView, width: number): number {
  const base = space.s16
  if (line === undefined) return base
  const chunk = line.chunks?.[line.chunks.length - 1]
  const owner = line.source === 'owner'
  const spoken = chunk?.spoken ?? (owner ? 'en' : 'zh')
  const lead = spoken === 'zh' ? 'en' : 'zh'
  const leadType = scaledType(chunkLine.lead[lead])
  const saidType = scaledType(chunkLine.secondary[spoken])
  const words = chunk?.words ?? line.words
  const chinese = words.map((w) => w.text + (w.trailing ?? '')).join('')
  const english = chunk !== undefined ? chunk.english + (chunk.englishPartial ?? '') : line.english
  if (!view.said) {
    // Only the lead line: its top on the rest line, its lines grow down into the room.
    return Math.max(base, Math.round(transcript.rest.fromBottom - leadType.lineHeight))
  }
  const saidLines =
    spoken === 'zh'
      ? chineseRows(words, saidType.size, width)
      : Math.max(1, Math.ceil(english.length / Math.max(1, Math.floor(width / (saidType.size * 0.48)))))
  let below = saidLines * saidType.lineHeight
  if (view.sound && spoken === 'zh') below += saidLines * (soundLine.gap + scaledType(soundLine.type).lineHeight)
  const glossShown = !owner && view.marks && line.glossVisible === true && line.gloss !== undefined && words.some((w) => w.id === line.gloss!.wordId)
  // The gloss's pitch lines sit above its letters (7 pt).
  if (glossShown) below += size.chunk.gloss + 7 + scaledType(gloss.meaning).lineHeight
  const saidTop = transcript.rest.fromBottom - leadType.lineHeight - size.chunk.inner
  return Math.max(base, Math.round(saidTop - below))
}

