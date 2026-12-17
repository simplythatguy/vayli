// "No voice" and the one way to get a voice (round 9 U4): offered only where the phone has a screen for it, and only
// while the notice shows.
import '../../screens/learn/__tests__/nativeHarness'
import { describe, expect, test } from 'bun:test'

// After the native stubs: the app's modules load on top of them.
const { unplayableNotice } = await import('../../screens/live/SoundPair')

describe('unplayable notice', () => {
  const target = { text: '饺子' }
  test('no route (iOS, or Android with no install screen): "No voice", no action', () => {
    expect(unplayableNotice(target, undefined)).toEqual({ text: 'No voice', spoken: 'No Chinese voice on this iPhone' })
    const none = { available: () => false, install: () => true }
    expect(unplayableNotice(target, none).action).toBeUndefined()
  })
  test('a route: "Get voice", which opens it', () => {
    let opened = 0
    const route = { available: () => true, install: () => (opened++, true) }
    const notice = unplayableNotice({ text: 'hello', language: 'en' }, route)
    expect(notice.text).toBe('Get voice')
    expect(notice.spoken).toBe('No English voice on this iPhone. Get voice')
    notice.action?.()
    expect(opened).toBe(1)
  })
})
