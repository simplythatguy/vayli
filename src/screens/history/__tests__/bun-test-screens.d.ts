// bun:test matchers the History and Settings tests use beyond src/core/__tests__/bun-test.d.ts.
// Ambient module declarations merge, so this only adds.
declare module 'bun:test' {
  interface Matchers {
    toMatchObject(expected: object): void
  }
}
