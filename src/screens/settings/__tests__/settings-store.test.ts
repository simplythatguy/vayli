import { describe, expect, test } from 'bun:test'
import { createMemorySecureStore } from '../../../app/secureStore'
import { DEFAULT_SETTINGS, createSettingsStore, type Settings } from '../../../app/settings'

function stores() {
  const plain = new Map<string, string>()
  const secure = createMemorySecureStore()
  const open = () => createSettingsStore({ getString: (k) => plain.get(k), set: (k, v) => void plain.set(k, v) }, secure)
  return { plain, secure, open }
}

/** Every field Settings writes, with a non-default value. */
const CHANGES: { [K in keyof Settings]: Settings[K] } = {
  apiKey: 'AIzaSyD4-test-key-0000000000000007Qx',
  ownerEar: 'right',
  outputMode: 'split',
  readingAid: 'both',
  speakerNames: { S1: 'Lin', S2: 'Wei' },
  hskSeedLevel: 3,
  saveClips: false,
  firstRunDone: true,
}

describe('settings store round trip (what every Settings page writes)', () => {
  for (const key of Object.keys(CHANGES) as (keyof Settings)[]) {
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

  test('defaults: left ear, AirPod plus phone speaker, sound it out, no HSK words, clips saved', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ ownerEar: 'left', outputMode: 'earsAndSpeaker', readingAid: 'soundItOut', hskSeedLevel: 0, saveClips: true })
  })
})
