import { describe, expect, test } from 'bun:test'
import { createMemorySecureStore } from '../../../app/secureStore'
import { DEFAULT_SETTINGS, audioChoiceOf, audioPatch, createSettingsStore, type Settings } from '../../../app/settings'

function stores() {
  const plain = new Map<string, string>()
  const secure = createMemorySecureStore()
  const open = () => createSettingsStore({ getString: (k) => plain.get(k), set: (k, v) => void plain.set(k, v) }, secure)
  return { plain, secure, open }
}

/** The Audio choice's three fields are written together (below); every other field Settings writes, with a non-default value. */
type Single = Exclude<keyof Settings, 'englishPlace' | 'chinesePlace' | 'inputSource'>
const CHANGES: { [K in Single]?: Settings[K] } = {
  apiKey: 'AIzaSyD4-test-key-0000000000000007Qx',
  ownerEar: 'right',
  outputMode: 'splitEars',
  readingAid: 'both',
  speakerNames: { S1: 'Lin', S2: 'Wei' },
  hskSeedLevel: 3,
  saveClips: false,
  firstRunDone: true,
}

describe('settings store round trip (what every Settings page writes)', () => {
  for (const key of Object.keys(CHANGES) as Single[]) {
    test(`${key} takes effect at once and survives a relaunch`, () => {
      const s = stores()
      const first = s.open()
      expect(first.get()[key]).toEqual(DEFAULT_SETTINGS[key])
      let notified = 0
      first.subscribe(() => notified++)
      first.set({ [key]: CHANGES[key] } as Partial<Settings>)
      expect(first.get()[key]).toEqual(CHANGES[key])
      expect(notified).toBe(1)
      expect(s.open().get()[key]).toEqual(CHANGES[key])
    })
  }

  test('the key lives only in the secure store, and removing it removes it', () => {
    const s = stores()
    const store = s.open()
    store.set({ apiKey: CHANGES.apiKey })
    expect([...s.plain.values()].join('')).not.toContain(CHANGES.apiKey)
    expect(s.secure.map.size).toBe(1)
    store.set({ apiKey: '' })
    expect(s.secure.map.size).toBe(0)
    expect(s.open().get().apiKey).toBe('')
  })

  test('the Audio choice takes effect at once and survives a relaunch', () => {
    const s = stores()
    const first = s.open()
    const choice = { english: 'bothEars', chinese: 'none', input: 'airpods' } as const
    first.set(audioPatch(choice, 'left'))
    expect(audioChoiceOf(first.get())).toEqual(choice)
    expect(audioChoiceOf(s.open().get())).toEqual(choice)
    // No output mode plays a silent language: older engines are told `auto`.
    expect(s.open().get().outputMode).toBe('auto')
  })

  test('defaults: left ear, automatic output, sound it out, no HSK words, clips saved', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ ownerEar: 'left', outputMode: 'auto', readingAid: 'soundItOut', hskSeedLevel: 0, saveClips: true })
  })
})
