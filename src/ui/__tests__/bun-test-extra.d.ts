// The few bun:test and Node module APIs the UI tests use beyond src/core/__tests__/bun-test.d.ts.
// Ambient module declarations merge, so this only adds; the app's Hermes tsconfig has no Bun or Node types.
declare module 'bun:test' {
  export function beforeAll(body: () => void | Promise<void>): void
  export const mock: { module(specifier: string, factory: () => unknown): void }
}

declare module 'node:module' {
  export function createRequire(from: string): { (id: string): unknown; resolve(id: string): string }
}

interface ImportMeta {
  readonly url: string
}

declare module 'node:fs' {
  export function readdirSync(path: string, options: { withFileTypes: true }): { name: string; isDirectory(): boolean }[]
  export function readFileSync(path: string, encoding: 'utf8'): string
}

declare module 'node:path' {
  export function join(...parts: string[]): string
}

interface ImportMeta {
  /** Bun: the directory of this file. */
  readonly dir: string
}
