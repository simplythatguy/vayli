// How long a line's text waits off the feed before it is placed, and how many are placed wrongly (calm-transcript.md
// 11.11, "Measured"), with lines arriving the way they really do: in pieces, about a second apart, the first piece
// 1.0–1.7 s after the voice began, while the engine's meter reports the voice (`holdSim.ts`). Three families:
//
// - Recorded: five simulator runs of the probe's reaction clips (tools/live-probe; `fixtures/arrivals.json`): every
//   transcript event as the engine published it, at its recorded time, and each voice's span from the clip's timeline.
// - Replies in pieces: every recorded utterance that grows over several pieces, said as a reply 0.6 s after a statement
//   in the other language ends (so its first piece is within the 2.5 s a reaction may follow), plus the four replies of
//   the round 4 review's probe (`council/r4-probes/partial.test.ts`), first piece 0.9 s in, the next a second later.
// - Blind sets: the short lines of `fixtures/ack-lines.ts` (blind and round 3: 96 short real turns, 80 reactions; written
//   after the rules, never tuned against), each said 0.7 s after the holder's statement ends, its first piece arriving
//   as recorded short lines' did (cycling through their offsets), the holder going on 0.6 s after it.
//
// Wait: from the line's first piece arriving to it being placed (as a turn on the feed, or as an acknowledgement).
// With a meaning check, the check answers what the line really is after its measured p50 (624 ms) or p90 (819 ms)
// latency (docs/learning-core.md); its own accuracy is not measured here (no key).
//
// The loudspeaker gate (round 5): in the default mode the Chinese of each English line plays from the phone, and the
// engine mutes its meter while it does (`MeterEvent.isPhoneSpeaking`), so a line said then has no voice activity. Each
// family is played again with the phone speaking the Chinese of every English line that is not the line measured (the
// holder's statements, and in the recorded runs every English statement): one window from the line's voice onset plus
// when the first of its Chinese voice played, to its end plus when the last ended (with the engine's 300 ms tail),
// cycling through the eight English lines of two recorded `sides` runs (`fixtures/playback.json`: opened 1.8–2.5 s after
// the line began, closed 1.9–4.6 s after it ended; the windows' inner gaps, at most 0.44 s, are not modelled). A reply
// 0.6 s after the holder's statement therefore begins while the phone speaks. Every piece is kept: the engine's own
// dropping of Chinese captions under its Chinese voice (docs/live-engine.md, "Echo in earsAndSpeaker") is left out, so
// for the Chinese lines this is the case least favourable to the hold.
//
// Voice (blind sets): the engine holds the line's translated voice from its arrival until the feed's answer, at most
// `VOICE_CAP_MS` (`VoiceGuard.appCapMs`), and drops it at once for a line that is a reaction by its own form. The voice
// arrives after the line's text by the offsets measured on the recorded probe runs (fastest 564 ms, median 750 ms,
// slowest 1078 ms; docs/live-engine.md §4d).
import { describe, expect, test } from 'bun:test'
import { ACK_RULES, ackSize, lineForm, loadDictionary } from '../../core'
import { ACK_CASES, HOLDER, type AckCase } from '../../core/__tests__/fixtures/ack-lines'
import { LiveFeed, REACTION_HOLD_MS } from '../liveFeed'
import type { TranscriptEvent } from '../../live/types'
import { piece, play, quantile, speakingMs, type Kind, type Outcome, type Scenario, type Utterance } from './holdSim'
import arrivals from './fixtures/arrivals.json'
import playback from './fixtures/playback.json'

const dictionary = loadDictionary()
const VOICE_CAP_MS = 1200
const VOICE_OFFSETS = [564, 750, 1078] as const
const CHECKS = [
  ['no meaning check', undefined],
  ['check at p50 (624 ms)', 624],
  ['check at p90 (819 ms)', 819],
] as const

type Recorded = (typeof arrivals)[number]
const languageOf = (events: readonly TranscriptEvent[]): 'en' | 'zh' => {
  const source = events.find((e) => e.role === 'source')
  return source !== undefined && source.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}
