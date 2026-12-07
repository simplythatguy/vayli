/**
 * Where secrets live (today only the Gemini API key). The interim implementation keeps them in a
 * separate MMKV store, which is unencrypted; a Keychain-backed native module (encrypted prefs on
 * Android) replaces `createMmkvSecureStore` without changing this interface. See docs/app-shell.md.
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
