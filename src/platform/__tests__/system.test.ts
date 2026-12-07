import { describe, expect, test } from 'bun:test'
import { createPlatformAppEvents } from '../appEvents'
import { createClipboardReader } from '../clipboard'
import { createHapticDriver } from '../haptics'
import { createPlatformSecureStore, migrateLegacySecrets, type LegacySecretStore, type NativeSecrets } from '../secureStore'
import { fakeAppEvents } from './fakes'

function memorySecrets(): NativeSecrets & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return { map, get: (key) => map.get(key), set: (key, value) => void map.set(key, value), remove: (key) => void map.delete(key) }
}

function legacyStore(entries: Record<string, string>): LegacySecretStore & { map: Map<string, string>; cleared: number; trimmed: number } {
  const map = new Map(Object.entries(entries))
  const store = {
    map,
    cleared: 0,
    trimmed: 0,
    getAllKeys: () => [...map.keys()],
    getString: (key: string) => map.get(key),
    set: (key: string, value: string) => void map.set(key, value),
    remove: (key: string) => map.delete(key),
    clearAll: () => {
      store.cleared++
      map.clear()
    },
    trim: () => {
      store.trimmed++
    },
  }
  return store
}

describe('secure store', () => {
  test('moves the interim key into secure storage and erases the plain copy', () => {
    const secure = memorySecrets()
    const legacy = legacyStore({ geminiApiKey: 'AIza-old' })
    const store = createPlatformSecureStore({ native: secure, legacy })
    expect(store.get('geminiApiKey')).toBe('AIza-old')
    expect(legacy.map.size).toBe(0)
    expect(legacy.cleared).toBe(1)
    expect(legacy.trimmed).toBe(1)
  })

  test('a newer secure value wins and the migration is idempotent', () => {
    const secure = memorySecrets()
    secure.map.set('k', 'new')
    const legacy = legacyStore({ k: 'old' })
    expect(migrateLegacySecrets(secure, legacy)).toEqual({ moved: [], kept: [] })
    expect(secure.map.get('k')).toBe('new')
    expect(migrateLegacySecrets(secure, legacy)).toEqual({ moved: [], kept: [] })
  })

  test('a failed secure write keeps the plain copy', () => {
    const secure = memorySecrets()
    const failing: NativeSecrets = { ...secure, set: () => { throw new Error('keychain') } }
    const legacy = legacyStore({ k: 'v' })
    const errors: unknown[] = []
    createPlatformSecureStore({ native: failing, legacy, onError: (error) => errors.push(error) })
    expect(legacy.map.get('k')).toBe('v')
    expect(legacy.cleared).toBe(0)
    expect(errors).toHaveLength(1)
  })

  test('without secure storage (unsigned build) the interim store keeps working', () => {
    const missing: NativeSecrets = { get: () => { throw new Error('-34018') }, set: () => { throw new Error('-34018') }, remove: () => {} }
    const legacy = legacyStore({ k: 'v' })
    const errors: unknown[] = []
    const store = createPlatformSecureStore({ native: missing, legacy, onError: (error) => errors.push(error) })
    expect(store.get('k')).toBe('v')
    store.set('k', 'w')
    expect(legacy.map.get('k')).toBe('w')
    expect(errors).toHaveLength(1)
  })

  test('a failed write throws so the caller knows the key was not saved', () => {
    const store = createPlatformSecureStore({ native: { get: () => undefined, remove: () => {}, set: () => { throw new Error('no') } } })
    expect(() => store.set('k', 'v')).toThrow()
  })
})

describe('clipboard', () => {
  test('a double tap reads the clipboard once', async () => {
    let reads = 0
    const read = createClipboardReader({ readText: async () => { reads++; return 'AIzaKEY' } })
    const [a, b] = await Promise.all([read(), read()])
    expect([a, b]).toEqual(['AIzaKEY', 'AIzaKEY'])
    expect(reads).toBe(1)
    await read()
    expect(reads).toBe(2)
  })

  test('no text or an error reads as null', async () => {
    expect(await createClipboardReader({ readText: async () => undefined })()).toBeNull()
    expect(await createClipboardReader({ readText: () => Promise.reject(new Error('x')) })()).toBeNull()
  })
})

describe('haptics', () => {
  test('forwards the kind and never throws', () => {
    const played: string[] = []
    createHapticDriver({ play: (kind) => void played.push(kind) })('success')
    expect(played).toEqual(['success'])
    expect(() => createHapticDriver({ play: () => { throw new Error('x') } })('warning')).not.toThrow()
  })
})

describe('app events', () => {
  test('flushes when the app leaves the foreground, not when it returns', () => {
    const native = fakeAppEvents()
    const events = createPlatformAppEvents(native)
    let flushes = 0
    let returns = 0
    const stop = events.flushWhenLeaving(() => flushes++, () => returns++)
    for (const event of ['willResignActive', 'didEnterBackground', 'willEnterForeground', 'didBecomeActive', 'willTerminate'] as const) native.send(event)
    expect(flushes).toBe(3)
    expect(returns).toBe(1)
    stop()
    native.send('didEnterBackground')
    expect(flushes).toBe(3)
  })

  test('text scale starts at the system value and follows changes', () => {
    const native = fakeAppEvents(1.235)
    const events = createPlatformAppEvents(native)
    const seen: number[] = []
    events.onTextScale((scale) => seen.push(scale))
    expect(events.textScale()).toBe(1.235)
    native.setScale(1.353)
    native.setScale(1.353)
    expect(events.textScale()).toBe(1.353)
    expect(seen).toEqual([1.353])
  })
})
