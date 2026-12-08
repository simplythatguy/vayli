// Finds hard horizontal lines in a soft edge: a row where the picture changes abruptly from one pixel row to the next
// along a long unbroken run, as a step between two blur strengths draws across text (round 3: four stacked blur strips
// cut "Sure, I'd love some." in half). Pixels only.
//
//   bun tools/reveal-check/seam.ts <image.png | video.mp4> [--from px] [--to px] [--fps n] [--min-run px] [--step levels]
//
// Works at the file's own resolution (a 3x screenshot: 3 px per point). For each row between `--from` and `--to`
// (pixels from the top; default the whole height), it takes |I(y+1) − I(y)| per column (grey, 0–255) and finds the
// longest run of columns where that difference is at least `--step` (default 10), allowing gaps of up to 4 px. A row
// whose run is at least `--min-run` px long (default 240, 80 pt: longer than any one glyph's horizontal stroke) is a
// seam. Glyph edges break at the space between characters; a seam crosses them. A video is checked frame by frame
// (`--fps`, default 10) and every frame with a seam is listed.

type Args = { file: string; from: number; to: number | undefined; fps: number; minRun: number; step: number; json: boolean }

function parse(argv: string[]): Args {
  const file = argv.find((a, i) => !a.startsWith('--') && (i === 0 || !argv[i - 1]!.startsWith('--')))
  if (file === undefined) throw new Error('usage: seam.ts <image|video> [--from px] [--to px] [--fps n] [--min-run px] [--step levels]')
  const num = (name: string, fallback: number | undefined) => {
    const i = argv.indexOf(`--${name}`)
    return i >= 0 ? Number(argv[i + 1]) : fallback
  }
  return { file, from: num('from', 0)!, to: num('to', undefined), fps: num('fps', 10)!, minRun: num('min-run', 240)!, step: num('step', 10)!, json: argv.includes('--json') }
}

async function probe(file: string): Promise<{ w: number; h: number; video: boolean }> {
  const out = await new Response(
    Bun.spawn(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,nb_frames,codec_name', '-of', 'json', file]).stdout,
  ).json()
  const s = out.streams[0]
  return { w: s.width, h: s.height, video: !/png|jpe?g|mjpeg/.test(s.codec_name) }
}

async function frames(file: string, w: number, h: number, video: boolean, fps: number): Promise<Uint8Array[]> {
  const vf = video ? `fps=${fps},format=gray` : 'format=gray'
  const proc = Bun.spawn(['ffmpeg', '-v', 'error', '-i', file, '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'])
  const buf = new Uint8Array(await new Response(proc.stdout).arrayBuffer())
  const size = w * h
  const list: Uint8Array[] = []
  for (let at = 0; at + size <= buf.length; at += size) list.push(buf.subarray(at, at + size))
  return list
}

/** Longest run of columns (gaps up to 4 px bridged) where row y and y+1 differ by at least `step`. */
function longestRun(px: Uint8Array, w: number, y: number, step: number): { run: number; x: number } {
  let best = { run: 0, x: 0 }
  let start = -1
  let last = -1
  for (let x = 0; x < w; x++) {
    if (Math.abs(px[y * w + x]! - px[(y + 1) * w + x]!) < step) continue
    if (start < 0 || x - last > 5) start = x
    last = x
    if (last - start + 1 > best.run) best = { run: last - start + 1, x: start }
  }
  return best
}

export type Seam = { frame: number; time: number; y: number; run: number; x: number }

export function seamsIn(px: Uint8Array, w: number, h: number, from: number, to: number, minRun: number, step: number): { y: number; run: number; x: number }[] {
  const found: { y: number; run: number; x: number }[] = []
  for (let y = Math.max(0, from); y < Math.min(h - 1, to); y++) {
    const r = longestRun(px, w, y, step)
    if (r.run >= minRun) found.push({ y, ...r })
  }
  return found
}

if (import.meta.main) {
  const args = parse(process.argv.slice(2))
  const { w, h, video } = await probe(args.file)
  const list = await frames(args.file, w, h, video, args.fps)
  const to = args.to ?? h
  const all: Seam[] = []
  let longest = 0
  list.forEach((px, frame) => {
    for (let y = Math.max(0, args.from); y < Math.min(h - 1, to); y++) longest = Math.max(longest, longestRun(px, w, y, args.step).run)
    for (const s of seamsIn(px, w, h, args.from, to, args.minRun, args.step)) all.push({ frame, time: video ? frame / args.fps : 0, ...s })
  })
  if (args.json) console.log(JSON.stringify({ frames: list.length, longest, seams: all }))
  else {
    console.log(`${args.file}: ${list.length} frame(s), rows ${args.from}–${to}; longest run ${longest} px; seams (run ≥ ${args.minRun} px): ${all.length}`)
    for (const s of all.slice(0, 20)) console.log(`  ${video ? `${s.time.toFixed(2)} s ` : ''}y ${s.y}: ${s.run} px from x ${s.x}`)
  }
}
