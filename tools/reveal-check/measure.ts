// Measures how streaming text arrives in a screen recording of Live (docs/MOTION.md, "How text arrives"), so
// "smooth" is a number and not a judgement. Pixels only: it knows nothing about the app.
//
//   bun tools/reveal-check/measure.ts <video.mp4> [--from 10] [--to 30] [--fps 20] [--top 112] [--bottom 700]
//                                                [--json out.json]
//
// The video is scaled to 390 px wide (1 px = 1 pt on a 390-pt iPhone) and cropped to the transcript area between
// `--top` and `--bottom` (points), which should leave out the soft edges, the status bar and the controls.
//
// For every pair of adjacent frames it tracks each row of settled text (ink present and unchanged for the two frames
// before) and finds where that row is in the next frame:
// - stable: still there, unchanged;
// - moved: the same ink found `dy` points higher or lower (a layout shift);
// - changed: neither (text that was shown changed, or went away).
// When most of the text moves or changes at once, the pair is a column step (the between-chunk step, any variant);
// those pairs, 0.1 s before and 0.3 s after (the glide's sub-point tail), are excluded. Everything else that moved or changed is counted.
//
// Partly revealed words: for each frame, the frame 0.7 s later (no step in between) is the word's settled look. Words
// are blobs of ink split by blank columns. A word that is partly there must be partly there everywhere (a blur and
// opacity resolve); a word whose left part is in and right part is not (a front sweeping through letters) counts.
//
// Word cadence: between steps, the frame where each word first shows (15% of its settled ink) is its start; starts
// within 0.1 s of each other are one event (a whole line resolving, or a Chinese word's characters). The spread of
// the intervals between consecutive starts (pauses over 1.5 s left out) says how even the cadence is.

type Args = {
  video: string
  from: number
  to: number | undefined
  fps: number
  top: number
  bottom: number
  json: string | undefined
  threshold: number
  /** Rows above this (points) are in the top soft edge, where position sets their tone: left out of the row check. */
  edge: number
  /** A row's own ink may change at most this fraction per second (a slow recede passes; a 0.2 s tone step does not). */
  rowRate: number
  /** A dip (or flash) of the whole area's ink this deep, recovered within 0.6 s, counts. */
  dip: number
}

function parseArgs(argv: string[]): Args {
  const video = argv.find((a) => !a.startsWith('--') && !/^-?\d/.test(a))
  if (video === undefined) throw new Error('usage: measure.ts <video> [--from s] [--to s] [--fps n] [--top pt] [--bottom pt] [--json path]')
  const num = (name: string, fallback: number | undefined) => {
    const i = argv.indexOf(`--${name}`)
    return i >= 0 ? Number(argv[i + 1]) : fallback
  }
  const i = argv.indexOf('--json')
  return {
    video,
    from: num('from', 0)!,
    to: num('to', undefined),
    fps: num('fps', 20)!,
    top: num('top', 112)!,
    bottom: num('bottom', 700)!,
    json: i >= 0 ? argv[i + 1] : undefined,
    threshold: num('threshold', 48)!,
    edge: num('edge', 180)!,
    rowRate: num('row-rate', 1.0)!,
    dip: num('dip', 0.04)!,
  }
}

const W = 390

async function readFrames(args: Args): Promise<{ frames: Uint8Array[]; h: number }> {
  const h = args.bottom - args.top
  const vf = `fps=${args.fps},scale=${W}:-2:flags=area,crop=${W}:${h}:0:${args.top},format=gray`
  const cmd = ['ffmpeg', '-v', 'error', '-ss', String(args.from)]
  if (args.to !== undefined) cmd.push('-t', String(args.to - args.from))
  cmd.push('-i', args.video, '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'gray', '-')
  const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'inherit' })
  const buf = new Uint8Array(await new Response(proc.stdout).arrayBuffer())
  await proc.exited
  const size = W * h
  const frames: Uint8Array[] = []
  for (let off = 0; off + size <= buf.length; off += size) frames.push(buf.subarray(off, off + size))
  return { frames, h }
}

