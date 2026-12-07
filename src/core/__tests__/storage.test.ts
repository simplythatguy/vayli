import { describe, expect, test } from 'bun:test'
import type { MMKV } from 'nitro-mmkv'
import { WriteBehindStorage, createMemoryStorage, createMmkvStorage, type MmkvLike } from '../index'

// nitro-mmkv's MMKV must satisfy the adapter's interface (checked by `bun run typecheck`).
const mmkvFits = (mmkv: MMKV): MmkvLike => mmkv

describe('storage', () => {
  test('the MMKV adapter maps calls one to one', () => {
    const values = new Map<string, string>()
    const fake: MmkvLike = {
      set: (key, value) => values.set(key, String(value)),
      getString: (key) => values.get(key),
      remove: (key) => values.delete(key),
      getAllKeys: () => Array.from(values.keys()),
    }
    const storage = createMmkvStorage(fake)
    storage.set('a/1', 'x')
    storage.set('b/1', 'y')
    expect(storage.getString('a/1')).toBe('x')
    expect(storage.keys('a/')).toEqual(['a/1'])
    storage.remove('a/1')
    expect(storage.getString('a/1')).toBeUndefined()
    expect(typeof mmkvFits).toBe('function')
  })

  test('write-behind batches writes into one scheduled flush and reads its own writes', () => {
    const inner = createMemoryStorage([['old', '1']])
    const tasks: (() => void)[] = []
    const storage = new WriteBehindStorage(inner, { schedule: (task) => tasks.push(task) })
    storage.set('a', '1')
    storage.set('b', '2')
    storage.remove('old')
    expect(tasks.length).toBe(1)
    expect(inner.map.has('a')).toBe(false)
    expect(storage.getString('a')).toBe('1')
    expect(storage.getString('old')).toBeUndefined()
    expect(storage.keys('').sort()).toEqual(['a', 'b'])
    tasks[0]!()
    expect(Array.from(inner.map.entries()).sort()).toEqual([
      ['a', '1'],
      ['b', '2'],
    ])
    expect(storage.pendingCount).toBe(0)
  })
})
