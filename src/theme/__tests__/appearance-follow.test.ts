import { describe, expect, test } from 'bun:test'
import { APPEARANCE_SETTLE_MS, currentScheme, followSystemAppearance, setScheme, type AppearanceSource } from '../scheme'

function fakeSystem(initial: 'light' | 'dark') {
  let scheme = initial
  const listeners = new Set<(s: 'light' | 'dark') => void>()
  const source: AppearanceSource = {
    getColorScheme: () => scheme,
    addOnColorSchemeChangedListener: (fn) => {
      listeners.add(fn)
      return { remove: () => listeners.delete(fn) }
    },
  }
  return {
    source,
    report(next: 'light' | 'dark') {
      scheme = next
      for (const fn of listeners) fn(next)
    },
  }
}

function fakeClock() {
  let t = 0
  const timers: { at: number; fn: () => void; dead: boolean }[] = []
  return {
    later(fn: () => void, ms: number) {
      const timer = { at: t + ms, fn, dead: false }
      timers.push(timer)
      return () => {
        timer.dead = true
      }
    },
    advance(ms: number) {
      t += ms
      for (const timer of timers) if (!timer.dead && timer.at <= t) {
        timer.dead = true
        timer.fn()
      }
    },
  }
}

describe('following the system appearance', () => {
  test('a light report reversed within the settle time changes nothing and cross-fades nothing (the launch flash)', () => {
    setScheme('dark')
    const system = fakeSystem('dark')
    const clock = fakeClock()
    const fades: string[] = []
    const follow = followSystemAppearance(system.source, (next) => fades.push(next), clock)
    system.report('light')
    clock.advance(80)
    system.report('dark')
    clock.advance(APPEARANCE_SETTLE_MS)
    expect(currentScheme()).toBe('dark')
    expect(fades).toEqual([])
    follow.stop()
  })

  test('a change that holds is followed once, with one cross-fade', () => {
    setScheme('dark')
    const system = fakeSystem('dark')
    const clock = fakeClock()
    const fades: string[] = []
    const follow = followSystemAppearance(system.source, (next) => fades.push(next), clock)
    system.report('light')
    expect(currentScheme()).toBe('dark')
    clock.advance(APPEARANCE_SETTLE_MS)
    expect(currentScheme()).toBe('light')
    expect(fades).toEqual(['light'])
    follow.stop()
    setScheme('dark')
  })
})
