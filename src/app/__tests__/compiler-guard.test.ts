// The React Compiler the bundler runs (nitro-ui-bundler's `reactCompiler()`, oxc-transform-react) compiles a postfix
// `++`/`--` on a property in value position as a prefix one: `s.days[s.next++]` inside a hook's callback comes out
// as `s.next = s.next + 1; s.days[s.next]`, reading the next item instead of this one (backlog line 28). A local
// (`steps[i++]`) and a statement (`s.next++`) compile right.
//
// This guard runs that same compiler plugin over the app's source and fails wherever the compiler rewrote such an
// expression: it is in the source and no longer in the compiled code. Code the compiler leaves alone (plain
// functions, classes) keeps the expression and passes. The fix is a separate read and write:
// `const day = s.days[s.next]; s.next += 1`.
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

declare const Bun: { resolveSync(id: string, from: string): string }

const ROOT = join(import.meta.dir, '..', '..', '..')
const bundler = Bun.resolveSync('nitro-ui-bundler/internal', Bun.resolveSync('nitro-ui-cli/package.json', `${ROOT}/`))
const { reactCompiler } = (await import(bundler)) as { reactCompiler: () => Plugin[] }
const { parseSync } = (await import(Bun.resolveSync('rolldown/utils', bundler))) as {
  parseSync: (filename: string, code: string) => { program: Node }
}

interface Plugin {
  readonly name: string
  readonly transform?: { handler: (this: unknown, code: string, id: string) => Promise<{ code: string } | undefined> }
}
interface Node {
  readonly type: string
  readonly start: number
  readonly [key: string]: unknown
}

const compilerPlugin = reactCompiler().find((plugin) => plugin.name === 'vite:react-compiler')
if (compilerPlugin?.transform === undefined) throw new Error('The bundler no longer has its React Compiler plugin.')
const pluginContext = {
  error(message: string): never {
    throw new Error(message)
  },
  warn() {},
}

async function compile(code: string, id: string): Promise<string> {
  return (await compilerPlugin!.transform!.handler.call(pluginContext, code, id))?.code ?? code
}

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && typeof (value as Node).type === 'string'
}

/** `s.next`, `a.b[c].d`: the property's source spelling, the same in the source and the compiled code. */
function spell(node: Node): string {
  if (node.type === 'Identifier') return node.name as string
  if (node.type === 'ThisExpression') return 'this'
  if (node.type === 'MemberExpression') {
    const object = spell(node.object as Node)
    const property = node.property as Node
    return node.computed ? `${object}[${spell(property)}]` : `${object}.${property.name as string}`
  }
  if (node.type === 'Literal') return JSON.stringify(node.value)
  if (node.type === 'TSNonNullExpression' || node.type === 'ParenthesizedExpression') return spell(node.expression as Node)
  return node.type
}

/** Whether the value of `node` is used: anything but a statement of its own, a for-loop update or a non-last item of a sequence. */
function inValuePosition(node: Node, parent: Node | undefined, grandparent: Node | undefined): boolean {
  if (parent === undefined) return true
  if (parent.type === 'ExpressionStatement') return false
  if (parent.type === 'ForStatement' && parent.update === node) return false
  if (parent.type === 'SequenceExpression') {
    const items = parent.expressions as Node[]
    if (items.at(-1) !== node) return false
    return inValuePosition(parent, grandparent, undefined)
  }
  return true
}

interface Site {
  readonly text: string
  readonly offset: number
}

/** Every postfix `++`/`--` on a property whose value is used. */
function postfixOnProperties(filename: string, code: string): Site[] {
  const sites: Site[] = []
  const visit = (node: Node, parent: Node | undefined, grandparent: Node | undefined) => {
    if (node.type === 'UpdateExpression' && node.prefix === false) {
      const argument = node.argument as Node
      if (argument.type === 'MemberExpression' && inValuePosition(node, parent, grandparent)) {
        sites.push({ text: `${spell(argument)}${node.operator as string}`, offset: node.start })
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const item of value) if (isNode(item)) visit(item, node, parent)
      } else if (isNode(value)) {
        visit(value, node, parent)
      }
    }
  }
  visit(parseSync(filename, code).program, undefined, undefined)
  return sites
}

/** The postfix-on-property sites the compiler rewrote, as "file:line  text". */
async function rewrittenSites(code: string, file: string): Promise<string[]> {
  const before = postfixOnProperties(file, code)
  if (before.length === 0) return []
  const after = postfixOnProperties(file.replace(/\.tsx?$/, '.js'), await compile(code, file))
  const left = new Map<string, number>()
  for (const site of after) left.set(site.text, (left.get(site.text) ?? 0) + 1)
  const rewritten: string[] = []
  for (const site of before) {
    const remaining = left.get(site.text) ?? 0
    if (remaining > 0) {
      left.set(site.text, remaining - 1)
      continue
    }
    const line = code.slice(0, site.offset).split('\n').length
    rewritten.push(`${file}:${line}  ${site.text}`)
  }
  return rewritten
}

/** The app's bundled source: `src/` and the local modules' `src/`, without tests. */
function appSources(): string[] {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '__tests__' || entry.name === 'nitrogen') continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (/\.tsx?$/.test(entry.name) && !/\.(test|harness|d)\.tsx?$/.test(entry.name)) files.push(path)
    }
  }
  walk(join(ROOT, 'src'))
  for (const module of readdirSync(join(ROOT, 'Modules'), { withFileTypes: true })) {
    if (module.isDirectory()) walk(join(ROOT, 'Modules', module.name, 'src'))
  }
  return files
}

// The audit's repro (run/backlog-audit.md, line 28): a hook's callback taking the next day from a ref.
const REPRO = `import { useCallback, useRef } from 'react'
export function useNextDay(days: readonly string[]) {
  const s = useRef({ days, next: 0 }).current
  return useCallback(() => {
    const day = s.days[s.next++]
    return day
  }, [s])
}
`

describe('React Compiler guard', () => {
  test("the audit's repro: the compiler reads the next item, and the guard names the line", async () => {
    const compiled = await compile(REPRO, '/fixture/useNextDay.ts')
    expect(compiled).toContain('s.next = s.next + 1')
    expect(compiled).toContain('s.days[s.next]')
    expect(await rewrittenSites(REPRO, 'useNextDay.ts')).toEqual(['useNextDay.ts:5  s.next++'])
  })

  test('a separate read and write, a local index, a statement and a plain function pass', async () => {
    const fixed = REPRO.replace('const day = s.days[s.next++]', 'const day = s.days[s.next]\n    s.next += 1')
    expect(await rewrittenSites(fixed, 'useNextDay.ts')).toEqual([])
    const local = `export function useSteps(steps: number[]) { let i = 0; return steps.map(() => steps[i++]) }\n`
    expect(await rewrittenSites(local, 'useSteps.ts')).toEqual([])
    const statement = `import { useRef } from 'react'\nexport function useTick() { const s = useRef({ n: 0 }).current; return () => { s.n++ } }\n`
    expect(await rewrittenSites(statement, 'useTick.ts')).toEqual([])
    const plain = `export function nextDay(s: { days: string[]; next: number }) { return s.days[s.next++] }\n`
    expect(await rewrittenSites(plain, 'nextDay.ts')).toEqual([])
  })

  test("the compiler rewrites no postfix ++/-- on a property in the app's code", async () => {
    const found: string[] = []
    for (const path of appSources()) found.push(...(await rewrittenSites(readFileSync(path, 'utf8'), path.slice(ROOT.length + 1))))
    expect(found).toEqual([])
  }, 60_000)
})
