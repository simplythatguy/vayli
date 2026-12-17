// What the screen reader is told on History and Settings › Data and privacy: each History row is one button whose
// label says what the row shows, the search field has a name, a search result reads as its sentences, and the
// "Save audio clips" row is a switch with its state. The element dumps in docs/design/built/a11y/ show the same on
// the simulator; these fail first when a row goes back to three separate texts.

import '../../learn/__tests__/nativeHarness'
import { useDevGlobals } from '../../learn/__tests__/nativeHarness'
import { beforeAll, describe, expect, test } from 'bun:test'
import { createElement, type ComponentType } from 'react'
import { makeRenderer, type Host } from './render'

useDevGlobals()

const settle = () => new Promise<void>((resolve) => setTimeout(() => resolve(), 250))

let routes: Record<string, ComponentType<any>> = {}

beforeAll(async () => {
  const history = (await import('../routes')).historyRoutes
  const settings = (await import('../../settings/routes')).settingsRoutes
  routes = Object.fromEntries([...history, ...settings].map((r) => [r.name, r.component]))
})

async function mount(name: string, params: Record<string, unknown>) {
  const r = makeRenderer()
  r.render(createElement(routes[name]!, { route: { params } }))
  await settle()
  r.render(createElement(routes[name]!, { route: { params } }))
  expect(r.errors).toEqual([])
  return r
}

/** Every host the screen reader treats as one element, in tree order. */
function elements(host: Host, out: Host[] = []): Host[] {
  if (host.props.accessible === true) out.push(host)
  for (const child of host.children) elements(child, out)
  return out
}

const byLabel = (root: Host, start: string) => elements(root).find((h) => String(h.props.accessibilityLabel).startsWith(start))

describe('History rows and search for the screen reader', () => {
  test('a conversation row is one button: what was said, who and how long, when; deleting is an action', async () => {
    const r = await mount('History', { devState: 'populated' })
    const row = byLabel(r.root, '冰箱里的牛奶是谁的？')
    expect(row?.props.accessibilityLabel).toBe('冰箱里的牛奶是谁的？, Speaker 2 and Lin, 8 min, 9:40 PM')
    expect(row?.props.accessibilityRole).toBe('button')
    expect((row?.props.accessibilityActions as { name: string }[]).map((a) => a.name)).toEqual(['Delete'])
  })

  test('the search field has a name, and a result reads as its sentences, not one word at a time', async () => {
    const r = await mount('History', { devState: 'search' })
    const field = byLabel(r.root, 'Search history')
    expect(field?.type).toBe('TextInput')
    expect(field?.props.accessibilityRole).toBe('search')
    const hit = byLabel(r.root, 'Today, 9:40 PM')
    expect(hit?.props.accessibilityLabel).toBe('Today, 9:40 PM. 冰箱里的牛奶是谁的？ Whose milk is in the fridge?')
    expect(hit?.props.accessibilityRole).toBe('button')
  })
})

describe('Settings › Data and privacy for the screen reader', () => {
  test('"Save audio clips" is a switch with its state, and activating the row toggles it', async () => {
    const r = await mount('SettingsData', { devState: 'populated' })
    const row = byLabel(r.root, 'Save audio clips')
    expect(row?.props.accessibilityRole).toBe('switch')
    const before = (row?.props.accessibilityState as { checked?: boolean }).checked
    expect(typeof before).toBe('boolean')
    // VoiceOver's double tap lands on the row's centre: the row's tap.
    const tap = (row?.props.gestureRecognizers as { onTap?: (r: unknown, v: unknown) => void }[]).find((g) => g.onTap !== undefined)
    tap!.onTap!({}, row)
    r.render(createElement(routes.SettingsData!, { route: { params: { devState: 'populated' } } }))
    const after = (byLabel(r.root, 'Save audio clips')?.props.accessibilityState as { checked?: boolean }).checked
    expect(after).toBe(!before)
  })
})