/** Ink: distance from the page colour (black in dark appearance, white in light). */
function inkOf(frames: Uint8Array[]): Uint8Array[] {
  // The page colour: the commonest value in the middle frame (the first can still be the home screen).
  const sample = frames[Math.floor(frames.length / 2)]!
  const hist = new Uint32Array(256)
  for (let i = 0; i < sample.length; i += 7) hist[sample[i]!]!++
  let bg = 0
  for (let v = 1; v < 256; v++) if (hist[v]! > hist[bg]!) bg = v
  return frames.map((f) => {
    const out = new Uint8Array(f.length)
    for (let i = 0; i < f.length; i++) out[i] = Math.abs(f[i]! - bg)
    return out
  })
}

function maskOf(ink: Uint8Array, t: number): Uint8Array {
  const m = new Uint8Array(ink.length)
  for (let i = 0; i < ink.length; i++) m[i] = ink[i]! > t ? 1 : 0
  return m
}

/** 3×3 dilation: a pixel counts as present if any neighbour has ink (anti-aliasing and rounding). */
function dilate(m: Uint8Array, h: number): Uint8Array {
  const out = new Uint8Array(m.length)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < W; x++) {
      if (!m[y * W + x]) continue
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx >= 0 && xx < W) out[yy * W + xx] = 1
        }
      }
    }
  }
  return out
}

interface Band {
  readonly y0: number
  readonly y1: number // exclusive
  readonly pixels: number[] // indices
}

/** Rows of ink: runs of rows with ink, joined across gaps of up to 2 rows. */
function bandsOf(m: Uint8Array, h: number, minPixels = 12): Band[] {
  const rowHas = new Uint16Array(h)
  for (let y = 0; y < h; y++) {
    let n = 0
    for (let x = 0; x < W; x++) n += m[y * W + x]!
    rowHas[y] = n
  }
  const bands: Band[] = []
  let y = 0
  while (y < h) {
    if (rowHas[y]! < 1) {
      y++
      continue
    }
    let end = y
    let gap = 0
    let yy = y
    while (yy < h && gap <= 2) {
      if (rowHas[yy]! > 0) {
        end = yy + 1
        gap = 0
      } else gap++
      yy++
    }
    const pixels: number[] = []
    for (let r = y; r < end; r++) for (let x = 0; x < W; x++) if (m[r * W + x]) pixels.push(r * W + x)
    if (pixels.length >= minPixels && end - y >= 3) bands.push({ y0: y, y1: end, pixels })
    y = end
  }
  return bands
}

function missing(pixels: readonly number[], next: Uint8Array, dy: number, h: number): number {
  let miss = 0
  const off = dy * W
  for (const p of pixels) {
    const q = p + off
    if (q < 0 || q >= W * h || !next[q]) miss++
  }
  return miss / pixels.length
}

type Verdict = { kind: 'stable' } | { kind: 'moved'; dy: number } | { kind: 'changed'; missing: number }

function judge(band: Band, nextDilated: Uint8Array, h: number): Verdict {
  const m0 = missing(band.pixels, nextDilated, 0, h)
  if (m0 <= 0.04) return { kind: 'stable' }
  let best = 0
  let bestMiss = m0
  for (let dy = -140; dy <= 140; dy++) {
    if (dy === 0) continue
    const m = missing(band.pixels, nextDilated, dy, h)
    if (m < bestMiss) {
      bestMiss = m
      best = dy
    }
  }
  // A row that really moved is mostly gone from its old place (a tone cross-fade leaves most of it there).
  if (best !== 0 && bestMiss <= 0.08 && (m0 >= 0.35 || Math.abs(best) <= 2)) return { kind: 'moved', dy: best }
  return { kind: 'changed', missing: m0 }
}

interface Event {
  readonly t: number
  readonly y: number
  readonly detail: string
}

function quantiles(xs: number[]): { n: number; p10: number; p50: number; p90: number; mean: number; sd: number; cv: number; min: number; max: number } {
  const s = [...xs].sort((a, b) => a - b)
  const q = (p: number) => (s.length === 0 ? NaN : s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]!)
  const mean = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length)
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, s.length))
  return { n: s.length, p10: q(0.1), p50: q(0.5), p90: q(0.9), mean, sd, cv: sd / mean, min: s[0] ?? NaN, max: s.at(-1) ?? NaN }
}

