// Bun's node:fs as the arrivals extractor uses it (the app's own types do not include Node).
declare module 'node:fs' {
  export function writeFileSync(path: string, data: string): void
}