const limitOf = (language: 'en' | 'zh') => (language === 'zh' ? ACK_RULES.maxZh : ACK_RULES.maxEn)
const finalText = (u: Utterance) => [...u.events].filter((e) => e.role === 'source').sort((a, b) => a.timestampMs - b.timestampMs).at(-1)?.text ?? ''

/** The recorded runs, as the engine published them. */
function recorded(run: Recorded): { scenario: Scenario; utterances: (Utterance & { expected: Kind })[] } {
  const utterances = run.utterances.map((u) => {
    const events = (run.events as TranscriptEvent[]).filter((e) => e.utteranceId === u.id)
    const language = languageOf(events)
    // What it really is: the clip's reaction ("yeah.", 真的吗？; and "Really?" said while the speaker goes on, an echo
    // question the design counts as a reaction, 11.11), when the utterance carries that part alone in its language
    // (the engine gave one reaction's voice the speaker's next words, "But I": those are the speaker's turn).
    const part = u.parts.length === 1 ? u.parts[0]! : undefined
    const reaction = part !== undefined && part.language === language && (part.kind.startsWith('ack') || (part.kind === 'question' && lineForm(part.text, language).echo))
    return { id: u.id, language, speechStartMs: u.startMs, speechEndMs: u.endMs ?? undefined, events, expected: (reaction ? 'reaction' : 'turn') as Kind }
  })
  return { scenario: { utterances, measured: new Map(utterances.filter((u) => u.events.some((e) => e.role === 'source')).map((u) => [u.id, u.expected])) }, utterances }
}

/** A holder's statement in `language`, voiced over [0, 3000], its text arriving final at 4000. */
function statement(language: 'en' | 'zh', n: number): Utterance {
  const u = { id: 'holder', language, speechStartMs: 0 }
  return { ...u, speechEndMs: 3000, events: [piece(u, HOLDER[language][n % 3]!.said, 4000, true)] }
}

/** A recorded utterance said as a reply that begins `atMs`, with its own piece times and voice length. */
function retimed(u: Utterance, id: string, atMs: number): Utterance {
  const shift = atMs - u.speechStartMs
  return {
    id,
    language: u.language,
    speechStartMs: atMs,
    speechEndMs: u.speechEndMs === undefined ? undefined : u.speechEndMs + shift,
    events: u.events.map((e) => ({ ...e, utteranceId: id, timestampMs: e.timestampMs + shift, speechStartMs: atMs })),
  }
}

/** When the phone speaks the Chinese of English line `u` (see the header), from the n-th recorded English line. */
const PLAYED = playback.map((p) => ({ opens: p.windows[0]![0]!, closesAfterEnd: p.windows.at(-1)![1]! - p.spokenMs }))
function phoneFor(u: Utterance, n: number): [number, number] {
  const p = PLAYED[n % PLAYED.length]!
  return [u.speechStartMs + p.opens, (u.speechEndMs ?? u.speechStartMs) + p.closesAfterEnd]
}
/** The scenario with the phone speaking the Chinese of every English utterance except the measured `except`. */
function gated(scenario: Scenario, n: number, speaks: (u: Utterance) => boolean): Scenario {
  return { ...scenario, phone: scenario.utterances.filter((u) => u.language === 'en' && speaks(u)).map((u, i) => phoneFor(u, n + i)) }
}

const RECORDED = arrivals.map(recorded)
const ALL_RECORDED = RECORDED.flatMap((r) => r.utterances)

/** Recorded utterances that grow over several pieces and end long: replies as they really arrive. */
const GROWING = ALL_RECORDED.filter((u) => {
  const texts = new Set(u.events.filter((e) => e.role === 'source').map((e) => e.text))
  return texts.size >= 2 && ackSize(finalText(u), u.language) > limitOf(u.language) && u.speechEndMs !== undefined
})

