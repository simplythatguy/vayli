// `SecureStore` (src/app/secureStore.ts) on the iOS Keychain / Android Keystore, with a one-time move
// of anything left in the interim plain MMKV store (`ting-secure`), which is then emptied and
// compacted so the old bytes leave the file.

import { SecretStore } from 'app-platform'
import type { SecureStore } from '../app/secureStore'

export type NativeSecrets = Pick<typeof SecretStore, 'get' | 'set' | 'remove'>

/** The subset of nitro-mmkv's `MMKV` the migration uses. */
export interface LegacySecretStore {
  getAllKeys(): string[]
  getString(key: string): string | undefined
  set(key: string, value: string): void
  remove(key: string): boolean
  clearAll(): void
  trim(): void
}

export interface Migration {
  readonly moved: readonly string[]
  /** Keys whose secure write failed; their plain copy stays so nothing is lost. */
  readonly kept: readonly string[]
}

/**
 * Moves every value from `legacy` into `secure`. A value already in secure storage wins (it was written
 * after the move). The plain copy is deleted only after the secure copy reads back. When nothing is
 * left, the store is cleared and trimmed. Idempotent: a second run finds nothing to move.
 */
export function migrateLegacySecrets(secure: NativeSecrets, legacy: LegacySecretStore): Migration {
  const moved: string[] = []
  const kept: string[] = []
  for (const key of legacy.getAllKeys()) {
    const value = legacy.getString(key)
    try {
      if (value !== undefined && secure.get(key) === undefined) {
        secure.set(key, value)
        if (secure.get(key) !== value) throw new Error(`${key} did not read back`)
        moved.push(key)
      }
      legacy.remove(key)
    } catch {
      kept.push(key)
    }
  }
  if (legacy.getAllKeys().length === 0) {
    legacy.clearAll()
    legacy.trim()
  }
  return { moved, kept }
}

export interface PlatformSecureStoreOptions {
  readonly native?: NativeSecrets
  /** The interim store (`new MMKV({ id: 'ting-secure' })`); migrated once, at creation. */
  readonly legacy?: LegacySecretStore
  readonly onError?: (error: unknown) => void
}

/** A key no one stores; reading it only checks that secure storage answers. */
const PROBE_KEY = 'ting.secure-store.probe'

/** Whether secure storage works here. An unsigned build (the CLI's simulator builds) has no Keychain access. */
export function isSecureStorageAvailable(native: NativeSecrets): boolean {
  try {
    native.get(PROBE_KEY)
    return true
  } catch {
    return false
  }
}

/**
 * The Keychain / Keystore store, with the interim key moved into it. When secure storage does not work
 * (an unsigned simulator build reports a missing entitlement), it keeps using the interim store instead
 * of losing the key, and reports that once.
 */
export function createPlatformSecureStore(options: PlatformSecureStoreOptions = {}): SecureStore {
  const native = options.native ?? SecretStore
  const report = options.onError ?? ((error: unknown) => console.warn('[platform] secure store', error))
  const legacy = options.legacy
  if (!isSecureStorageAvailable(native)) {
    report(new Error('Secure storage is unavailable in this build; keeping secrets in the interim store'))
    if (legacy !== undefined) {
      return {
        get: (key) => legacy.getString(key),
        set: (key, value) => legacy.set(key, value),
        remove: (key) => {
          legacy.remove(key)
        },
      }
    }
  }
  if (legacy !== undefined) {
    const migration = migrateLegacySecrets(native, legacy)
    if (migration.kept.length > 0) report(new Error(`Could not move ${migration.kept.join(', ')} to secure storage`))
  }
  return {
    get: (key) => {
      try {
        return native.get(key)
      } catch (error) {
        report(error)
        return undefined
      }
    },
    // A failed write throws: the caller must not believe the key was saved.
    set: (key, value) => native.set(key, value),
    remove: (key) => {
      try {
        native.remove(key)
      } catch (error) {
        report(error)
      }
    },
  }
}
