// Every label follows the system text size through the kit's Text (src/ui/Text.tsx). NitroUI's own Text draws fixed
// points, so one import of it anywhere else is a label that never grows (round 9 I1).
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { scaled, setUiTextScale, uiTextScale, UI_TEXT_SCALE } from '../textSize'

const SRC = join(import.meta.dir, '..', '..')
const relative = (from: string, path: string) => path.slice(from.length + 1)

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') sources(path, out)
    } else if (/\.tsx?$/.test(entry.name)) out.push(path)
  }
  return out
}

describe('system text size', () => {
  test("no label bypasses the kit's Text", () => {
    const offenders = sources(SRC).filter((path) => {
      if (relative(SRC, path) === join('ui', 'Text.tsx')) return false
      const imports = readFileSync(path, 'utf8').match(/import\s*\{[^}]*\}\s*from\s*'nitro-ui-renderer'/g) ?? []
      return imports.some((line) => /[{,]\s*Text\s*[,}]/.test(line))
    })
    expect(offenders.map((p) => relative(SRC, p))).toEqual([])
  })

  test('the scale follows the system within its range', () => {
    try {
      setUiTextScale(1.2)
      expect(uiTextScale()).toBe(1.2)
      setUiTextScale(3.1)
      expect(uiTextScale()).toBe(UI_TEXT_SCALE.max)
      setUiTextScale(0.5)
      expect(uiTextScale()).toBe(UI_TEXT_SCALE.min)
      setUiTextScale(Number.NaN)
      expect(uiTextScale()).toBe(1)
    } finally {
      setUiTextScale(1)
    }
    expect(scaled(44, 1)).toBe(44)
    expect(scaled(44, 1.5)).toBe(66)
  })
})
