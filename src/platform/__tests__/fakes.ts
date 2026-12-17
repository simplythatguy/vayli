import type { LifecycleEvent, PlatformSubscription, PlaybackEnd, PlaybackProgress, PlaybackStart, SessionUse, SpeechLanguage } from 'app-platform'
import type { NativeAppEvents } from '../appEvents'
import type { NativeSoundPlayer } from '../speechPlayer'

function listeners<E>() {
  const set = new Set<(event: E) => void>()
  return {
    add(listener: (event: E) => void): PlatformSubscription {
      set.add(listener)
      return { remove: () => set.delete(listener) }
    },
    emit(event: E) {
      for (const listener of [...set]) listener(event)
    },
    get size() {
      return set.size
    },
  }
}

export interface FakeSoundPlayer extends NativeSoundPlayer {
  readonly calls: { method: 'playFile' | 'speak' | 'stop'; arg?: string; rate?: number; language?: SpeechLanguage; session?: SessionUse }[]
  /** Throws on the next play. */
  failNext: Error | undefined
  finish(id: number, completed?: boolean): void
  /** The voice turned out to be missing after the play began (Android's engine finds out late). */
  finishUnplayable(id: number): void
  tick(progress: PlaybackProgress): void
  readonly lastId: number
}

/** Behaves like the native player: each play replaces the last (which then reports completed: false). */
export function fakeSoundPlayer(durationMs = 1000): FakeSoundPlayer {
  const finished = listeners<PlaybackEnd>()
  const progress = listeners<PlaybackProgress>()
  let lastId = 0
  let current = 0
  const begin = (estimated: boolean, rate: number): PlaybackStart => {
    if (fake.failNext !== undefined) {
      const error = fake.failNext
      fake.failNext = undefined
      throw error
    }
    if (current !== 0) finished.emit({ id: current, completed: false, unplayable: false })
    lastId += 1
    current = lastId
    return { id: lastId, durationMs: durationMs / rate, estimated }
  }
  const fake: FakeSoundPlayer = {
    calls: [],
    failNext: undefined,
    get lastId() {
      return lastId
    },
    playFile(path, rate, session) {
      fake.calls.push({ method: 'playFile', arg: path, rate, session })
      return begin(false, rate)
    },
    speak(text, language, rate, session) {
      fake.calls.push({ method: 'speak', arg: text, rate, language, session })
      return begin(true, rate)
    },
    stop() {
      fake.calls.push({ method: 'stop' })
      if (current !== 0) {
        const id = current
        current = 0
        finished.emit({ id, completed: false, unplayable: false })
      }
    },
    getProgress: () => ({ id: current, positionMs: 0, durationMs }),
    addOnFinishedListener: (listener) => finished.add(listener),
    addOnProgressListener: (listener) => progress.add(listener),
    finish(id, completed = true) {
      if (current === id) current = 0
      finished.emit({ id, completed, unplayable: false })
    },
    finishUnplayable(id) {
      if (current === id) current = 0
      finished.emit({ id, completed: false, unplayable: true })
    },
    tick: (event) => progress.emit(event),
  }
  return fake
}

export interface FakeAppEvents extends NativeAppEvents {
  send(event: LifecycleEvent): void
  setScale(scale: number): void
}

export function fakeAppEvents(scale = 1): FakeAppEvents {
  const lifecycle = listeners<LifecycleEvent>()
  const scales = listeners<number>()
  let current = scale
  return {
    isActive: true,
    addOnLifecycleListener: (listener) => lifecycle.add(listener),
    getTextScale: () => current,
    addOnTextScaleListener: (listener) => scales.add(listener),
    send: (event) => lifecycle.emit(event),
    setScale: (next) => {
      current = next
      scales.emit(next)
    },
  }
}
