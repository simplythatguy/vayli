// Whose side every transcript event is on (docs/live-engine.md §1, "Source and translation events"),
// through both real sessions: needs the harness server with a real key and CLIP=sides
// (clips/sides.wav: Chinese, English, a male Mandarin voice the service mishears, short words; part times
// in clips/sides.json).
//   GEMINI_API_KEY=… CLIP=sides bun tools/live-probe/harness-server.ts
//   bun run nitro-ui test --platform ios --device <udid> Sides
// Asserts, for every event: a source event's language is the spoken language and its text is in that
// language's script (never a mishearing); a translation's language is its session's target, the other
// language; each utterance's spoken language matches the clip part it came from. Also logs VoiceMarks.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LiveInterpreter, type StateEvent, type TranscriptEvent, type VoiceMark } from 'app-liveinterpreter'

const server = 'http://127.0.0.1:9877'
type Part = { file: string; language: 'zh' | 'en'; startMs: number; endMs: number }

const family = (code: string) => (code.toLowerCase().startsWith('zh') ? 'zh' : code.toLowerCase().startsWith('en') ? 'en' : code)
const han = (text: string) => [...text].filter((c) => /\p{Script=Han}/u.test(c)).length
const latinWords = (text: string) => (text.match(/[A-Za-z][A-Za-z']*/g) ?? []).length

describe('sides', () => {
  it('labels every source with the spoken language and every translation with its target', async () => {
    const { apiKey, clip, clipSeconds } = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string; clipSeconds: number }
    const { parts } = (await (await fetch(`${server}/clips/sides.json`)).json()) as { parts: Part[] }
    const engine = new LiveInterpreter()
    const states: StateEvent[] = []
    const transcripts: TranscriptEvent[] = []
    const marks: VoiceMark[] = []
    engine.addOnStateListener((event) => states.push(event))
    engine.addOnTranscriptListener((event) => transcripts.push(event))
    engine.addOnVoiceListener((event) => marks.push(event))
    await engine.startFromFile(clip, {
      apiKey, ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
      outputMode: 'splitEars', enableClipSaving: false, chunkMs: 40,
    })
    const listening = states.find((event) => event.state === 'listening')
    expect(listening).toBeDefined()
    const startedAt = performance.now()
    await waitFor(() => expect(performance.now() - startedAt).toBeGreaterThan(clipSeconds * 1000 + 9000), { timeout: 120_000, interval: 1000 })
    await engine.stop()
    const t0 = listening!.timestampMs
    // The part whose start is nearest the utterance's detected speech start (they drift up to ~1 s apart over the clip).
    const partOf = (speechStartMs: number) => {
      const at = speechStartMs - t0
      const nearest = [...parts].sort((a, b) => Math.abs(a.startMs - at) - Math.abs(b.startMs - at))[0]
      return nearest !== undefined && Math.abs(nearest.startMs - at) < 2000 ? nearest : undefined
    }

    const problems: string[] = []
    const byUtterance = new Map<string, TranscriptEvent[]>()
    for (const event of transcripts) byUtterance.set(event.utteranceId, [...(byUtterance.get(event.utteranceId) ?? []), event])
    const summary = [...byUtterance.entries()].map(([id, events]) => {
      const sources = events.filter((event) => event.role === 'source')
      const translations = events.filter((event) => event.role === 'translation')
      const spoken = sources.at(-1) ? family(sources.at(-1)!.language) : undefined
      const part = partOf(events[0]!.speechStartMs)
      for (const event of sources) {
        const said = family(event.language)
        if (said !== 'zh' && said !== 'en') problems.push(`${id} source labelled ${event.language}: ${event.text}`)
        if (said === 'zh' && han(event.text) === 0) problems.push(`${id} Chinese source without Chinese: ${event.text}`)
        if (said === 'en' && latinWords(event.text) === 0) problems.push(`${id} English source without English: ${event.text}`)
        if ((event.segments ?? []).map((segment) => segment.text).join('') !== event.text) problems.push(`${id} segments do not join to the text`)
      }
      for (const event of translations) {
        if (event.language !== event.session) problems.push(`${id} translation language ${event.language} in session ${event.session}`)
        if (spoken !== undefined && family(event.language) === spoken) problems.push(`${id} translation into the spoken language: ${event.text}`)
        if (family(event.language) === 'zh' ? han(event.text) === 0 : latinWords(event.text) === 0) problems.push(`${id} translation not in its script: ${event.text}`)
      }
      if (part !== undefined && spoken !== undefined && spoken !== part.language) problems.push(`${id} (${part.file}) spoken ${spoken}, expected ${part.language}`)
      if (part !== undefined && spoken === undefined && translations[0] !== undefined && family(translations[0].language) === part.language) {
        problems.push(`${id} (${part.file}) no source and translated into its own language`)
      }
      return {
        id, part: part?.file, spoken, source: sources.at(-1)?.text, sourceLanguage: sources.at(-1)?.language,
        translation: translations.at(-1)?.text, translationLanguage: translations.at(-1)?.language,
      }
    })

    // Voice marks: when each piece of translation text was heard, against when that text arrived.
    const voiceDelays = marks.flatMap((mark) => {
      const arrived = transcripts.find((event) => event.utteranceId === mark.utteranceId && event.role === 'translation' && event.text.length >= mark.textLength)
      return arrived === undefined ? [] : [mark.playAtMs - arrived.timestampMs]
    })
    await fetch(`${server}/result`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'sides', parts, t0, summary, problems, transcripts, marks, voiceDelays }, null, 1),
    })
    expect(problems).toEqual([])
    expect(summary.filter((item) => item.part !== undefined).length).toBeGreaterThanOrEqual(6)
    expect(marks.length).toBeGreaterThan(10)
  }, 180_000)
})
