import { describe, expect, test } from 'bun:test'
import { createPlatformAudioCache, toArrayBuffer, type NativeFiles } from '../audioCache'
import { createPlatformClipFiles } from '../clipFiles'

function fakeFiles() {
  const disk = new Map<string, number>()
  const calls: string[][] = []
  const files: NativeFiles = {
    cachedClipPath: (key) => (disk.has(`/c/${key}`) ? `/c/${key}` : undefined),
    writeCachedClip: async (key, bytes) => {
      disk.set(`/c/${key}`, bytes.byteLength)
      return `/c/${key}`
    },
    removeCachedClip: async (key) => disk.delete(`/c/${key}`),
    cachedClipsSize: async () => [...disk.values()].reduce((a, b) => a + b, 0),
    clearCachedClips: async () => disk.clear(),
    sizeOfFiles: async (paths) => {
      calls.push(paths)
      return paths.reduce((sum, path) => sum + (disk.get(path) ?? 0), 0)
    },
    removeFiles: async (paths) => {
      calls.push(paths)
      return paths.filter((path) => disk.delete(path)).length
    },
    recordedClipsSize: async () => 7,
  }
  return { disk, calls, files }
}

describe('audio cache', () => {
  test('writes the bytes of a view, not its whole buffer', () => {
    const whole = new Uint8Array([1, 2, 3, 4, 5])
    expect(toArrayBuffer(whole)).toBe(whole.buffer)
    expect(toArrayBuffer(whole.subarray(1, 3)).byteLength).toBe(2)
  })

  test('put then get returns the path; remove and size', async () => {
    const { files } = fakeFiles()
    const cache = createPlatformAudioCache(files)
    expect(cache.get('a.wav')).toBeUndefined()
    expect(await cache.put('a.wav', new Uint8Array(10).subarray(2))).toBe('/c/a.wav')
    expect(cache.get('a.wav')).toBe('/c/a.wav')
    expect(await cache.size()).toBe(8)
    expect(await cache.remove('a.wav')).toBe(true)
    expect(cache.get('a.wav')).toBeUndefined()
  })
})

describe('clip files', () => {
  test('sizes and deletes only real paths', async () => {
    const { disk, calls, files } = fakeFiles()
    disk.set('/clips/a.wav', 100)
    disk.set('/clips/b.wav', 50)
    const clips = createPlatformClipFiles(files)
    expect(await clips.sizeOf(['', '/clips/a.wav', '/clips/b.wav'])).toBe(150)
    expect(await clips.sizeOf(['', ''])).toBe(0)
    await clips.remove(['/clips/a.wav', ''])
    expect(disk.has('/clips/a.wav')).toBe(false)
    expect(calls.every((paths) => !paths.includes(''))).toBe(true)
    expect(await clips.recordedTotal()).toBe(7)
  })

  test('an unreadable size reads as unknown', async () => {
    const { files } = fakeFiles()
    const clips = createPlatformClipFiles({ ...files, sizeOfFiles: () => Promise.reject(new Error('io')) })
    expect(await clips.sizeOf(['/x.wav'])).toBeNull()
  })
})
