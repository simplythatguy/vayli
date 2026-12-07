// Loopback-only helper for the on-simulator test (Modules/LiveInterpreter/tests/harness).
// Hands the app the API key from this process's environment and saves the results it posts.
// The key is never printed or written.
//   GEMINI_API_KEY=… bun tools/live-probe/harness-server.ts
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const key = process.env.GEMINI_API_KEY ?? ''
const clip = join(import.meta.dir, 'clips', `${process.env.CLIP ?? 'conversation'}.wav`)
const loads: { at: number; load1: number }[] = []
setInterval(async () => {
  const text = await new Response(Bun.spawn(['sysctl', '-n', 'vm.loadavg']).stdout).text()
  loads.push({ at: Date.now(), load1: Number(text.trim().replace(/[{}]/g, '').trim().split(/\s+/)[0]) })
  if (loads.length > 600) loads.shift()
}, 1000)
const results = join(import.meta.dir, 'results')
mkdirSync(results, { recursive: true })
Bun.serve({
  hostname: '127.0.0.1',
  port: 9877,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/config') return Response.json({ apiKey: key, clip, clipSeconds: (Bun.file(clip).size - 44) / 32_000, clipsDir: join(import.meta.dir, 'clips'), guardOff: process.env.GUARD_OFF === '1' })
    // A clip for another app (Safari) to play (Interruption harness), or a clip's part timings (Sides).
    if (url.pathname.startsWith('/clips/') && /^[\w-]+\.(wav|json)$/.test(url.pathname.slice(7))) {
      const type = url.pathname.endsWith('.json') ? 'application/json' : 'audio/wav'
      return new Response(Bun.file(join(import.meta.dir, 'clips', url.pathname.slice(7))), { headers: { 'content-type': type } })
    }
    if (url.pathname === '/result' && request.method === 'POST') {
      const file = join(results, `simulator-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
      const body = JSON.parse(await request.text()) as Record<string, unknown>
      const window = loads.slice(-120)
      body.hostLoad1 = { max: Math.max(...window.map((l) => l.load1)), samples: window }
      writeFileSync(file, JSON.stringify(body, null, 1))
      console.log(`saved ${file}`)
      return new Response('ok')
    }
    return new Response('not found', { status: 404 })
  },
})
console.log('harness server on 127.0.0.1:9877')