/** Word blobs on a band: columns with ink, split by blank runs of `gap` columns or more. */
function blobsOf(ink: Uint8Array, band: { y0: number; y1: number }, t: number): { x0: number; x1: number }[] {
  const col = new Float64Array(W)
  for (let y = band.y0; y < band.y1; y++) for (let x = 0; x < W; x++) if (ink[y * W + x]! > t) col[x] += 1
  const gap = Math.max(2, Math.round(0.14 * (band.y1 - band.y0)))
  const out: { x0: number; x1: number }[] = []
  let x = 0
  while (x < W) {
    if (col[x] === 0) {
      x++
      continue
    }
    let end = x + 1
    let blank = 0
    let xx = x + 1
    while (xx < W && blank < gap) {
      if (col[xx]! > 0) {
        end = xx + 1
        blank = 0
      } else blank++
      xx++
    }
    if (end - x >= 3) out.push({ x0: x, x1: end })
    x = end
  }
  return out
}

function columnInk(ink: Uint8Array, band: { y0: number; y1: number }, x0: number, x1: number): Float64Array {
  const out = new Float64Array(x1 - x0)
  for (let y = band.y0; y < band.y1; y++) for (let x = x0; x < x1; x++) out[x - x0] += ink[y * W + x]!
  return out
}


const dilatedCache = new WeakMap<Uint8Array, Uint8Array>()
function dilatedOf(ink: Uint8Array, h: number, t: number): Uint8Array {
  let d = dilatedCache.get(ink)
  if (d === undefined) {
    d = dilate(maskOf(ink, t), h)
    dilatedCache.set(ink, d)
  }
  return d
}

/** p75 of the ink of `pixels` (shifted by `dy` rows), each taken as the brightest of its 3×3 neighbourhood. */
function rowInk(ink: Uint8Array, pixels: readonly number[], dy: number, h: number): number {
  const vals: number[] = []
  const off = dy * W
  for (const p of pixels) {
    const q = p + off
    if (q < 0 || q >= W * h) continue
    const y = Math.floor(q / W)
    const x = q - y * W
    let m = 0
    for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) {
        const v = ink[yy * W + xx]!
        if (v > m) m = v
      }
    }
    vals.push(m)
  }
  if (vals.length === 0) return 0
  vals.sort((a, b) => a - b)
  return vals[Math.floor(vals.length * 0.75)]!
}

interface Luminance {
  /** Mean ink (distance from the page colour) of the whole area, per frame. */
  readonly area: number[]
  /** A row's own ink stepping faster than `rowRate` (a tone change, a row redrawn, a re-blur), not a word arriving. */
  readonly rowSteps: Event[]
  /** The whole area dipping (or flashing) and recovering within 0.6 s. */
  readonly areaDips: Event[]
  /** Of the row steps, those in a column step's window (they coincide with the step). */
  readonly rowStepsAtColumnStep: number
}

/**
 * How bright the transcript is, frame by frame (owner, 2026-12-07: "the black flash after every block is weird … feels
 * laggy"). Ink is the distance from the page colour, so a darkening in the dark appearance and a whitening in the light
 * one are the same number. Per row: the settled ink of each row at frame t, followed into t + 1 (by its move when the
 * column steps), its p75 compared; new ink (a word resolving next to it) is not part of the row yet and does not count.
 */
