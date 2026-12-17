// The motion language's rules that can be checked without a device (docs/MOTION.md).

import { describe, expect, test } from 'bun:test'
import { choreo, ease, motion, press, type ChoreoName } from '../../theme/tokens'
import { countAt, curveAt, entranceOf, reducedStep, stepOf, timeToLegible } from '../motion/timing'
import { LAB_PARAGRAPH, LAB_TURNS, TurnStream } from '../labStream'

describe('motion tokens', () => {
  test('no curve overshoots: every Bézier stays within 0–1 and never runs backwards', () => {
    for (const [name, [, y1, , y2]] of Object.entries(ease)) {
      expect([name, y1 >= 0 && y1 <= 1 && y2 >= 0 && y2 <= 1]).toEqual([name, true])
      let previous = 0
      for (let x = 0; x <= 1; x += 0.01) {
        const y = curveAt(name as keyof typeof ease, x)
        expect(y).toBeGreaterThanOrEqual(previous - 1e-9)
        expect(y).toBeLessThanOrEqual(1 + 1e-9)
        previous = y
      }
    }
  })

  test('every spring is critically damped (no bounce anywhere)', () => {
    for (const value of Object.values(motion)) {
      if (typeof value === 'object' && 'dampingRatio' in value) expect(value.dampingRatio).toBe(1)
    }
  })

  test('caption text is legible within 50 ms of arriving, and resolves fully within 200 ms', () => {
    expect(timeToLegible('caption')).toBeLessThanOrEqual(0.05)
    expect(timeToLegible('translation')).toBeLessThanOrEqual(0.05)
    expect(choreo.caption.duration).toBeLessThanOrEqual(0.2)
    expect(choreo.caption.delay ?? 0).toBe(0)
    // Words never move: no translation or scale on live text.
    for (const name of ['caption', 'translation', 'revise'] as ChoreoName[]) {
      const look = choreo[name].look
      expect([look.translateX, look.translateY, look.scale]).toEqual([undefined, undefined, undefined])
    }
  })

  // Owner, 2026-12-07: "text overlaps each other, has weird powerpoint zoom effect". The one arrival gesture is
  // the blur resolve in place; nothing scales and nothing moves. The transcript's rescale at a pause is the one
  // documented re-layout, and it too is out of focus → re-laid out unseen → in focus, with no transform.
  test('no step scales or moves anything', () => {
    for (const [name, step] of Object.entries(choreo)) {
      const look = step.look as { scale?: number; translateX?: number; translateY?: number }
      expect([name, look.scale ?? 1, look.translateX ?? 0, look.translateY ?? 0]).toEqual([name, 1, 0, 0])
    }
  })

  test('press feedback never scales', () => {
    expect(press.scale).toBe(1)
    expect(motion.pressScale).toBe(1)
  })

  test('no cascades: nothing staggers its siblings', () => {
    for (const [name, step] of Object.entries(choreo)) {
      // Pitch lines and tone traces draw in time order (the direction the voice moved), not as a cascade of arrivals.
      if (name === 'pitch' || name === 'trace') continue
      expect([name, step.stagger ?? 0]).toEqual([name, 0])
    }
  })

  test('replacements are strictly out then in: the incoming step waits for the outgoing one to finish', () => {
    const pairs: [ChoreoName, ChoreoName][] = [
      ['leave', 'answer'], // a review card's front going, then its answer
    ]
    for (const [out, arrive] of pairs) expect(choreo[arrive].delay ?? 0).toBeGreaterThanOrEqual(choreo[out].duration)
    // A review card advancing waits once: the screen mounts the next card only when `recede` has finished
    // (ReviewSessionScreen `onGrade`), so the next card starts resolving as the answered one is gone. A delay on
    // `advance` as well left the screen empty for that long again (0.36-0.39 s in Release, docs/MOTION.md).
    expect(choreo.advance.delay ?? 0).toBe(0)
    // Steps that take something away end fully invisible, so nothing is left behind the new content.
    for (const name of ['leave', 'swapOut', 'peekOut', 'recede', 'menuLeave', 'sheetLeave', 'aidLeave'] as ChoreoName[]) {
      expect([name, choreo[name].look.opacity]).toEqual([name, 0])
    }
  })
})

