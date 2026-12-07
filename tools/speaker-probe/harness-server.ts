// Loopback-only helper for the on-simulator test (Modules/SpeakerId/tests/harness): hands the app the
// replay that `run.sh replay ascend` wrote (clip paths on this Mac, which the simulator can read) and
// saves the results the app posts.
//   bun tools/speaker-probe/harness-server.ts
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const results = join(import.meta.dir, 'results')
mkdirSync(results, { recursive: true })
Bun.serve({
  hostname: '127.0.0.1',
  port: 9878,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/replay') return new Response(Bun.file(join(results, 'replay-ascend.json')), { headers: { 'content-type': 'application/json' } })
    if (url.pathname === '/result' && request.method === 'POST') {
      const file = join(results, `simulator-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
      writeFileSync(file, await request.text())
      console.log(`saved ${file}`)
      return new Response('ok')
    }
    return new Response('not found', { status: 404 })
  },
})
console.log('speaker harness server on 127.0.0.1:9878')
