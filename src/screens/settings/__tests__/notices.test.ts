import { describe, expect, test } from 'bun:test'
import { REQUIRED_ATTRIBUTION } from '../notices'

declare const Bun: { file(path: string): { text(): Promise<string> } }

describe('About', () => {
  test('shows the attribution NOTICE.md requires, word for word', async () => {
    const notice = await Bun.file(new URL('../../../assets/dict/NOTICE.md', import.meta.url).pathname).text()
    expect(notice).toContain(`"${REQUIRED_ATTRIBUTION}"`)
  })
})