describe('kit sources', () => {
  // A guard over the kit's own code: no component calls a scale or translation transform for motion. The Switch
  // handle's size is its state (13.12), not an entrance, and is the one exception.
  test('no scale or translation is set or animated anywhere in the kit', async () => {
    const { readdirSync, readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const root = join(import.meta.dir, '..')
    const files: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__') walk(join(dir, entry.name))
        } else if (/\.tsx?$/.test(entry.name) && !['Gallery.tsx', 'MotionLab.tsx', 'Switch.tsx', 'chunkAdvance.ts'].includes(entry.name)) {
          files.push(join(dir, entry.name))
        }
      }
    }
    walk(root)
    const offenders: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      if (/setScale\(|setTranslation\(|translate[XY]\s*:|scale\s*:\s*0\.\d/.test(text)) offenders.push(file.slice(root.length))
    }
    expect(offenders).toEqual([])
  })

  test('the one named exception: chunkAdvance moves the whole column up, only upward, 280 ms on glide', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const text = readFileSync(join(import.meta.dir, '..', 'motion', 'chunkAdvance.ts'), 'utf8')
    // put back down by the jump, then to rest; nothing else changes (no blur, no dimming)
    expect(text.match(/translateY/g)?.length).toBe(2)
    expect(text.match(/translateY: 0/g)?.length).toBe(1)
    expect(text).not.toMatch(/blur|opacity/)
    expect(text).toContain('dy <= 0')
    expect(stepOf('chunkAdvance').duration).toBe(0.28)
    expect(stepOf('chunkAdvance').ease).toBe('glide')
  })
})

describe('Reduce Motion', () => {
  test('live text, drawn lines and counting become instant', () => {
    for (const name of ['caption', 'translation', 'revise', 'pitch', 'underline', 'trace', 'count'] as ChoreoName[]) {
      expect(reducedStep(name)).toBeNull()
      expect(entranceOf(name, 0, 0, true)).toBeUndefined()
    }
  })

  test('everything else keeps its meaning as an opacity change of at most 200 ms, with no blur or movement', () => {
    for (const name of Object.keys(choreo) as ChoreoName[]) {
      const s = reducedStep(name)
      if (s === null) continue
      expect(s.duration).toBeLessThanOrEqual(0.2)
      expect(Object.keys(s.look).every((k) => k === 'opacity')).toBe(true)
    }
  })
})

describe('count and stream', () => {
  test('counting ends on the exact value and never passes it', () => {
    let previous = 0
    for (let x = 0; x <= 1.0001; x += 0.05) {
      const n = countAt(0, 14, x)
      expect(n).toBeGreaterThanOrEqual(previous)
      expect(n).toBeLessThanOrEqual(14)
      previous = n
    }
    expect(countAt(0, 14, 1)).toBe(14)
  })

  test('the lab stream keeps earlier word objects when a later word arrives (the hot path relies on it)', () => {
    for (const turn of [...LAB_TURNS, LAB_PARAGRAPH]) {
      const stream = new TurnStream('t', turn, 0)
      let previous = stream.line().words
      while (!stream.done) {
        stream.step()
        const words = stream.line().words
        // Words two or more behind the newest are final and, once final, never replaced.
        for (let i = 0; i < previous.length - 3; i++) {
          if (!previous[i]!.isPartial) expect(words[i]).toBe(previous[i]!)
        }
        previous = words
      }
      expect(stream.line().words.every((w) => !w.isPartial)).toBe(true)
      expect(stream.line().endedAt).toBeDefined()
    }
  })
})

