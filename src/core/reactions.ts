/**
 * Reactions said inside someone's turn (calm-transcript 11.11, live-engine 4d). The phone has one microphone, so a
 * "yeah" said in a pause of the roommate's Chinese arrives inside her own utterance text ("…了。Oh no, 可是我…"). The
 * engine splits that text by spoken language (`segments`) and decides, per run of the other language, what it is
 * (`ReactionEvent.decision`). This takes both and returns what the holder said with each reaction taken out, the
 * reactions with where they fell, and where to stop while a run is still undecided. An embedded word (Costco, 酱油) and
 * a real turn stay where they are, as part of what was said. See docs/learning-core.md, "Reactions inside a turn".
 */
import { ACK_RULES } from './ack'
import { toSimplified } from './hant'
import type { Language } from './log'

/** One run of a source transcript in the language actually spoken (the engine's `TranscriptSegment`). */
export interface SaidSegment {
  readonly text: string
  /** `zh` or `en`. */
  readonly language: string
  /** Han characters (`zh`) or words (`en`). */
  readonly units: number
  /** When its first and last words arrived (engine clock). */
  readonly startMs: number
  readonly endMs: number
}

/** What the engine decided about a run (`ReactionDecision`). */
export type RunDecision = 'pending' | 'reaction' | 'turn' | 'embedded'

/** The fields of the engine's `ReactionEvent` the core reads (the event itself can be passed). */
export interface ReactionRun {
  readonly reactionId: string
  readonly utteranceId?: string
  /** The run's language (`en` or `zh`). */
  readonly language: string
  readonly text: string
  /** The turn-holder's language. */
  readonly holderLanguage?: string
  readonly startMs: number
  readonly endMs: number
  readonly decision: RunDecision
}

/** A reaction taken out of what was said. */
export interface PlacedReaction {
  readonly id: string
  readonly text: string
  readonly language: Language
  /** Offset into the returned `said` text where it was: it falls after the chunk that holds the text before it. */
  readonly offset: number
  /** When it arrived (engine clock). */
  readonly atMs: number
}

export interface SplitReactions {
  /** What the turn-holder said: the text with every reaction run taken out, and cut where an undecided run begins. */
  readonly said: string
  readonly reactions: readonly PlacedReaction[]
  /** True when the text was cut at an undecided run (more of it shows once the engine decides). */
  readonly held: boolean
}

/** How long a short run of the other language with no decision yet is held back: the engine decides within `resumeMs` (1.5 s) of it. */
export const REACTION_HOLD_MS = 2000

const normal = (text: string) => toSimplified(text).toLowerCase().replace(/[\s\p{P}]+/gu, '')

const asLanguage = (language: string): Language => (language.toLowerCase().startsWith('zh') ? 'zh' : 'en')

/** The run the engine described for a segment: the same language, the same words, at about the same time. */
function runFor(segment: SaidSegment, runs: readonly ReactionRun[]): ReactionRun | undefined {
  const words = normal(segment.text)
  if (words.length === 0) return undefined
  let best: ReactionRun | undefined
  let bestGap = Number.POSITIVE_INFINITY
  for (const run of runs) {
    if (asLanguage(run.language) !== asLanguage(segment.language)) continue
    const said = normal(run.text)
    if (said.length === 0 || !(words.includes(said) || said.includes(words))) continue
    const gap = Math.abs(run.startMs - segment.startMs)
    if (gap > 1500 + (segment.endMs - segment.startMs) || gap >= bestGap) continue
    best = run
    bestGap = gap
  }
  return best
}

/**
 * Splits a source text into what the turn-holder said and the reactions inside it. `segments` must join to `text`
 * (otherwise the text is returned as it is). `holder`: the turn-holder's language (the run's `holderLanguage`, else the
 * line's). `expectRuns`: the engine sends reaction events, so a short run of the other language with no decision yet
 * is held back (from its start, the text is not shown) until decided or `REACTION_HOLD_MS` after it ended (`nowMs`).
 * At `final` nothing is held: a run still undecided stays where it was said.
 */
export function splitReactions(text: string, segments: readonly SaidSegment[] | undefined, runs: readonly ReactionRun[], holder: Language, expectRuns: boolean, nowMs: number, final = false): SplitReactions {
  if (segments === undefined || segments.length < 2 || segments.map((segment) => segment.text).join('') !== text) return { said: text, reactions: [], held: false }
  let said = ''
  const reactions: PlacedReaction[] = []
  for (let k = 0; k < segments.length; k++) {
    const segment = segments[k]!
    const language = asLanguage(segment.language)
    const run = language === holder ? undefined : runFor(segment, runs)
    const runHolder = run?.holderLanguage === undefined ? holder : asLanguage(run.holderLanguage)
    if (language === runHolder) {
      said += segment.text
      continue
    }
    const decision: RunDecision | undefined = run?.decision
    if (decision === 'reaction') {
      // Its words as an acknowledgement line: without the comma that tied it to the speaker's next words.
      reactions.push({ id: run!.reactionId, text: run!.text.trim().replace(/[,，、;；:：]+$/u, ''), language, offset: said.length, atMs: run!.startMs })
      continue
    }
    // Undecided: held back while the text is still arriving (at the end of the utterance it stays as said).
    if (decision === 'pending' && !final) return { said, reactions, held: true }
    if (decision === undefined && expectRuns && !final && segment.units <= (language === 'zh' ? ACK_RULES.maxZh : ACK_RULES.maxEn) * ACK_RULES.habitStretch && nowMs - segment.endMs < REACTION_HOLD_MS) return { said, reactions, held: true }
    // A turn, an embedded word, or a run never decided: part of what was said, where it was said.
    said += segment.text
  }
  return { said, reactions, held: false }
}
