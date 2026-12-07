import { expect, test } from 'bun:test'
import { buildAudioMessage, buildSetupMessage, liveEndpointUrl, parseServerMessage } from '../../../src/live/protocol'

test('setup message requests both transcriptions, no echo, resumption and compression', () => {
  expect(buildSetupMessage('zh-Hans', undefined)).toEqual({
    setup: {
      model: 'models/gemini-4-live-translate',
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      generationConfig: { responseModalities: ['AUDIO'], translationConfig: { targetLanguageCode: 'zh-Hans', echoTargetLanguage: false } },
      sessionResumption: {},
      contextWindowCompression: { slidingWindow: {} },
    },
  })
  expect(buildSetupMessage('en', 'h').setup.sessionResumption).toEqual({ handle: 'h' })
})

test('audio message and endpoint', () => {
  expect(JSON.stringify(buildAudioMessage('AQACAA=='))).toBe('{"realtimeInput":{"audio":{"data":"AQACAA==","mimeType":"audio/pcm;rate=16000"}}}')
  expect(liveEndpointUrl('a/b')).toEndWith('BidiGenerateContent?key=a%2Fb')
})

test('server message splits into events in order', () => {
  const events = parseServerMessage({
    serverContent: {
      modelTurn: { parts: [{ inlineData: { data: 'AAA=' } }] },
      inputTranscription: { text: '你好', languageCode: 'zh-Hans' },
      outputTranscription: { text: 'Hello', languageCode: 'en' },
    },
    sessionResumptionUpdate: { newHandle: 'x', resumable: true },
    usageMetadata: { totalTokenCount: 5 },
  })
  expect(events.map((e) => e.type)).toEqual(['audio', 'transcript', 'transcript', 'resumption', 'usage'])
  expect(parseServerMessage({ setupComplete: {} })).toEqual([{ type: 'setupComplete' }])
  expect(parseServerMessage('nope')).toEqual([])
})
