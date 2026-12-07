/**
 * The only persistence surface of the learning core: a synchronous string
 * key-value store. `createMmkvStorage` adapts nitro-mmkv for the app;
 * `createMemoryStorage` backs tests.
 */
export interface KeyValueStorage {
  getString(key: string): string | undefined
  set(key: string, value: string): void
  remove(key: string): void
  /** Keys that start with `prefix`. */
  keys(prefix: string): string[]
  /**
   * Optional: rewrites the store so removed values no longer sit in its file
   * (MMKV appends, so a removed value stays on disk until it compacts).
   * Called after conversation lines are deleted.
   */
  compact?(): void
}

export function createMemoryStorage(initial?: Iterable<readonly [string, string]>): KeyValueStorage & { readonly map: Map<string, string> } {
  const map = new Map<string, string>(initial)
  return {
    map,
    getString: (key) => map.get(key),
    set: (key, value) => {
      map.set(key, value)
    },
    remove: (key) => {
      map.delete(key)
    },
    keys: (prefix) => Array.from(map.keys()).filter((key) => key.startsWith(prefix)),
  }
}

/** The subset of nitro-mmkv's `MMKV` the core uses. */
export interface MmkvLike {
  set(key: string, value: string | number | boolean | ArrayBuffer): void
  getString(key: string): string | undefined
  remove(key: string): boolean
  getAllKeys(): string[]
  /** Reclaims the space of removed values (nitro-mmkv `trim`). */
  trim?(): void
}

/**
 * Adapts an `MMKV` instance from nitro-mmkv. The app owns the import so that
 * the core stays loadable in tests:
 *
 *   import { MMKV } from 'nitro-mmkv'
 *   const storage = createMmkvStorage(new MMKV({ id: 'ting-learning' }))
 */
export function createMmkvStorage(mmkv: MmkvLike): KeyValueStorage {
  return {
    getString: (key) => mmkv.getString(key),
    set: (key, value) => mmkv.set(key, value),
    remove: (key) => {
      mmkv.remove(key)
    },
    keys: (prefix) => mmkv.getAllKeys().filter((key) => key.startsWith(prefix)),
    compact: () => mmkv.trim?.(),
  }
}

declare function setTimeout(callback: () => void, ms: number): unknown

export interface Scheduler {
  /** Runs `task` later, off the current call stack. */
  schedule(task: () => void): void
}

/** Defers to a timer so writes never run inside a caption update. */
export const timerScheduler: Scheduler = {
  schedule: (task) => {
    setTimeout(task, 0)
  },
}

/**
 * Write-behind cache in front of a `KeyValueStorage`. Reads see pending
 * writes immediately; the writes reach storage in one batch on the next
 * scheduler tick or on `flush()`.
 */
export class WriteBehindStorage implements KeyValueStorage {
  private readonly pending = new Map<string, string | null>()
  private scheduled = false
  private readonly inner: KeyValueStorage
  private readonly scheduler: Scheduler

  constructor(inner: KeyValueStorage, scheduler: Scheduler = timerScheduler) {
    this.inner = inner
    this.scheduler = scheduler
  }

  getString(key: string): string | undefined {
    const value = this.pending.get(key)
    if (value === null) return undefined
    if (value !== undefined) return value
    return this.inner.getString(key)
  }

  set(key: string, value: string): void {
    this.pending.set(key, value)
    this.request()
  }

  remove(key: string): void {
    this.pending.set(key, null)
    this.request()
  }

  keys(prefix: string): string[] {
    const keys = new Set(this.inner.keys(prefix))
    for (const [key, value] of this.pending) {
      if (!key.startsWith(prefix)) continue
      if (value === null) keys.delete(key)
      else keys.add(key)
    }
    return Array.from(keys)
  }

  /** Number of writes not yet in storage. */
  get pendingCount(): number {
    return this.pending.size
  }

  flush(): void {
    this.scheduled = false
    if (this.pending.size === 0) return
    const batch = Array.from(this.pending)
    this.pending.clear()
    for (const [key, value] of batch) {
      if (value === null) this.inner.remove(key)
      else this.inner.set(key, value)
    }
  }

  /** Writes pending changes, then asks the inner store to drop removed values from its file. */
  compact(): void {
    this.flush()
    this.inner.compact?.()
  }

  private request(): void {
    if (this.scheduled) return
    this.scheduled = true
    this.scheduler.schedule(() => this.flush())
  }
}
