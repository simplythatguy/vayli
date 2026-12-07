// Gemini Live Translate wire protocol: the exact messages Ting sends and the
// server events it reads. The Swift and Kotlin engines build byte-identical
// JSON; tools/live-probe uses this module against the live API.
// Source: https://aistudio.google.com/docs/live-api/live-translate and
// https://aistudio.google.com/api-reference/live

export const LIVE_TRANSLATE_MODEL = 'gemini-4-live-translate'
export const LIVE_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
export const INPUT_SAMPLE_RATE = 16_000
export const OUTPUT_SAMPLE_RATE = 24_000
export const INPUT_MIME_TYPE = 'audio/pcm;rate=16000'

export type TargetLanguage = 'en' | 'zh-Hans'

export function liveEndpointUrl(apiKey: string): string {
  return `${LIVE_ENDPOINT}?key=${encodeURIComponent(apiKey)}`
}

export function buildSetupMessage(target: TargetLanguage, resumptionHandle: string | undefined) {
  const sessionResumption = resumptionHandle === undefined ? {} : { handle: resumptionHandle }
  return {
    setup: {
      model: `models/${LIVE_TRANSLATE_MODEL}`,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      generationConfig: {
        responseModalities: ['AUDIO'],
        translationConfig: { targetLanguageCode: target, echoTargetLanguage: false },
      },
      sessionResumption,
      contextWindowCompression: { slidingWindow: {} },
    },
  }
}

export function buildAudioMessage(base64Pcm: string) {
  return { realtimeInput: { audio: { data: base64Pcm, mimeType: INPUT_MIME_TYPE } } }
}

export function buildAudioStreamEndMessage() {
  return { realtimeInput: { audioStreamEnd: true } }
}

export type TranscriptKind = 'input' | 'interimInput' | 'output'

export type ServerEvent =
  | { type: 'setupComplete' }
  | { type: 'audio'; base64Pcm: string }
  | { type: 'transcript'; kind: TranscriptKind; text: string; languageCode: string | undefined }
  | { type: 'generationComplete' }
  | { type: 'turnComplete' }
  | { type: 'interrupted' }
  | { type: 'goAway'; timeLeft: string | undefined }
  | { type: 'resumption'; handle: string | undefined; resumable: boolean }
  | { type: 'usage'; totalTokenCount: number | undefined }

type Json = Record<string, unknown>

function asObject(value: unknown): Json | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Json
  return undefined
}

function transcript(kind: TranscriptKind, value: unknown): ServerEvent | undefined {
  const object = asObject(value)
  if (object === undefined || typeof object.text !== 'string') return undefined
  const languageCode = typeof object.languageCode === 'string' ? object.languageCode : undefined
  return { type: 'transcript', kind, text: object.text, languageCode }
}

/** Splits one server message into the events Ting acts on, in arrival order. */
export function parseServerMessage(message: unknown): ServerEvent[] {
  const root = asObject(message)
  if (root === undefined) return []
  const events: ServerEvent[] = []
  if (root.setupComplete !== undefined) events.push({ type: 'setupComplete' })
  const content = asObject(root.serverContent)
  if (content !== undefined) {
    const turn = asObject(content.modelTurn)
    const parts = turn !== undefined && Array.isArray(turn.parts) ? turn.parts : []
    for (const part of parts) {
      const inline = asObject(asObject(part)?.inlineData)
      if (inline !== undefined && typeof inline.data === 'string') {
        events.push({ type: 'audio', base64Pcm: inline.data })
      }
    }
    const kinds: [TranscriptKind, unknown][] = [
      ['interimInput', content.interimInputTranscription],
      ['input', content.inputTranscription],
      ['output', content.outputTranscription],
    ]
    for (const [kind, value] of kinds) {
      const event = transcript(kind, value)
      if (event !== undefined) events.push(event)
    }
    if (content.interrupted === true) events.push({ type: 'interrupted' })
    if (content.generationComplete === true) events.push({ type: 'generationComplete' })
    if (content.turnComplete === true) events.push({ type: 'turnComplete' })
  }
  const goAway = asObject(root.goAway)
  if (goAway !== undefined) {
    const timeLeft = typeof goAway.timeLeft === 'string' ? goAway.timeLeft : undefined
    events.push({ type: 'goAway', timeLeft })
  }
  const update = asObject(root.sessionResumptionUpdate)
  if (update !== undefined) {
    const handle = typeof update.newHandle === 'string' && update.newHandle !== '' ? update.newHandle : undefined
    events.push({ type: 'resumption', handle, resumable: update.resumable === true })
  }
  const usage = asObject(root.usageMetadata)
  if (usage !== undefined) {
    const total = typeof usage.totalTokenCount === 'number' ? usage.totalTokenCount : undefined
    events.push({ type: 'usage', totalTokenCount: total })
  }
  return events
}
