// What the screen reader is told on the Settings pages: a row with a value reads "title, value" (Latency's measured
// numbers were read by title only), a row that acts for its switch is the one stop for it (TalkBack read the row and
// the switch inside it as two), and a row whose control is the thing to use leaves that control reachable.

import '../../learn/__tests__/nativeHarness'
import { useDevGlobals } from '../../learn/__tests__/nativeHarness'
import { beforeAll, describe, expect, test } from 'bun:test'
import { createElement, type ComponentType } from 'react'
import { makeRenderer, type Host } from '../../history/__tests__/render'

useDevGlobals()

const settle = () => new Promise<void>((resolve) => setTimeout(() => resolve(), 250))

let routes: Record<string, ComponentType<any>> = {}

beforeAll(async () => {
  routes = Object.fromEntries((await import('../routes')).settingsRoutes.map((r) => [r.name, r.component]))
})

async function mount(name: string, devState = 'populated') {
  const r = makeRenderer()
  r.render(createElement(routes[name]!, { route: { params: { devState } } }))
  await settle()
  r.render(createElement(routes[name]!, { route: { params: { devState } } }))
  expect(r.errors).toEqual([])
  return r.root
}

/** Every host the screen reader reaches as one element, in tree order (nothing under a hidden or element host). */
function elements(host: Host, out: Host[] = []): Host[] {
  if (host.props.accessibilityElementsHidden === true) return out
  if (host.props.accessible === true) {
    out.push(host)
    return out
  }
  for (const child of host.children) elements(child, out)
  return out
}

/**
 * TalkBack's stops: an element inside another element is still a stop of its own there (a control inside a row), so
 * only a hidden subtree is left out.
 */
function talkBackStops(host: Host, out: Host[] = []): Host[] {
  if (host.props.accessibilityElementsHidden === true) return out
  if (host.props.accessible === true) out.push(host)
  for (const child of host.children) talkBackStops(child, out)
  return out
}

/** What the screen reader says for an element: its label, then its value. */
const spoken = (h: Host) => [h.props.accessibilityLabel, h.props.accessibilityValue].filter((v) => v !== undefined).join(', ')

describe('Settings rows for the screen reader', () => {
  test('Latency: every measured row reads its title and its value', async () => {
    const said = elements(await mount('SettingsLatency')).map(spoken)
    for (const row of ['Slowest 5%, 1.04 s', 'Microphone to Google, 0.11 s', 'Gaps in the audio, 0.4 per min']) expect(said).toContain(row)
    // Every row below the big number: no title is read without its value.
    const rows = said.filter((s) => !s.startsWith('Back') && !s.startsWith('Latency'))
    expect(rows.length).toBeGreaterThanOrEqual(6)
    for (const row of rows) expect([row, row.includes(', ')]).toEqual([row, true])
  })

  test('Settings and Output: each row with a value reads it', async () => {
    const main = elements(await mount('Settings')).map(spoken)
    expect(main).toContain('Spelling, Sound it out')
    expect(main.find((s) => s.startsWith('Latency'))).toMatch(/^Latency, [\d.]+ s behind$/)
    // Settings › Audio: each place is one stop that names its language and place; the microphones say what they do.
    const output = elements(await mount('SettingsOutput')).map(spoken)
    expect(output).toEqual([
      'Back', 'Audio', 'Automatic, on',
      'English, plays in your AirPod', 'English, plays from the iPhone', 'English, no sound',
      'Chinese, plays in the other AirPod', 'Chinese, plays from the iPhone', 'Chinese, no sound',
      'Listen with the iPhone', 'Listen with the AirPod',
    ])
    // Where each plays now is the selected one (the fixture route plays one AirPod each).
    const audio = elements(await mount('SettingsOutput'))
    const selected = audio.filter((h) => (h.props.accessibilityState as { selected?: boolean } | undefined)?.selected === true).map(spoken)
    expect(selected).toEqual(['English, plays in your AirPod', 'Chinese, plays in the other AirPod', 'Listen with the iPhone'])
  })

  test('Data and privacy: "Save audio clips" is one stop, the row, and the switch inside it is not a second one', async () => {
    const root = await mount('SettingsData')
    const stops = talkBackStops(root).filter((h) => String(h.props.accessibilityLabel).startsWith('Save audio clips'))
    expect(stops).toHaveLength(1)
    expect(stops[0]!.props.accessibilityRole).toBe('switch')
    expect(stops[0]!.props.gestureRecognizers).toBeDefined()
  })

  test('a row whose control is the thing to use is not one element: its control stays reachable', async () => {
    // A mode chosen by hand shows "Your ear" and its Left / Right choice.
    const said = elements(await mount('Settings', 'routeMono')).map(spoken)
    expect(said).not.toContain('Your ear')
    expect(said).toContain('Left')
    expect(said).toContain('Right')
  })
})