/** The review's probe: first piece 0.9 s in, the whole reply a second later (`council/r4-probes/partial.test.ts`). */
const PROBE: readonly (readonly ['en' | 'zh', string, string, number])[] = [
  ['en', 'Oh nice, I', 'Oh nice, I was going to cook tonight', 1000],
  ['en', 'So I think', 'So I think we should eat together', 1000],
  ['zh', '我觉得', '我觉得我们应该一起吃', 1000],
  ['zh', '那我', '那我们明天再去吧', 900],
]

function replyScenarios(): { name: string; scenario: Scenario }[] {
  const out: { name: string; scenario: Scenario }[] = []
  GROWING.forEach((u, n) => {
    const holder = statement(u.language === 'zh' ? 'en' : 'zh', n)
    out.push({ name: finalText(u), scenario: { utterances: [holder, retimed(u, 'reply', 3600)], measured: new Map([['reply', 'turn']]) } })
  })
  PROBE.forEach(([language, first, whole, gap], n) => {
    const holder = statement(language === 'zh' ? 'en' : 'zh', n)
    const u = { id: 'reply', language, speechStartMs: 3600 }
    const end = 3600 + speakingMs(whole, language)
    const reply: Utterance = { ...u, speechEndMs: end, events: [piece(u, first, 4500), piece(u, whole, 4500 + gap), piece(u, whole, Math.max(end, 4500 + gap) + 1500, true)] }
    out.push({ name: whole, scenario: { utterances: [holder, reply], measured: new Map([['reply', 'turn']]) } })
  })
  return out
}

/** When recorded short lines' first pieces arrived after their voice began. */
const SHORT_OFFSETS = ALL_RECORDED.filter((u) => ackSize(finalText(u), u.language) <= limitOf(u.language))
  .map((u) => Math.min(...u.events.filter((e) => e.role === 'source').map((e) => e.timestampMs)) - u.speechStartMs)
  .sort((a, b) => a - b)

const BLIND = ACK_CASES.filter((c) => c.set.startsWith('blind') || c.set.startsWith('round3'))

/**
 * The text of a blind line as Gemini's input transcription gives it. `written`: as the set writes it (mostly with no
 * mark). `marked`: with the closing mark Gemini puts on a short line already over when its first piece arrives. In the
 * 13 recorded simulator runs (tools/live-probe/results/simulator-*.json) 18 short lines were whole at their first piece:
 * 15 ended a sentence ("No way.", "Definitely." twice each, 没错。, "Sure." and "Yes." twice, 不是。 twice, "How much?",
 * "When?", "Really?", and "Yeah." revised to "Yeah," 10 ms later) and 3 ended on a comma ("Yeah,", 好， twice). So a
 * line with no mark of its own gets a full stop, and every sixth a comma.
 */
type Transcribed = 'written' | 'marked'
function transcribed(c: AckCase, n: number, form: Transcribed): string {
  if (form === 'written' || /[.。?？!！…,，]$/u.test(c.text)) return c.text
  const comma = n % 6 === 5
  return c.text + (c.language === 'zh' ? (comma ? '，' : '。') : comma ? ',' : '.')
}

function blindScenario(c: AckCase, n: number, form: Transcribed = 'written'): Scenario {
  const holderLanguage: 'en' | 'zh' = c.language === 'en' ? 'zh' : 'en'
  const holder = statement(holderLanguage, n)
  const start = 3700
  const end = start + speakingMs(c.text, c.language)
  const arrive = start + SHORT_OFFSETS[n % SHORT_OFFSETS.length]!
  const u = { id: 'line', language: c.language, speechStartMs: start }
  const text = transcribed(c, n, form)
  const line: Utterance = { ...u, speechEndMs: end, events: [piece(u, text, arrive), piece(u, text, Math.max(end, arrive) + 1500, true)] }
  const followed = HOLDER[holderLanguage][n % 3]!.followed
  const nextStart = end + 600
  const v = { id: 'next', language: holderLanguage, speechStartMs: nextStart }
  const next: Utterance = { ...v, speechEndMs: nextStart + 2500, events: [piece(v, followed.slice(0, Math.ceil(followed.length / 2)), nextStart + 1100), piece(v, followed, nextStart + 2100), piece(v, followed, nextStart + 4000, true)] }
  return { utterances: [holder, line, next], measured: new Map([['line', c.expected === 'ack' ? 'reaction' : 'turn']]) }
}