describe('moving between screens (the nitro-ui-navigation patch)', () => {
  // The native stack's transition lives in Swift (patches/nitro-ui-navigation@0.4.0.patch, ResolveTransition): the
  // screen on top leaves as `leave`, the next resolves as `screenContent`, a cancelled back swipe returns as `swapIn`.
  test('the patch is installed on install, its steps are the motion tokens, and nothing in it slides or scales', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const repo = join(import.meta.dir, '..', '..', '..')
    const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { patchedDependencies?: Record<string, string> }
    const patchPath = pkg.patchedDependencies?.['nitro-ui-navigation@0.4.0']
    expect(patchPath).toBe('patches/nitro-ui-navigation@0.4.0.patch')
    const patch = readFileSync(join(repo, patchPath!), 'utf8')
    const block = patch.slice(patch.indexOf('TING-TOKENS-BEGIN'), patch.indexOf('TING-TOKENS-END'))
    const steps = new Map<string, { blur: number; duration: number; curve: number[] }>()
    for (const m of block.matchAll(/static let (\w+) = Step\(blur: ([\d.]+), duration: ([\d.]+), curve: \(([^)]*)\)\)/g)) {
      steps.set(m[1]!, { blur: Number(m[2]), duration: Number(m[3]), curve: m[4]!.split(',').map(Number) })
    }
    const expectStep = (swift: string, name: ChoreoName) => {
      const token = stepOf(name)
      expect([swift, steps.get(swift)]).toEqual([swift, { blur: token.look.blur!, duration: token.duration, curve: [...ease[token.ease]] }])
      expect(token.look.opacity).toBe(0)
    }
    expectStep('leave', 'leave')
    expectStep('arrive', 'screenContent')
    expectStep('stay', 'swapIn')
    const added = patch.split('\n').filter((line) => line.startsWith('+')).join('\n')
    expect(added).not.toMatch(/\.transform\b|CGAffineTransform|CATransform3D|"transform|"position|frame\.origin|\.center\s*=/)
  })

  // Android's screen changes run through the renderer's fragment (patches/nitro-ui-renderer@0.4.0.patch, ResolveStep):
  // the same two steps, the screen going away as `leave` and the next resolving as `screenContent`.
  test('the Android patch is installed, its steps are the same motion tokens, and nothing in it slides or scales', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const repo = join(import.meta.dir, '..', '..', '..')
    const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { patchedDependencies?: Record<string, string> }
    const patchPath = pkg.patchedDependencies?.['nitro-ui-renderer@0.4.0']
    expect(patchPath).toBe('patches/nitro-ui-renderer@0.4.0.patch')
    const patch = readFileSync(join(repo, patchPath!), 'utf8')
    const block = patch.slice(patch.indexOf('TING-TOKENS-BEGIN'), patch.indexOf('TING-TOKENS-END'))
    const steps = new Map<string, { blur: number; duration: number; curve: number[] }>()
    for (const m of block.matchAll(/val (\w+) = Step\(blur = ([\d.]+)f, duration = (\d+), curve = floatArrayOf\(([^)]*)\)\)/g)) {
      const curve = m[4]!.split(',').map((n) => Number(n.trim().replace(/f$/, '')))
      steps.set(m[1]!, { blur: Number(m[2]), duration: Number(m[3]) / 1000, curve })
    }
    const expectStep = (kotlin: string, name: ChoreoName) => {
      const token = stepOf(name)
      expect([kotlin, steps.get(kotlin)]).toEqual([kotlin, { blur: token.look.blur!, duration: token.duration, curve: [...ease[token.ease]] }])
      expect(token.look.opacity).toBe(0)
    }
    expectStep('leave', 'leave')
    expectStep('arrive', 'screenContent')
    const kotlin = patch.slice(patch.indexOf('NitroFragment.kt'))
    const added = kotlin.split('\n').filter((line) => line.startsWith('+')).join('\n')
    expect(added).not.toMatch(/translation[XYZ]|scale[XY]|\.x\s*=|\.y\s*=/)
  })
})
