// The appearance guard (docs/design/light-appearance.md section 5): colours live in src/theme and nowhere else, so
// both appearances stay complete and no screen can quietly assume black. Fails when, outside src/theme, the app's
// source (src/ui, src/screens, src/app, src/App.tsx, src/index.tsx; tests excluded):
// - writes a literal colour: a packed 0xRRGGBB / 0xRRGGBBAA number or a '#RRGGBB' string;
// - reads an appearance-specific token directly (`ref`, `colors`, `material` from the tokens, or `.dark` / `.light`
//   of them) instead of `useColors()` / `useMaterial()`;
// - forces an appearance (`setColorScheme` with anything but 'auto', which clears a forced one), which the app never
//   does;
// - uses a role-valued token (`dottedUnderline.color`, `wordMark.*.ink`, `chunkLine.*.ink`) without resolving it with
//   `c[…]`: NitroUI colour props accept strings too, so the typechecker would let the role name through.

import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { colors, material } from '../tokens'

const SRC = join(import.meta.dir, '..', '..')
const SCAN = ['ui', 'screens', 'app', 'App.tsx', 'index.tsx']

/** Files that may hold a colour-shaped number, and why. Keep this list short. */
const ALLOWED: Record<string, string> = {
  'ui/color.ts': 'colour arithmetic: channel masks (0xffffff00) and `transparent` (alpha 0, the same in both appearances)',
}

function files(path: string, out: string[] = []): string[] {
  for (const entry of readdirSync(join(SRC, path), { withFileTypes: true })) {
    const rel = path === '' ? entry.name : join(path, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__' && (path !== '' || SCAN.includes(entry.name))) files(rel, out)
    } else if (/\.(ts|tsx)$/.test(entry.name) && (path !== '' || SCAN.includes(entry.name))) {
      out.push(rel)
    }
  }
  return out
}

/** Source without comments, so a comment may still say "0xffffff" or "#000000". */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

interface Hit {
  file: string
  line: number
  rule: string
  text: string
}