function summary(rows: readonly Outcome[]): string {
  const held = rows.filter((r) => r.waitMs > 0)
  const waits = held.map((r) => r.waitMs)
  return `${held.length} of ${rows.length} held, wait median ${quantile(waits, 0.5)} ms, worst ${Math.max(0, ...waits)} ms`
}

function voiceOf(testCase: AckCase, row: Outcome, offsetMs: number, silent: boolean): { played: boolean; waitMs: number } {
  const form = lineForm(testCase.text, testCase.language)
  // A line the engine does not hold: a turn by its form, or past the S2 limits (我买了牛奶: five characters).
  if (form.turn || ackSize(testCase.text, testCase.language) > limitOf(testCase.language)) return { played: true, waitMs: 0 }
  if (form.reacts || form.echo) return { played: false, waitMs: 0 }
  const answer = silent ? undefined : row.answers[0]
  if (answer === undefined) return { played: true, waitMs: VOICE_CAP_MS }
  const waitMs = Math.min(VOICE_CAP_MS, Math.max(0, answer.afterMs - offsetMs))
  return answer.outcome === 'reaction' && waitMs < VOICE_CAP_MS ? { played: false, waitMs } : { played: true, waitMs }
}

const GATES = [
  ['', false],
  [', phone speaking (loudspeaker gate)', true],
] as const

