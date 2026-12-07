// When each word of the live transcript first becomes visible, given what the stager hands the screen over time
// (src/app/stage.ts; docs/MOTION.md, "How text arrives"). It follows the native lines' rules (MotionKit
// `FlowTextView` / `MotionReveal`): a staged word shows at its time (at once if that time has passed when the screen
// gets it), the first time a word is given wins, a word past the lead's released count stays hidden, and a chunk or
// turn handed over without a stage shows everything it has at that moment. The stager's tests and the simulator use
// it to count words that start together ("never a burst": owner, "just the words fade/blur in one by one").
import type { TranscriptLineData } from '../ui/transcript/types'
import { joinEnglish, splitWords } from '../ui/transcript/words'

export interface WordStart {
  /** `turn|chunk|lead|i` or `turn|chunk|said|i`. */
  readonly key: string
  readonly text: string
  readonly at: number
}

export class RevealTrace {
  private readonly starts = new Map<string, WordStart>()

  /** Records what the screen was handed at `now`. */
  observe(lines: readonly TranscriptLineData[], now: number): void {
    for (const line of lines) {
      const chunks = line.chunks ?? []
      for (const chunk of chunks) {
        const spoken = chunk.spoken ?? (line.source === 'owner' ? 'en' : 'zh')
        const english = splitWords(joinEnglish(chunk.english, chunk.englishPartial))
        const chinese = chunk.words.map((w) => w.text + (w.trailing ?? ''))
        const lead = spoken === 'zh' ? english : chinese
        const said = spoken === 'zh' ? chinese : english
        const base = `${line.id}|${chunk.id}`
        const stage = chunk.stage
        if (stage === undefined) {
          lead.forEach((w, i) => this.see(`${base}|lead|${i}`, w, now))
          said.forEach((w, i) => this.see(`${base}|said|${i}`, w, now))
          continue
        }
        for (let i = 0; i < stage.lead.length && i < lead.length; i++) this.see(`${base}|lead|${i}`, lead[i]!, Math.max(now, stage.lead[i]!))
        if (stage.said !== undefined) {
          for (let i = 0; i < said.length; i++) this.see(`${base}|said|${i}`, said[i]!, Math.max(now, stage.said.at + i * stage.said.step))
        }
      }
    }
  }

  private see(key: string, text: string, at: number): void {
    const before = this.starts.get(key)
    if (before === undefined || at < before.at) this.starts.set(key, { key, text: text.trim(), at })
  }

  /** Every word's first visible time, in order. */
  get words(): readonly WordStart[] {
    return [...this.starts.values()].sort((a, b) => a.at - b.at)
  }

  /**
   * The most words that start within any window of `ms` (a said line drawn as one piece counts as one piece: its words
   * share one time by design, so pass `pieces` to count it once).
   */
  most(ms: number, options: { readonly pieces?: boolean } = {}): { readonly count: number; readonly at: number; readonly words: readonly string[] } {
    const list = this.units(options.pieces ?? true)
    let best = { count: 0, at: 0, words: [] as string[] }
    let j = 0
    for (let i = 0; i < list.length; i++) {
      while (list[i]!.at - list[j]!.at >= ms) j++
      if (i - j + 1 > best.count) best = { count: i - j + 1, at: list[j]!.at, words: list.slice(j, i + 1).map((w) => w.text) }
    }
    return best
  }

  /** Starts, with a said line given as one piece merged into one unit. */
  private units(pieces: boolean): WordStart[] {
    const out: WordStart[] = []
    const seen = new Set<string>()
    for (const w of this.words) {
      const parts = w.key.split('|')
      if (pieces && parts[2] === 'said') {
        const piece = `${parts[0]}|${parts[1]}|said@${w.at}`
        if (seen.has(piece)) continue
        seen.add(piece)
        out.push({ ...w, key: piece })
        continue
      }
      out.push(w)
    }
    return out
  }
}
