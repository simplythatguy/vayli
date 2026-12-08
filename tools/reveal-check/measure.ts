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
// Chinese has no blank columns between words: a blob whose in/out boundary falls in the gap between two characters,
// with nothing right of it started, is two words (one resolving, the next not yet) and is counted apart.
//
// Word cadence: between steps, the frame where each word first shows (15% of its settled ink) is its start; starts
// within 0.1 s of each other are one event (a whole line resolving, or a Chinese word's characters). The spread of
// the intervals between consecutive starts (pauses over 1.5 s left out) says how even the cadence is.
//
// Never a burst (`bursts`): in every pair of adjacent frames, the column's own move taken out, the ink that is new is
// split into words per row; it reports the frames in which more than one word starts (on the screen and within one
// row), the most words that start in one frame and in any 100 ms, and the largest jump in a row's revealed width
// between two frames. The said line resolving as one piece counts as one start. Target: one word per frame, two at
// most in 100 ms. (The cadence check above clusters starts within 0.1 s, so it cannot see a burst.)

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
  // Seek after decoding: simulator recordings have a variable frame rate, and a fast seek lands up to a few tenths of
  // a second away, so reported times would not match the frames.
  const cmd = ['ffmpeg', '-v', 'error', '-i', args.video, '-ss', String(args.from)]
  if (args.to !== undefined) cmd.push('-t', String(args.to - args.from))
  cmd.push('-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'gray', '-')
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
function blobsOf(ink: Uint8Array, band: { y0: number; y1: number }, t: number, minGap = 2): { x0: number; x1: number }[] {
  const col = new Float64Array(W)
  for (let y = band.y0; y < band.y1; y++) for (let x = 0; x < W; x++) if (ink[y * W + x]! > t) col[x] += 1
  const gap = Math.max(minGap, Math.round(0.14 * (band.y1 - band.y0)))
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

/**
 * Whether a blob arriving unevenly is whole characters at different stages (Chinese words resolving one by one) rather
 * than a front sweeping through a glyph. The blob is split at its character gaps (columns where the settled ink falls
 * to a fifth of the blob's median column); each character must be evenly in across its width (its left and right
 * halves within 0.25 of each other) and no further in than the character before it.
 */
function wordByWord(cf: Float64Array, ct: Float64Array): boolean {
  const sorted = Array.from(cf).sort((a, b) => a - b)
  const floor = sorted[Math.floor(sorted.length / 2)]! / 5
  const glyphs: [number, number][] = []
  let start = -1
  for (let k = 0; k <= cf.length; k++) {
    const ink = k < cf.length && cf[k]! > floor
    if (ink && start < 0) start = k
    if (!ink && start >= 0) {
      if (k - start >= 3) glyphs.push([start, k])
      start = -1
    }
  }
  if (glyphs.length < 2) return false
  const share = (a: number, b: number) => {
    let f = 0
    let t = 0
    for (let k = a; k < b; k++) {
      f += cf[k]!
      t += Math.min(ct[k]!, cf[k]! * 1.5)
    }
    return f > 0 ? t / f : 0
  }
  let before = Infinity
  for (const [a, b] of glyphs) {
    const mid = Math.floor((a + b) / 2)
    if (Math.abs(share(a, mid) - share(mid, b)) > 0.25) return false
    const whole = share(a, b)
    if (whole > before + 0.1) return false
    before = whole
  }
  return true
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
  /** The whole area dipping (or flashing) and recovering within 0.6 s, with text that stayed in it changing. */
  readonly areaDips: Event[]
  /** The same, from the mix of text in the area changing (rows leaving), no row that stayed changing. */
  readonly areaMixes: Event[]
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
  // Every row still on frame `a` and below the top edge, found again on frame `b` (anywhere: the column may have
  // glided), unless it went under the top edge or out of the area: its ink on both.
  const carried = (a: number, b: number): { y: number; from: number; to: number }[] => {
    const out: { y: number; from: number; to: number }[] = []
    const there = dilatedOf(ink[b]!, h, args.threshold)
    for (const band of stillBands(a)) {
      if (band.y0 < edgeRows) continue
      let best = 0
      let bestMiss = 1
      for (let dy = -320; dy <= 40; dy++) {
        const m = missing(band.pixels, there, dy, h)
        if (m < bestMiss) {
          bestMiss = m
          best = dy
        }
      }
      if (bestMiss > 0.08 || band.y0 + best < edgeRows) continue
      const x = rowInk(ink[a]!, band.pixels, 0, h)
      if (x < 24) continue
      out.push({ y: band.y0 + args.top, from: x, to: rowInk(ink[b]!, band.pixels, best, h) })
    }
    return out
  }
  // Allowed: 4% (compression noise). A tone change at the step, or a slow recede still running through it, is more.
  const ROW_NOISE = 0.04
  // Across each column step: every row still on the frame before the step is found on the first still frame after it,
  // and its ink compared. A block must look the same before and after, apart from the glide.
  for (let i = 0; i < inStep.length; i++) {
    if (!inStep[i] || (i > 0 && inStep[i - 1])) continue
    let j = i
    while (j < inStep.length && inStep[j]) j++
    const a = Math.max(0, i - 1)
    const b = Math.min(n - 1, j + 1)
    for (const row of carried(a, b)) {
      if (Math.abs((row.to - row.from) / row.from) <= ROW_NOISE) continue
      all.push({ t: args.from + a * dt, y: row.y, from: row.from, to: row.to, frames: b - a, step: true })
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
  // The area's level is a p75 over all its text, so it also moves when the mix of text in it changes: a white lead line
  // gliding up under the top edge leaves the grey said lines as more of what is left (round 5: the step after a
  // continuation line, `after8-voices-para-*` at 36 s). A dip counts only when text that stayed in the area changed:
  // every row of the frame before it is followed to the dip's frame, and one of them must have lost or gained more than
  // `ROW_NOISE`; otherwise it is reported as a change of mix (`areaMixes`), with the rows that left.
  const areaDips: Event[] = []
  const areaMixes: Event[] = []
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
      const from = t - pre0
      const rows = carried(from, t)
      const changed = rows.filter((r) => Math.abs((r.to - r.from) / r.from) > ROW_NOISE)
      const what = `${dipDepth >= flash ? 'dip' : 'flash'} of ${(depth * 100).toFixed(0)}% of the text's brightness${inStep[Math.min(t, inStep.length - 1)] ? ', with the column step' : ''}`
      if (changed.length > 0) {
        areaDips.push({ t: args.from + t * dt, y: 0, detail: `${what}; rows that changed: ${changed.map((r) => `y ${r.y} ${r.from}→${r.to}`).join(', ')}` })
      } else {
        const kept = rows.length
        const before = stillBands(from).filter((b) => b.y0 >= edgeRows).length
        areaMixes.push({ t: args.from + t * dt, y: 0, detail: `${what}: a change of mix; ${kept} rows followed, none changed by more than ${ROW_NOISE * 100}%, ${before - kept} left under the top edge or the area` })
      }
    }
    last = t
  }
  return { area, rowSteps, areaDips, areaMixes, rowStepsAtColumnStep }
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
  let adjacentWords = 0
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
          // Chinese has no blank column between words, so adjacent words at different stages of their resolve are
          // one blob here. That is not a partial word when, split at the gaps between its characters, every character
          // is evenly in across its own width, and each is no further in than the one before it (`wordByWord`). A
          // front sweeping through letters leaves the character it is crossing in on the left and out on the right.
          if (worst > 0.55 && wordByWord(cf, ct)) {
            adjacentWords++
          } else if (worst > 0.55) {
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
  const burst = bursts(args, ink, masks, dilated, h, isStep, pairs)
  const report = {
    bursts: burst,
    luminance: {
      rowSteps: { count: lum.rowSteps.length, withColumnStep: lum.rowStepsAtColumnStep, events: lum.rowSteps.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
      areaDips: { count: lum.areaDips.length, events: lum.areaDips.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
      areaMixes: { count: lum.areaMixes.length, events: lum.areaMixes.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
      area: lum.area.map((v) => Math.round(v * 100) / 100),
    },
    video: args.video,
    window: { from: args.from, to: args.from + n * dt, fps: args.fps, frames: n, area: { top: args.top, bottom: args.bottom } },
    steps: { count: steps.length, jumps: jumps.length, list: steps.map((s) => `${s.t0.toFixed(2)}–${s.t1.toFixed(2)} s: ${s.travel > 0 ? 'down' : 'up'} ${Math.abs(s.travel)} pt over ${s.moving} frame(s)${s.defocused > 0 ? `, ${s.defocused} defocused` : ''}`) },
    layoutShiftsOutsideSteps: { count: shifts.length, events: shifts.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
    revealedTextChanges: { count: changes.length, events: changes.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
    partlyRevealedWords: { count: partial.length, wordFramesChecked: checkedWordFrames, wholeCharacterFrames: adjacentWords, events: partial.map((e) => `${e.t.toFixed(2)} s: ${e.detail}`) },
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
  console.log(`partly revealed words: ${partial.length} (of ${checkedWordFrames} word-frames caught mid-arrival; ${adjacentWords} were whole characters at different stages, as Chinese words resolving one by one)`)
  for (const e of shortList(report.partlyRevealedWords.events)) console.log(`  ${e}`)
  console.log(`row brightness steps (faster than ${(args.rowRate * 100).toFixed(0)}%/s): ${lum.rowSteps.length} (with the column step: ${lum.rowStepsAtColumnStep})`)
  for (const e of shortList(report.luminance.rowSteps.events)) console.log(`  ${e}`)
  console.log(`area dips or flashes (over ${(args.dip * 100).toFixed(0)}%, recovered within 0.6 s): ${lum.areaDips.length}`)
  for (const e of shortList(report.luminance.areaDips.events)) console.log(`  ${e}`)
  console.log(`area changes of mix (no row that stayed changed): ${lum.areaMixes.length}`)
  for (const e of shortList(report.luminance.areaMixes.events)) console.log(`  ${e}`)
  const q = report.wordStartIntervalsMs
  console.log(`word-start intervals (ms): n ${q.n}, p10 ${q.p10}, p50 ${q.p50}, p90 ${q.p90}, mean ${q.mean.toFixed(0)}, sd ${q.sd.toFixed(0)}, cv ${q.cv.toFixed(2)}`)
  const r = report.wordStartIntervalsInRunMs
  console.log(`  within runs (< 600 ms): n ${r.n}, p10 ${r.p10}, p50 ${r.p50}, p90 ${r.p90}, mean ${r.mean.toFixed(0)}, sd ${r.sd.toFixed(0)}, cv ${r.cv.toFixed(2)}`)
  const b = report.bursts
  console.log(`word starts: ${b.starts} (lead ${b.leadStarts}, said pieces ${b.saidPieces})`)
  console.log(`frames where more than one word starts: ${b.multiFrames} on the screen, ${b.multiRowFrames} within one row`)
  for (const e of shortList(b.events)) console.log(`  ${e}`)
  console.log(`most words starting in one frame: ${b.maxPerFrame.count}${b.maxPerFrame.count > 0 ? ` at ${b.maxPerFrame.t.toFixed(2)} s` : ''}; in any 100 ms: ${b.maxPer100ms.count}${b.maxPer100ms.count > 0 ? ` at ${b.maxPer100ms.t.toFixed(2)} s` : ''}`)
  console.log(`largest jump in a lead row's revealed width between frames: ${b.maxLeadRowJump.pt} pt${b.maxLeadRowJump.pt > 0 ? ` at ${b.maxLeadRowJump.t.toFixed(2)} s, y ${b.maxLeadRowJump.y}` : ''}; any row (a said line arrives whole by design): ${b.maxRowJump.pt} pt${b.maxRowJump.pt > 0 ? ` at ${b.maxRowJump.t.toFixed(2)} s, y ${b.maxRowJump.y}` : ''}`)
}

/** The vertical shift (points) that maps most of `from`'s ink onto `to`; undefined when no shift explains it. */
function columnShift(from: Uint8Array, to: Uint8Array, h: number): number | undefined {
  const sample: number[] = []
  for (let i = 0; i < from.length; i += 3) if (from[i]) sample.push(i)
  if (sample.length < 40) return 0
  const step = Math.max(1, Math.floor(sample.length / 1500))
  const pick = sample.filter((_, k) => k % step === 0)
  const hit = (dy: number) => {
    let n = 0
    const off = dy * W
    for (const p of pick) {
      const q = p + off
      if (q >= 0 && q < W * h && to[q]) n++
    }
    return n / pick.length
  }
  let best = 0
  let bestHit = hit(0)
  for (let dy = -200; dy <= 60; dy++) {
    if (dy === 0) continue
    const v = hit(dy)
    if (v > bestHit + 0.002) {
      bestHit = v
      best = dy
    }
  }
  // Nothing explains the change (a new screen): skip the pair. A move keeps most rows; new text adds to them.
  return bestHit >= 0.5 ? best : undefined
}

/**
 * Never a burst (owner: "just the words fade/blur in one by one that way it doesnt look like lag but its intentional";
 * never "a burst of five at once"). For every pair of adjacent frames in which the column is not moving, the ink that
 * is new in the second frame (present now, absent within a point of it before) is split into words: runs of columns
 * with new ink, split by blank runs, per row. A word keeps adding ink for the length of its resolve, so new ink where a
 * word started in the last 0.45 s is that word still arriving, not a new one.
 *
 * Each start is classed by its settled tone 0.5 s later (before any column step): the lead line is `ink` (white on
 * black, black on white), the said line `inkSecondary` (grey). The said line resolves as one piece by design (one beat
 * after the lead's last word), so the said words starting in the same frame are one piece; every lead word is one.
 */
function bursts(
  args: Args,
  ink: Uint8Array[],
  masks: Uint8Array[],
  dilated: Uint8Array[],
  h: number,
  isStep: readonly boolean[],
  _pairs: readonly { weight: number; movedWeight: Map<number, number> }[],
) {
  const edgeRows = Math.max(0, args.edge - args.top)
  const n = ink.length
  const dt = 1 / args.fps
  const settle = Math.round(0.5 * args.fps)
  const memory = 0.45
  type Start = { f: number; t: number; y0: number; y1: number; x0: number; x1: number; lead: boolean }
  const starts: Start[] = []
  let maxLeadRowJump = { pt: 0, t: 0, y: 0 }
  let maxRowJump = { pt: 0, t: 0, y: 0 }
  const low = Math.round(args.threshold / 2)
  const lowMasks = new Map<number, Uint8Array>()
  const lowDilatedMasks = new Map<number, Uint8Array>()
  const lowMask = (f: number) => {
    let m = lowMasks.get(f)
    if (m === undefined) {
      m = maskOf(ink[f]!, low)
      lowMasks.set(f, m)
      lowMasks.delete(f - 3)
    }
    return m
  }
  const lowDilated = (f: number) => {
    let m = lowDilatedMasks.get(f)
    if (m === undefined) {
      m = dilate(lowMask(f), h)
      lowDilatedMasks.set(f, m)
      lowDilatedMasks.delete(f - 3)
    }
    return m
  }
  // The settled look of frame f: 0.5 s on, or the last frame before the column moves.
  const settledFrame = (f: number): number => {
    let g = f
    while (g + 1 < n && g - f < settle && !isStep[g]) g++
    return g
  }
  const tone = (f: number, pixels: readonly number[]): number => {
    const g = settledFrame(f)
    const vals = pixels.map((p) => ink[g]![p]!).sort((a, b) => a - b)
    return vals[Math.floor(vals.length * 0.9)] ?? 0
  }
  for (let t = 0; t + 1 < n; t++) {
    const f = t + 1
    // The column's own move between the frames (a step, its glide, or the glide's sub-point tail): what moved is not
    // new. Found directly (the settled-row tracking above sees nothing in mid-glide): the shift that best maps this
    // frame's ink onto the next one.
    const dy = columnShift(masks[t]!, dilated[f]!, h)
    if (dy === undefined) continue
    // New ink is read at half the text threshold, so a word's first, faint frame is one piece and not a few peaks.
    const now = lowMask(f)
    const before = lowDilated(t)
    const fresh = new Uint8Array(now.length)
    const shift = dy * W
    // A glide moves by fractions of a point, so ink a point either side of the shift is the same ink.
    const was = (j: number) => j >= 0 && j < now.length && before[j] === 1
    for (let i = 0; i < now.length; i++) {
      if (!now[i]) continue
      const j = i - shift
      fresh[i] = was(j) || was(j - W) || was(j + W) ? 0 : 1
    }
    for (const band of bandsOf(masks[f]!, h)) {
      // The top soft edge: rows there change tone with their position.
      if (band.y0 < edgeRows) continue
      // Revealed width of this row now and in the frame before (columns with ink).
      let wNow = 0
      let wBefore = 0
      const freshCols = new Uint16Array(W)
      for (let x = 0; x < W; x++) {
        let a = 0
        let b = 0
        for (let y = band.y0; y < band.y1; y++) {
          const i = y * W + x
          const k = i - shift
          a |= masks[f]![i]!
          if (k >= 0 && k < now.length) b |= masks[t]![k]!
          freshCols[x] += fresh[i]!
        }
        wNow += a
        wBefore += b
      }
      // Words of new ink on this row.
      const gap = Math.max(4, Math.round(0.3 * (band.y1 - band.y0)))
      let x = 0
      const rowStarts: Start[] = []
      while (x < W) {
        if (freshCols[x] === 0) {
          x++
          continue
        }
        let end = x + 1
        let blank = 0
        let xx = x + 1
        while (xx < W && blank < gap) {
          if (freshCols[xx]! > 0) {
            end = xx + 1
            blank = 0
          } else blank++
          xx++
        }
        let count = 0
        const pixels: number[] = []
        for (let c = x; c < end; c++) count += freshCols[c]!
        for (let y = band.y0; y < band.y1; y++) for (let c = x; c < end; c++) if (now[y * W + c]) pixels.push(y * W + c)
        const x0 = x
        x = end
        if (count < 20 || end - x0 < 4) continue
        const growing = starts.some((s) => f - s.f <= memory * args.fps && s.y0 < band.y1 && band.y0 < s.y1 && s.x0 < end + 2 && x0 < s.x1 + 2)
        if (growing) continue
        rowStarts.push({ f, t: args.from + f * dt, y0: band.y0, y1: band.y1, x0, x1: end, lead: tone(f, pixels) >= 232 })
      }
      // Pieces of one word (a blurred word's faint first frame, the parts of a Chinese character) are one start: the
      // pieces are grouped by the word they belong to once settled.
      const g = settledFrame(f)
      // Words of the settled row: letters are 1–3 pt apart, words (a space) 5 pt or more.
      const settledWords = blobsOf(ink[g]!, { y0: Math.max(0, band.y0 - 6), y1: Math.min(h, band.y1 + 6) }, args.threshold, 5)
      const merged: Start[] = []
      for (const start of rowStarts) {
        const mid = (start.x0 + start.x1) / 2
        const word = settledWords.findIndex((w) => mid >= w.x0 - 2 && mid <= w.x1 + 2)
        // A word that already had a quarter of its settled ink a frame ago is arriving, not starting (a small word's
        // faint first frames are under the size a start needs).
        if (word >= 0 && dy === 0) {
          const w = settledWords[word]!
          const full = columnInk(ink[g]!, band, w.x0, w.x1)
          const was = columnInk(ink[t]!, band, w.x0, w.x1)
          let a = 0
          let b = 0
          for (let k = 0; k < full.length; k++) {
            a += full[k]!
            b += Math.min(was[k]!, full[k]!)
          }
          if (a > 0 && b / a > 0.25) continue
        }
        const same = word < 0 ? undefined : merged.find((m) => settledWords.findIndex((w) => (m.x0 + m.x1) / 2 >= w.x0 - 2 && (m.x0 + m.x1) / 2 <= w.x1 + 2) === word)
        if (same === undefined) merged.push(start)
        else {
          same.x0 = Math.min(same.x0, start.x0)
          same.x1 = Math.max(same.x1, start.x1)
          same.lead ||= start.lead
        }
      }
      rowStarts.length = 0
      rowStarts.push(...merged)
      starts.push(...rowStarts)
      const jump = wNow - wBefore
      if (jump > maxRowJump.pt) maxRowJump = { pt: jump, t: args.from + f * dt, y: band.y0 + args.top }
      if (rowStarts.some((s) => s.lead) && jump > maxLeadRowJump.pt) maxLeadRowJump = { pt: jump, t: args.from + f * dt, y: band.y0 + args.top }
    }
  }
  // Units per frame: each lead word, and the said words of one frame as one piece.
  const byFrame = new Map<number, Start[]>()
  for (const s of starts) byFrame.set(s.f, [...(byFrame.get(s.f) ?? []), s])
  const units: { f: number; t: number; count: number }[] = []
  let multiFrames = 0
  let multiRowFrames = 0
  const events: string[] = []
  let maxPerFrame = { count: 0, t: 0 }
  for (const [f, list] of [...byFrame].sort((a, b) => a[0] - b[0])) {
    const lead = list.filter((s) => s.lead).length
    const said = list.some((s) => !s.lead) ? 1 : 0
    const count = lead + said
    units.push({ f, t: args.from + f * dt, count })
    const rows = new Map<number, number>()
    for (const s of list) if (s.lead) rows.set(s.y0, (rows.get(s.y0) ?? 0) + 1)
    const rowMax = Math.max(0, ...rows.values())
    if (count > 1) {
      multiFrames++
      events.push(`${(args.from + f * dt).toFixed(2)} s: ${lead} lead word(s)${said ? ' and the said line' : ''} start together, on ${new Set(list.map((s) => s.y0)).size} row(s) (y ${[...new Set(list.map((s) => s.y0 + args.top))].join(', ')})`)
    }
    if (rowMax > 1) multiRowFrames++
    if (count > maxPerFrame.count) maxPerFrame = { count, t: args.from + f * dt }
  }
  let maxPer100ms = { count: 0, t: 0 }
  let j = 0
  let inWindow = 0
  for (let i = 0; i < units.length; i++) {
    inWindow += units[i]!.count
    while (units[i]!.t - units[j]!.t >= 0.1 - 1e-9) inWindow -= units[j++]!.count
    if (inWindow > maxPer100ms.count) maxPer100ms = { count: inWindow, t: units[j]!.t }
  }
  return {
    starts: starts.length,
    leadStarts: starts.filter((s) => s.lead).length,
    saidPieces: units.filter((u) => byFrame.get(u.f)!.some((s) => !s.lead)).length,
    multiFrames,
    multiRowFrames,
    events,
    maxPerFrame,
    maxPer100ms,
    maxLeadRowJump,
    maxRowJump,
  }
}

await main()
