/**
 * Where secrets live (today only the Gemini API key). The app uses the platform module's Keychain store
 * (Android: Keystore-encrypted preferences), `createPlatformSecureStore` in src/app/services.ts.
 * `createMmkvSecureStore` is the old unencrypted store: the platform store migrates from it, and keeps
 * using it only where the Keychain does not answer (an unsigned simulator build). See docs/platform.md.
 */
export interface SecureStore {
  get(key: string): string | undefined
  set(key: string, value: string): void
  remove(key: string): void
}

/** The subset of nitro-mmkv's `MMKV` this needs. */
export interface MmkvStringStore {
  getString(key: string): string | undefined
  set(key: string, value: string): void
  remove(key: string): boolean
}

export function createMmkvSecureStore(mmkv: MmkvStringStore): SecureStore {
  return {
    get: (key) => mmkv.getString(key),
    set: (key, value) => mmkv.set(key, value),
    remove: (key) => {
      mmkv.remove(key)
    },
  }
}

export function createMemorySecureStore(): SecureStore & { readonly map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    get: (key) => map.get(key),
    set: (key, value) => {
      map.set(key, value)
    },
    remove: (key) => {
      map.delete(key)
    },
  }
}