function luminance(
  args: Args,
  ink: Uint8Array[],
  h: number,
  pairs: readonly { verdicts: readonly { band: Band; v: Verdict }[] }[],
  inStep: readonly boolean[],
  stillBands: (t: number) => Band[],
): Luminance {
  const n = ink.length
  const dt = 1 / args.fps
  const edgeRows = Math.max(0, args.edge - args.top)
  // How bright the text is (not how much of it there is): p75 of the ink of every text pixel below the top soft edge.
  // A row arriving or gliding away under the edge barely moves it; the whole column dimming or flashing does.
  const textPixels: number[] = []
  const area = ink.map((f) => {
    const hist = new Uint32Array(256)
    let count = 0
    for (let i = edgeRows * W; i < f.length; i++) {
      const v = f[i]!
      if (v > args.threshold) {
        hist[v]!++
        count++
      }
    }
    textPixels.push(count)
    if (count < 1500) return 0 // a few words on an empty page: one resolving word is most of it
    let seen = 0
    for (let v = 0; v < 256; v++) {
      seen += hist[v]!
      if (seen >= count * 0.75) return v
    }
    return 255
  })
  const rowSteps: Event[] = []
  let rowStepsAtColumnStep = 0
  let open: { y: number; dy: number; i: number; event: { t: number; y: number; from: number; to: number; frames: number; step: boolean } }[] = []
  const all: { t: number; y: number; from: number; to: number; frames: number; step: boolean }[] = []
  const perFrame = args.rowRate * dt
  pairs.forEach((p, i) => {
    const next: typeof open = []
    // Pairs inside a column step are compared across the whole step instead (below): a row in mid-glide is not still
    // for long enough to be matched frame to frame.
    if (inStep[i]) {
      open = next
      return
    }
    for (const { band, v } of p.verdicts) {
      if (v.kind === 'changed') continue
      if (band.y0 < edgeRows) continue
      const dy = v.kind === 'moved' ? v.dy : 0
      if (band.y0 + dy < edgeRows) continue
      const a = rowInk(ink[i]!, band.pixels, 0, h)
      const b = rowInk(ink[i + 1]!, band.pixels, dy, h)
      if (a < 24) continue
      const change = (b - a) / a
      if (Math.abs(change) <= perFrame) continue
      const prior = open.find((o) => o.i === i - 1 && Math.abs(o.y + o.dy - band.y0) <= 3)
      if (prior !== undefined && Math.sign(prior.event.to - prior.event.from) === Math.sign(b - a)) {
        prior.event.to = b
        prior.event.frames++
        prior.event.step ||= inStep[i]!
        next.push({ y: band.y0, dy, i, event: prior.event })
      } else {
        const event = { t: args.from + i * dt, y: band.y0 + args.top, from: a, to: b, frames: 1, step: inStep[i]! }
        all.push(event)
        next.push({ y: band.y0, dy, i, event })
      }
    }
    open = next
  })
  // Across each column step: every row still on the frame before the step is found on the first still frame after it
  // (anywhere: it glided), and its ink compared. A block must look the same before and after, apart from the glide.
  for (let i = 0; i < inStep.length; i++) {
    if (!inStep[i] || (i > 0 && inStep[i - 1])) continue
    let j = i
    while (j < inStep.length && inStep[j]) j++
    const a = Math.max(0, i - 1)
    const b = Math.min(n - 1, j + 1)
    for (const band of stillBands(a)) {
      if (band.y0 < edgeRows) continue
      let best = 0
      let bestMiss = 1
      for (let dy = -320; dy <= 40; dy++) {
        const m = missing(band.pixels, dilatedOf(ink[b]!, h, args.threshold), dy, h)
        if (m < bestMiss) {
          bestMiss = m
          best = dy
        }
      }
      if (bestMiss > 0.08 || band.y0 + best < edgeRows) continue
      const x = rowInk(ink[a]!, band.pixels, 0, h)
      const y = rowInk(ink[b]!, band.pixels, best, h)
      if (x < 24) continue
      const change = (y - x) / x
      // Allowed: 4% (compression noise). A tone change at the step, or a slow recede still running through it, is more.
      if (Math.abs(change) <= 0.04) continue
      all.push({ t: args.from + a * dt, y: band.y0 + args.top, from: x, to: y, frames: b - a, step: true })
    }
  }
  all.sort((p, q) => p.t - q.t)
  for (const e of all) {
    if (e.step) rowStepsAtColumnStep++
    const pct = ((e.to - e.from) / e.from) * 100
    rowSteps.push({
      t: e.t,
      y: e.y,
      detail: `row at y ${e.y}: ink ${e.from}→${e.to} (${pct > 0 ? '+' : ''}${pct.toFixed(0)}%) over ${(e.frames * dt).toFixed(2)} s${e.step ? ', with the column step' : ''}`,
    })
  }
  // Dip and recover: the area's ink falls under both the level 0.15–0.3 s before and the best level within 0.6 s after.
  const areaDips: Event[] = []
  const pre0 = Math.round(0.3 * args.fps)
  const pre1 = Math.max(1, Math.round(0.15 * args.fps))
  const post = Math.round(0.6 * args.fps)
  let last = -99
  for (let t = pre0; t + 1 < n; t++) {
    let before = 0
    for (let k = t - pre0; k <= t - pre1; k++) before += area[k]!
    before /= pre0 - pre1 + 1
    let afterMax = 0
    let afterMin = Number.POSITIVE_INFINITY
    for (let k = t + 1; k <= Math.min(n - 1, t + post); k++) {
      afterMax = Math.max(afterMax, area[k]!)
      afterMin = Math.min(afterMin, area[k]!)
    }
    if (before <= 0 || area[t]! <= 0) continue
    // Down and back (to within a third of the depth), or up and back.
    const dipDepth = (before - area[t]!) / before
    const flash = (area[t]! - before) / before
    const recovered = dipDepth > args.dip ? afterMax >= before * (1 - dipDepth / 3) : flash > args.dip ? afterMin <= before * (1 + flash / 3) : false
    const depth = Math.max(dipDepth, flash)
    if (depth <= args.dip || !recovered) continue
    // Words arriving add text, still resolving (dimmer than settled text): that is arrival, not a dim. A dim or a
    // flash of what is there never adds text.
    let pixelsBefore = 0
    for (let k = t - pre0; k <= t - pre1; k++) pixelsBefore += textPixels[k]!
    pixelsBefore /= pre0 - pre1 + 1
    if (textPixels[t]! > pixelsBefore * 1.03) continue
    if (t - last > Math.round(0.3 * args.fps)) {
      areaDips.push({ t: args.from + t * dt, y: 0, detail: `${dipDepth >= flash ? 'dip' : 'flash'} of ${(depth * 100).toFixed(0)}% of the text's brightness${inStep[Math.min(t, inStep.length - 1)] ? ', with the column step' : ''}` })
    }
    last = t
  }
  return { area, rowSteps, areaDips, rowStepsAtColumnStep }
}