describe('only a line short in speech is held, and it is placed once: lines arriving in pieces', () => {
  for (const [gateLabel, gate] of GATES)
  for (const [checkLabel, checkMs] of CHECKS) {
    const label = `${checkLabel}${gateLabel}`
    test(`recorded runs, ${label}`, async () => {
      const rows: (Outcome & { text: string; long: boolean; spokenAtFirst: number })[] = []
      for (const [n, { scenario: base, utterances }] of RECORDED.entries()) {
        // The phone speaks the Chinese of the English statements (long turns): what the roommate reacts to.
        const scenario = gate ? gated(base, n, (u) => ackSize(finalText(u), u.language) > limitOf(u.language)) : base
        for (const row of await play(LiveFeed, dictionary, scenario, checkMs)) {
          const u = utterances.find((x) => x.id === row.id)!
          const first = Math.min(...u.events.filter((e) => e.role === 'source').map((e) => e.timestampMs))
          rows.push({ ...row, text: finalText(u), long: ackSize(finalText(u), u.language) > limitOf(u.language), spokenAtFirst: Math.min(first, u.speechEndMs ?? first) - u.speechStartMs })
        }
      }
      const reactions = rows.filter((r) => r.expected === 'reaction')
      const shortTurns = rows.filter((r) => r.expected === 'turn' && !r.long)
      const statements = rows.filter((r) => r.expected === 'turn' && r.long)
      console.log(
        [
          `recorded runs, ${label}: ${rows.length} utterances`,
          `  reactions: ${summary(reactions)}; placed as turns ${reactions.filter((r) => r.as === 'turn').length} (${reactions.filter((r) => r.as === 'turn').map((r) => r.text).join(', ')})`,
          `  short real turns: ${summary(shortTurns)}; placed as reactions ${shortTurns.filter((r) => r.as === 'reaction').length}`,
          `  statements and replies: ${summary(statements)}; placed as reactions ${statements.filter((r) => r.as === 'reaction').length}`,
        ].join('\n'),
      )
      expect(rows.every((r) => r.as !== undefined && r.waitMs <= REACTION_HOLD_MS)).toBe(true)
      expect([...shortTurns, ...statements].filter((r) => r.as === 'reaction')).toEqual([])
      // A line whose voice had gone on past a reaction's length when its first piece arrived is never held.
      expect(rows.filter((r) => r.spokenAtFirst > ACK_RULES.maxSpeechMs && r.waitMs > 0)).toEqual([])
    }, 60_000)

    test(`replies in pieces, ${label}`, async () => {
      const rows: (Outcome & { name: string; firstOffsetMs: number })[] = []
      for (const [n, { name, scenario: base }] of replyScenarios().entries()) {
        const scenario = gate ? gated(base, n, (u) => u.id === 'holder') : base
        const reply = scenario.utterances.find((u) => u.id === 'reply')!
        const firstOffsetMs = Math.min(...reply.events.filter((e) => e.role === 'source').map((e) => e.timestampMs)) - reply.speechStartMs
        rows.push(...(await play(LiveFeed, dictionary, scenario, checkMs)).map((r) => ({ ...r, name, firstOffsetMs })))
      }
      console.log(`replies in pieces, ${label}: ${summary(rows)}\n${rows.map((r) => `  ${r.waitMs} ms  ${r.name}`).join('\n')}`)
      expect(rows.every((r) => r.as === 'turn')).toBe(true)
      // Held at most until its voice passes a reaction's length (plus one 33 ms meter reading).
      for (const r of rows) expect(r.waitMs).toBeLessThanOrEqual(Math.max(0, ACK_RULES.maxSpeechMs - r.firstOffsetMs) + 34)
    }, 60_000)

    for (const form of ['written', 'marked'] as const)
    test(`blind sets, ${label}, text as ${form === 'written' ? 'written' : 'Gemini marks it'}`, async () => {
      const rows: (Outcome & { testCase: AckCase })[] = []
      for (const [n, testCase] of BLIND.entries()) {
        const scenario = gate ? gated(blindScenario(testCase, n, form), n, (u) => u.id !== 'line') : blindScenario(testCase, n, form)
        rows.push(...(await play(LiveFeed, dictionary, scenario, checkMs)).map((r) => ({ ...r, testCase })))
      }
      const reactions = rows.filter((r) => r.expected === 'reaction')
      const turns = rows.filter((r) => r.expected === 'turn')
      const asTurn = reactions.filter((r) => r.as === 'turn')
      const asAck = turns.filter((r) => r.as === 'reaction')
      console.log(
        [
          `blind sets, ${label}, text ${form}: ${rows.length} lines (${turns.length} short real turns, ${reactions.length} reactions; first pieces ${SHORT_OFFSETS[0]}–${SHORT_OFFSETS.at(-1)} ms in)`,
          `  short real turns: ${summary(turns)}; placed as reactions ${asAck.length}${asAck.length > 0 ? ` (${asAck.map((r) => r.testCase.text).join(', ')})` : ''}`,
          `  reactions: ${summary(reactions)}; placed as turns ${asTurn.length} (${asTurn.map((r) => r.testCase.text).join(', ')})`,
        ].join('\n'),
      )
      const voiceLines: string[] = []
      for (const silent of checkMs === undefined ? [false, true] : [false]) {
        for (const offset of VOICE_OFFSETS) {
          const turnVoices = turns.map((r) => voiceOf(r.testCase, r, offset, silent))
          const turnWaits = turns.flatMap((r, i) => (lineForm(r.testCase.text, r.testCase.language).turn || ackSize(r.testCase.text, r.testCase.language) > limitOf(r.testCase.language) ? [] : [turnVoices[i]!.waitMs]))
          const lost = turnVoices.filter((v) => !v.played).length
          const heard = reactions.map((r) => voiceOf(r.testCase, r, offset, silent)).filter((v) => v.played).length
          voiceLines.push(
            `  voice ${silent ? 'with the app silent (cap)' : 'with the feed answering'}, arriving +${offset} ms: real turns' voice wait median ${quantile(turnWaits, 0.5)} ms, worst ${Math.max(0, ...turnWaits)} ms, lost ${lost}; reactions heard ${heard} of ${reactions.length}`,
          )
          expect(lost).toBe(0)
          expect(Math.max(0, ...turnWaits)).toBeLessThanOrEqual(VOICE_CAP_MS)
        }
      }
      console.log(voiceLines.join('\n'))
      expect(rows.every((r) => r.as !== undefined && r.waitMs <= REACTION_HOLD_MS)).toBe(true)
      expect(asAck).toEqual([])
    }, 120_000)
  }
})