function scan(): Hit[] {
  const hits: Hit[] = []
  for (const file of files('')) {
    const rel = file
    const lines = code(readFileSync(join(SRC, file), 'utf8')).split('\n')
    lines.forEach((text, i) => {
      const hit = (rule: string) => hits.push({ file: rel, line: i + 1, rule, text: text.trim().slice(0, 120) })
      if (ALLOWED[rel] === undefined && /\b0x[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b/.test(text)) hit('literal colour number')
      if (/['"`]#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?['"`]/.test(text)) hit('literal colour string')
      if (/\b(?:colors|material|ref)\.(?:dark|light)\b/.test(text)) hit('appearance-specific token read directly')
      if (/setColorScheme\s*\(/.test(text) && !/setColorScheme\(\s*'auto'\s*\)/.test(text)) hit('forces an appearance')
      // Tokens whose colour is a role name: a colour prop also accepts strings, so only `c[role]` may read them.
      if (/(?<!\[)\b(?:dottedUnderline\.color|wordMark\.\w+\.ink|chunkLine\.\w+\.ink)\b(?!\])/.test(text) || /\{[^}]*\bcolor\b[^}]*\}\s*=\s*dottedUnderline\b/.test(text)) hit('role-valued token used as a colour (resolve it: c[role])')
    })
    // Imports of the raw per-appearance tables from the tokens module.
    const source = readFileSync(join(SRC, file), 'utf8')
    for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*theme\/tokens'/g)) {
      const names = m[1]!.split(',').map((n) => n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!)
      for (const name of names) {
        if (name === 'ref' || name === 'colors' || name === 'material' || name === 'color') {
          hits.push({ file: rel, line: source.slice(0, m.index).split('\n').length, rule: `imports \`${name}\` from the tokens (use useColors() / useMaterial())`, text: m[0].slice(0, 120) })
        }
      }
    }
  }
  return hits
}

describe('appearance guard', () => {
  test('no literal colour, direct appearance token or forced appearance outside src/theme', () => {
    const hits = scan()
    if (hits.length > 0) console.error(hits.map((h) => `${h.file}:${h.line} ${h.rule}: ${h.text}`).join('\n'))
    expect(hits).toEqual([])
  })

  test('the guard catches what it is for (self-check on sample lines)', () => {
    const sample = ['background: 0x000000ff', "color: '#FFFFFF'", 'const m = material.dark.control', "Appearance.setColorScheme('dark')"]
    const rules = [/\b0x[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b/, /['"`]#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?['"`]/, /\b(?:colors|material|ref)\.(?:dark|light)\b/, /setColorScheme\s*\(/]
    sample.forEach((line, i) => expect(rules[i]!.test(line)).toBe(true))
    expect(rules[0]!.test('size.s16 + 0x10')).toBe(false)
  })
})

/** WCAG 2 relative luminance contrast of two opaque 0xRRGGBBAA colours. */
function contrast(a: number, b: number): number {
  const lum = (c: number) => {
    const ch = [24, 16, 8].map((s) => ((c >>> s) & 0xff) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe('both appearances are complete and legible (light-appearance.md section 9)', () => {
  test('dark and light carry exactly the same roles and material kinds', () => {
    expect(Object.keys(colors.light).sort()).toEqual(Object.keys(colors.dark).sort())
    expect(Object.keys(material.light).sort()).toEqual(Object.keys(material.dark).sort())
  })

  // [foreground, background, minimum] by role, from section 9's table.
  const PAIRS: [string, string, number][] = [
    ['ink', 'page', 4.5],
    ['ink', 'raised', 4.5],
    ['ink', 'raisedHigh', 4.5],
    ['inkSecondary', 'page', 4.5],
    ['inkSecondary', 'raised', 4.5],
    ['inkSecondary', 'raisedHigh', 4.5],
    ['inkTranslation', 'page', 4.5],
    ['inkTranslation', 'raised', 4.5],
    ['inkTertiary', 'page', 4.5],
    ['inkTertiary', 'raised', 4.5],
    ['inkTertiary', 'raisedHigh', 4.5],
    ['inkQuiet', 'page', 4.5],
    ['inkQuiet', 'raised', 3],
    ['outline', 'page', 3],
    ['outline', 'raised', 3],
    ['onPrimary', 'primary', 4.5],
    ['primary', 'page', 3],
    ['accent', 'page', 4.5],
    ['error', 'page', 4.5],
    ['error', 'raised', 4.5],
    ['onPrimary', 'error', 4.5],
  ]
  for (const scheme of ['dark', 'light'] as const) {
    test(`${scheme}: every pair with a minimum meets it`, () => {
      const c = colors[scheme] as Record<string, number>
      const failing = PAIRS.filter(([fg, bg, min]) => contrast(c[fg]!, c[bg]!) < min).map(([fg, bg, min]) => `${fg} on ${bg}: ${contrast(c[fg]!, c[bg]!).toFixed(2)} < ${min}`)
      expect(failing).toEqual([])
    })
  }

  test('the light values are the design\'s (section 1)', () => {
    const hex = (n: number) => `#${(n >>> 8).toString(16).padStart(6, '0').toUpperCase()}`
    const l = colors.light
    expect([l.page, l.ink, l.inkSecondary, l.inkTranslation, l.inkTertiary, l.inkQuiet, l.inkDisabled].map(hex)).toEqual(['#FFFFFF', '#000000', '#474747', '#5A5A5A', '#666666', '#737373', '#8B8B8B'])
    expect([l.raised, l.raisedHigh, l.track, l.primary, l.onPrimary, l.accent, l.error].map(hex)).toEqual(['#EFEFEF', '#E9E9E9', '#D6D6D6', '#000000', '#FFFFFF', '#9D5D03', '#C5372F'])
    // The material's tint is the scheme's raised tones, so the solid fallback is the same colour.
    expect(material.light.surface.tint).toBe(l.raised)
    expect(material.light.sheet.tint).toBe(l.raised)
    expect(material.light.control.tint).toBe(l.raisedHigh)
    expect(material.dark.surface.tint).toBe(colors.dark.raised)
    expect(material.dark.control.tint).toBe(colors.dark.raisedHigh)
  })
})