async function main() {
  const args = parseArgs(Bun.argv.slice(2))
  const { frames, h } = await readFrames(args)
  const n = frames.length
  const dt = 1 / args.fps
  const ink = inkOf(frames)
  const masks = ink.map((i) => maskOf(i, args.threshold))
  const dilated = masks.map((m) => dilate(m, h))

  // Settled ink at frame t: present in t, t-1 and t-2 with nearly the same intensity.
  const settledOf = (t: number): Uint8Array => {
    const m = new Uint8Array(W * h)
    if (t < 2) return masks[t]!.slice()
    const a = ink[t]!
    const b = ink[t - 1]!
    const c = ink[t - 2]!
    const ma = masks[t]!
    const mb = masks[t - 1]!
    const mc = masks[t - 2]!
    for (let i = 0; i < m.length; i++) m[i] = ma[i] && mb[i] && mc[i] && Math.abs(a[i]! - c[i]!) <= 16 && Math.abs(a[i]! - b[i]!) <= 12 ? 1 : 0
    return m
  }

  // Pass 1: judge every settled band of every frame against the next frame.
  type Pair = { verdicts: { band: Band; v: Verdict }[]; weight: number; movedWeight: Map<number, number>; changedWeight: number }
  const pairs: Pair[] = []
  for (let t = 0; t + 1 < n; t++) {
    const bands = bandsOf(settledOf(t), h)
    const verdicts = bands.map((band) => ({ band, v: judge(band, dilated[t + 1]!, h) }))
    let weight = 0
    let changedWeight = 0
    const movedWeight = new Map<number, number>()
    for (const { band, v } of verdicts) {
      weight += band.pixels.length
      if (v.kind === 'moved') movedWeight.set(v.dy, (movedWeight.get(v.dy) ?? 0) + band.pixels.length)
      if (v.kind === 'changed') changedWeight += band.pixels.length
    }
    pairs.push({ verdicts, weight, movedWeight, changedWeight })
  }

  // Column steps: most of the settled text moves together (dy within 2 pt) or changes together (defocus).
  const columnDy: number[] = []
  const defocus: boolean[] = []
  const isStep = pairs.map((p, i) => {
    columnDy[i] = 0
    defocus[i] = false
    if (p.weight === 0) return false
    let bestGroup = 0
    let bestDy = 0
    for (const [dy] of p.movedWeight) {
      let g = 0
      for (const [dy2, w] of p.movedWeight) if (Math.abs(dy2 - dy) <= 2) g += w
      if (g > bestGroup) {
        bestGroup = g
        bestDy = dy
      }
    }
    if (bestGroup >= 0.5 * p.weight) columnDy[i] = bestDy
    else if (p.changedWeight + bestGroup >= 0.6 * p.weight) defocus[i] = true
    return bestGroup >= 0.5 * p.weight || p.changedWeight + bestGroup >= 0.6 * p.weight
  })
  // A step's window: 0.1 s before it and 0.3 s after its first big move (an eased glide ends with sub-point moves).
  const before = Math.max(1, Math.round(0.1 * args.fps))
  const after = Math.max(1, Math.round(0.3 * args.fps))
  const inStep = isStep.map((_, i) => {
    for (let k = Math.max(0, i - after); k <= Math.min(isStep.length - 1, i + before); k++) if (isStep[k]) return true
    return false
  })
  const steps: { t0: number; t1: number; travel: number; moving: number; defocused: number }[] = []
  for (let i = 0; i < isStep.length; i++) {
    if (!isStep[i]) continue
    const last = steps.at(-1)
    const t = args.from + i * dt
    const step = last !== undefined && t - last.t1 <= 0.25 ? last : undefined
    if (step === undefined) steps.push({ t0: t, t1: t + dt, travel: columnDy[i]!, moving: columnDy[i] !== 0 ? 1 : 0, defocused: defocus[i] ? 1 : 0 })
    else {
      step.t1 = t + dt
      step.travel += columnDy[i]!
      if (columnDy[i] !== 0) step.moving++
      if (defocus[i]) step.defocused++
    }
  }
  // A column move drawn in one frame with nothing softening it is a jump, not a step.
  const jumps = steps.filter((s) => s.moving <= 1 && s.defocused === 0 && s.travel !== 0)

  // Layout shifts and changed text outside steps (consecutive pairs on the same row are one event).
  const shifts: Event[] = []
  const changes: Event[] = []
  const lastShift = new Map<number, number>()
  const lastChange = new Map<number, number>()
  pairs.forEach((p, i) => {
    if (inStep[i]) return
    for (const { band, v } of p.verdicts) {
      const key = Math.round(band.y0 / 8)
      if (v.kind === 'moved') {
        if ((lastShift.get(key) ?? -9) < i - 1) shifts.push({ t: args.from + i * dt, y: band.y0 + args.top, detail: `row at y ${band.y0 + args.top} moved ${v.dy > 0 ? 'down' : 'up'} ${Math.abs(v.dy)} pt` })
        lastShift.set(key, i)
      } else if (v.kind === 'changed') {
        if ((lastChange.get(key) ?? -9) < i - 1) changes.push({ t: args.from + i * dt, y: band.y0 + args.top, detail: `row at y ${band.y0 + args.top}: ${(v.missing * 100).toFixed(0)}% of its settled ink changed or went` })
        lastChange.set(key, i)
      }
    }
  })

  // Segments between steps.
  const segments: { a: number; b: number }[] = []
  let a = 0
  for (let i = 0; i <= pairs.length; i++) {
    const breakHere = i === pairs.length || inStep[i]
    if (breakHere) {
      if (i - a >= 2) segments.push({ a, b: i })
      a = i + 1
    }
  }

  // Partly revealed words and word starts, per segment.
  const look = Math.round(0.7 * args.fps)
  let checkedWordFrames = 0
  const partial: Event[] = []
  const partialSeen = new Set<string>()
  const starts: number[][] = []
  for (const seg of segments) {
    // Settled look of each word: the frame `look` later in the same segment (or the segment's last frame).
    for (let t = seg.a; t <= seg.b; t++) {
      const f = Math.min(seg.b, t + look)
      if (f - t < Math.round(0.4 * args.fps)) continue
      const bands = bandsOf(masks[f]!, h)
      for (const band of bands) {
        for (const blob of blobsOf(ink[f]!, band, args.threshold)) {
          const cf = columnInk(ink[f]!, band, blob.x0, blob.x1)
          const ct = columnInk(ink[t]!, band, blob.x0, blob.x1)
          let sf = 0
          let st = 0
          for (let k = 0; k < cf.length; k++) {
            sf += cf[k]!
            st += Math.min(ct[k]!, cf[k]! * 1.5)
          }
          if (sf <= 0) continue
          const r = st / sf
          if (r <= 0.12 || r >= 0.88) continue
          checkedWordFrames++
          // A sweep: the left part is in, the right part is not.
          let worst = 0
          const len = cf.length
          let lf = 0
          let lt = 0
          for (let k = 0; k < len - 1; k++) {
            lf += cf[k]!
            lt += Math.min(ct[k]!, cf[k]! * 1.5)
            if (k < len * 0.2 || k > len * 0.8) continue
            const rf = sf - lf
            const rt = st - lt
            if (lf <= 0 || rf <= 0) continue
            worst = Math.max(worst, lt / lf - rt / rf)
          }
          if (worst > 0.55) {
            const key = `${seg.a}:${band.y0}:${blob.x0}`
            if (!partialSeen.has(key)) {
              partialSeen.add(key)
              partial.push({ t: args.from + t * dt, y: band.y0 + args.top, detail: `word at x ${blob.x0}–${blob.x1}, y ${band.y0 + args.top}: ${(r * 100).toFixed(0)}% in, left ${(worst * 100).toFixed(0)} points ahead of right` })
            }
          }
        }
      }
    }
    // Word starts: blobs of the segment's last frame, first frame at 15% of their ink.
    const last = seg.b
    const segStarts: number[] = []
    for (const band of bandsOf(masks[last]!, h)) {
      for (const blob of blobsOf(ink[last]!, band, args.threshold)) {
        const cf = columnInk(ink[last]!, band, blob.x0, blob.x1)
        const sf = cf.reduce((x, y) => x + y, 0)
        if (sf <= 0) continue
        let first = -1
        for (let t = seg.a; t <= last; t++) {
          const ct = columnInk(ink[t]!, band, blob.x0, blob.x1)
          let st = 0
          for (let k = 0; k < cf.length; k++) st += Math.min(ct[k]!, cf[k]!)
          if (st / sf >= 0.15) {
            first = t
            break
          }
        }
        if (first > seg.a && last - first >= Math.round(0.3 * args.fps)) segStarts.push(first)
      }
    }
    segStarts.sort((x, y) => x - y)
    const clustered: number[] = []
    for (const s of segStarts) if (clustered.length === 0 || s - clustered.at(-1)! > Math.round(0.1 * args.fps)) clustered.push(s)
    starts.push(clustered)
  }
  const intervals: number[] = []
  for (const list of starts) for (let i = 1; i < list.length; i++) {
    const d = (list[i]! - list[i - 1]!) * dt
    if (d <= 1.5) intervals.push(Math.round(d * 1000))
  }

  // Rows for the brightness check: ink settled now and 0.3 s ago (a word still finishing its resolve is not a row yet).
  const k = Math.round(0.3 * args.fps)
  const lumPairs = pairs.map((_, t) => {
    if (t < k + 2) return { verdicts: [] }
    const now = settledOf(t)
    const then = settledOf(t - k)
    for (let i = 0; i < now.length; i++) now[i] = now[i]! & then[i]!
    return { verdicts: bandsOf(now, h).map((band) => ({ band, v: judge(band, dilated[t + 1]!, h) })) }
  })
  const stillBands = (t: number): Band[] => {
    if (t < k + 2) return bandsOf(settledOf(t), h)
    const now = settledOf(t)
    const then = settledOf(t - k)
    for (let i = 0; i < now.length; i++) now[i] = now[i]! & then[i]!
    return bandsOf(now, h)
  }
  const lum = luminance(args, ink, h, lumPairs, inStep, stillBands)
  const report = {
    luminance: {
      rowSteps: { count: lum.rowSteps.length, withColumnStep: lum.rowStepsAtColumnStep, events: lum.rowSteps.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
      areaDips: { count: lum.areaDips.length, events: lum.areaDips.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
      area: lum.area.map((v) => Math.round(v * 100) / 100),
    },
    video: args.video,
    window: { from: args.from, to: args.from + n * dt, fps: args.fps, frames: n, area: { top: args.top, bottom: args.bottom } },
    steps: { count: steps.length, jumps: jumps.length, list: steps.map((s) => `${s.t0.toFixed(2)}–${s.t1.toFixed(2)} s: ${s.travel > 0 ? 'down' : 'up'} ${Math.abs(s.travel)} pt over ${s.moving} frame(s)${s.defocused > 0 ? `, ${s.defocused} defocused` : ''}`) },
    layoutShiftsOutsideSteps: { count: shifts.length, events: shifts.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
    revealedTextChanges: { count: changes.length, events: changes.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
    partlyRevealedWords: { count: partial.length, wordFramesChecked: checkedWordFrames, events: partial.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
    wordStartIntervalsMs: quantiles(intervals),
    /** Within a run of words (gaps under 0.6 s): the cadence itself, without chunk boundaries. */
    wordStartIntervalsInRunMs: quantiles(intervals.filter((d) => d < 600)),
  }
  if (args.json !== undefined) await Bun.write(args.json, JSON.stringify(report, null, 2))
  const shortList = (xs: string[]) => (xs.length > 12 ? [...xs.slice(0, 12), `… ${xs.length - 12} more`] : xs)
  console.log(`${args.video}  ${report.window.from}–${report.window.to.toFixed(1)} s at ${args.fps} fps (${n} frames)`)
  console.log(`column moves: ${steps.length} (instant jumps among them: ${jumps.length})`)
  for (const e of shortList(report.steps.list)) console.log(`  ${e}`)
  console.log(`layout shifts outside steps: ${shifts.length}`)
  for (const e of shortList(report.layoutShiftsOutsideSteps.events)) console.log(`  ${e}`)
  console.log(`revealed-text changes: ${changes.length}`)
  for (const e of shortList(report.revealedTextChanges.events)) console.log(`  ${e}`)
  console.log(`partly revealed words: ${partial.length} (of ${checkedWordFrames} word-frames caught mid-arrival)`)
  for (const e of shortList(report.partlyRevealedWords.events)) console.log(`  ${e}`)
  console.log(`row brightness steps (faster than ${(args.rowRate * 100).toFixed(0)}%/s): ${lum.rowSteps.length} (with the column step: ${lum.rowStepsAtColumnStep})`)
  for (const e of shortList(report.luminance.rowSteps.events)) console.log(`  ${e}`)
  console.log(`area dips or flashes (over ${(args.dip * 100).toFixed(0)}%, recovered within 0.6 s): ${lum.areaDips.length}`)
  for (const e of shortList(report.luminance.areaDips.events)) console.log(`  ${e}`)
  const q = report.wordStartIntervalsMs
  console.log(`word-start intervals (ms): n ${q.n}, p10 ${q.p10}, p50 ${q.p50}, p90 ${q.p90}, mean ${q.mean.toFixed(0)}, sd ${q.sd.toFixed(0)}, cv ${q.cv.toFixed(2)}`)
  const r = report.wordStartIntervalsInRunMs
  console.log(`  within runs (< 600 ms): n ${r.n}, p10 ${r.p10}, p50 ${r.p50}, p90 ${r.p90}, mean ${r.mean.toFixed(0)}, sd ${r.sd.toFixed(0)}, cv ${r.cv.toFixed(2)}`)
}

await main()
