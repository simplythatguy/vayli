/**
 * Traditional → Simplified, for the occasional `zh-Hant` piece the live
 * transcription returns (live-engine §1). Character for character, so offsets
 * are unchanged. Table: `dict/hant-data.ts`, generated from CC-CEDICT by
 * `dict/hant-build.ts`.
 */
import { HANT_AMBIGUOUS_FROM, HANT_AMBIGUOUS_TO, HANT_FROM, HANT_TO, HANT_WORDS } from './dict/hant-data'

/** An ambiguous character (著, 乾, 於…) changes only within this many characters of a certainly Traditional one. */
const AMBIGUOUS_REACH = 8

let table: Uint16Array | undefined
let ambiguous: Map<number, number> | undefined
let words: Map<string, string> | undefined

function load(): Uint16Array {
  if (table !== undefined) return table
  const out = new Uint16Array(0x10000)
  for (let i = 0; i < HANT_FROM.length; i++) out[HANT_FROM.charCodeAt(i)] = HANT_TO.charCodeAt(i)
  ambiguous = new Map()
  for (let i = 0; i < HANT_AMBIGUOUS_FROM.length; i++) ambiguous.set(HANT_AMBIGUOUS_FROM.charCodeAt(i), HANT_AMBIGUOUS_TO.charCodeAt(i))
  words = new Map()
  for (const pair of HANT_WORDS.split('|')) {
    const eq = pair.indexOf('=')
    if (eq > 0) words.set(pair.slice(0, eq), pair.slice(eq + 1))
  }
  table = out
  return out
}

/**
 * `text` with its Traditional characters in their Simplified form. Returns
 * the same string when it has none (the common case: one pass over the
 * characters, nothing allocated).
 */
export function toSimplified(text: string): string {
  const map = load()
  let first = -1
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0x3400 && map[code] !== 0) {
      first = i
      break
    }
  }
  if (first < 0) return text
  const chars: string[] = []
  const certain: number[] = []
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const to = code >= 0x3400 ? map[code]! : 0
    if (to !== 0) {
      chars.push(String.fromCharCode(to))
      certain.push(i)
    } else chars.push(text.charAt(i))
  }
  // Ambiguous characters near a Traditional one: a deciding word first (看著 → 看着, 著名 stays), else the usual form.
  for (let i = 0; i < chars.length; i++) {
    const code = text.charCodeAt(i)
    if (!ambiguous!.has(code)) continue
    if (!certain.some((at) => Math.abs(at - i) <= AMBIGUOUS_REACH)) continue
    let decided = false
    for (let length = 4; length >= 2 && !decided; length--) {
      for (let from = Math.max(0, i - length + 1); from <= i && from + length <= chars.length; from++) {
        const replacement = words!.get(chars.slice(from, from + length).join(''))
        if (replacement === undefined) continue
        for (let k = 0; k < length; k++) chars[from + k] = replacement.charAt(k)
        decided = true
        break
      }
    }
    if (!decided) chars[i] = String.fromCharCode(ambiguous!.get(code)!)
  }
  return chars.join('')
}
