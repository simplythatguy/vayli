// bun:test matchers and hooks the History and Settings tests use beyond src/core/__tests__/bun-test.d.ts.
// Ambient module declarations merge, so this only adds.
declare module 'bun:test' {
  interface Matchers {
    toMatchObject(expected: object): void
  }
  export function afterEach(body: () => void): void
  export function afterAll(body: () => void): void
}
