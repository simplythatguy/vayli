/**
 * Asks a Gemini text model to transcribe saved Mandarin clips with the tones it
 * hears, so a voice's pronunciation is checked by a second listener.
 *
 *   GEMINI_API_KEY=... bun tools/speech-probe/check.ts <dir-with-wavs> [model]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const key = process.env.GEMINI_API_KEY?.trim()
if (!key) throw new Error('Set GEMINI_API_KEY')
const dir = process.argv[2] ?? '.'
const model = process.argv[3] ?? 'gemini-3.5-flash'

const PROMPT =
  'Transcribe this Mandarin audio exactly in simplified Chinese, then give the tone-marked pinyin of the tones actually spoken, then rate from 1 to 10 how natural and clear it sounds as a model for a learner, and name any syllable that is mispronounced or unclear. Reply in three short lines.'

for (const file of readdirSync(dir).filter((name) => name.endsWith('.wav')).sort()) {
  const audio = readFileSync(join(dir, file)).toString('base64')
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: audio } }, { text: PROMPT }] }] }),
      signal: AbortSignal.timeout(60_000),
    })
    const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
    const text = json.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim().replace(/\n+/g, ' / ')
    console.log(`${file}: ${response.ok ? text : `HTTP ${response.status}`}`)
  } catch (error) {
    console.log(`${file}: check failed: ${(error as Error).message}`)
  }
}
