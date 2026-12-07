// English words as the transcript reveals them (docs/MOTION.md, "How text arrives"): a word with its punctuation and
// the space after it. The native line (MotionText) splits the same way, so word i means the same word on both sides.

/** Splits into words that keep their trailing space (`/\S+\s*` runs). */
export function splitWords(text: string): string[] {
  const out: string[] = []
  const re = /\S+\s*/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.push(m[0])
  return out
}

/**
 * A line's English and its still-arriving tail as one string, with one space between them, and without the space a
 * tail can start with (drawn, it would indent the line until the text is placed, and every word would then move).
 */
export function joinEnglish(text: string, partial: string | undefined): string {
  if (partial === undefined || partial.length === 0) return text.trimStart()
  if (text.length > 0 && !/\s$/.test(text)) return `${text} ${partial}`.trimStart()
  return `${text}${partial}`.trimStart()
}

/** A word that ends a clause or a sentence (where a translation can be split between chunks). */
export function endsClause(word: string): boolean {
  return /[,.;:!?…，。；：！？、]["'”’)]*\s*$/.test(word)
}
