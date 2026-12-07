// Minimal types for bun:test so tests typecheck under the app's Hermes-only tsconfig
// (which has no Node or Bun globals).
declare module 'bun:test' {
  interface Matchers {
    readonly not: Matchers
    toBe(expected: unknown): void
    toEqual(expected: unknown): void
    toStrictEqual(expected: unknown): void
    toBeLessThan(expected: number): void
    toBeLessThanOrEqual(expected: number): void
    toBeGreaterThan(expected: number): void
    toBeGreaterThanOrEqual(expected: number): void
    toBeCloseTo(expected: number, digits?: number): void
    toContain(expected: unknown): void
    toBeUndefined(): void
    toBeDefined(): void
    toBeNull(): void
    toBeTrue(): void
    toBeFalse(): void
    toHaveLength(expected: number): void
    toMatch(expected: RegExp | string): void
    toThrow(expected?: RegExp | string): void
  }
  export function describe(name: string, body: () => void): void
  export function test(name: string, body: () => void | Promise<void>, timeout?: number): void
  export namespace test {
    function skipIf(condition: boolean): (name: string, body: () => void | Promise<void>, timeout?: number) => void
  }
  export function beforeEach(body: () => void): void
  export function expect(actual: unknown): Matchers
}
