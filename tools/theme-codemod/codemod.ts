// Theme codemod (docs/design/light-appearance.md section 5): moves every `color.<role>` read from the old single
// dark `color` export to the active scheme.
//
//   bun tools/theme-codemod/codemod.ts            dry run: prints what it would do and what it cannot
//   bun tools/theme-codemod/codemod.ts --write    rewrites the files
//
// Run from Ting/. What it does, per file under src/ui, src/screens, src/app and src/App.tsx:
// - In a React component (a function whose name starts with a capital, or the function passed to `memo` /
//   `forwardRef`), `color.x` becomes `c.x`, and `const c = useColors()` is added as the component's first
//   statement. The import of `color` from the tokens becomes `useColors` from `src/theme/scheme`.
// - In a custom hook (`useX`) the same.
// - Anything else (module scope, a plain helper, a class) is left untouched and listed as "by hand", with the
//   enclosing function's name, so the remaining work is a closed list.
// - `typeof color` and `keyof typeof color` become `Colors` and `ColorRole` everywhere.
// It is idempotent: a second run finds nothing to do.

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()
const WRITE = process.argv.includes('--write')
const SCAN = ['src/ui', 'src/screens', 'src/app', 'src/App.tsx']
const HOOK_NAME = 'c'

interface Report {
  file: string
  converted: number
  depsExtended: number
  manual: { line: number; where: string; text: string }[]
}

function walk(path: string, out: string[]): void {
  const full = join(ROOT, path)
  const stat = statSync(full)
  if (stat.isFile()) {
    if (/\.(ts|tsx)$/.test(path) && !path.endsWith('.d.ts')) out.push(path)
    return
  }
  for (const name of readdirSync(full)) walk(join(path, name), out)
}

/** The import specifier from `file` to `src/theme/scheme`. */
function schemeSpecifier(file: string): string {
  const rel = relative(dirname(join(ROOT, file)), join(ROOT, 'src/theme/scheme'))
  return rel.startsWith('.') ? rel : `./${rel}`
}

type Fn = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration

function fnName(fn: Fn): string | undefined {
  if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) && fn.name) return fn.name.text
  if (ts.isMethodDeclaration(fn) && ts.isIdentifier(fn.name)) return fn.name.text
  const parent = fn.parent
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text
  // memo(function X() {}) / memo(() => …) assigned to a const
  if (ts.isCallExpression(parent)) {
    const callee = parent.expression.getText()
    if (/^(memo|forwardRef|React\.memo|React\.forwardRef)$/.test(callee)) {
      const decl = parent.parent
      if (ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name)) return decl.name.text
      return 'memo'
    }
  }
  return undefined
}

/** A function that may call hooks: a component (capitalised, or wrapped in memo/forwardRef) or a `useX` hook. */
function isHookScope(fn: Fn): boolean {
  if (ts.isMethodDeclaration(fn)) return false
  const parent = fn.parent
  if (ts.isCallExpression(parent) && /^(memo|forwardRef|React\.memo|React\.forwardRef)$/.test(parent.expression.getText())) return true
  const name = fnName(fn)
  if (name === undefined) return false
  return /^[A-Z]/.test(name) || /^use[A-Z]/.test(name)
}

function enclosingFunctions(node: ts.Node): Fn[] {
  const out: Fn[] = []
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n)) out.push(n)
  }
  return out
}

interface Edit {
  start: number
  end: number
  text: string
}

function processFile(file: string): { report: Report; output?: string } {
  const source = readFileSync(join(ROOT, file), 'utf8')
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const report: Report = { file, converted: 0, depsExtended: 0, manual: [] }
  const edits: Edit[] = []

  // Is `color` imported from the tokens module in this file?
  let tokensImport: ts.ImportDeclaration | undefined
  let colorSpec: ts.ImportSpecifier | undefined
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
    if (!/theme\/tokens$/.test(stmt.moduleSpecifier.text)) continue
    const named = stmt.importClause?.namedBindings
    if (!named || !ts.isNamedImports(named)) continue
    const spec = named.elements.find((e) => (e.propertyName ?? e.name).text === 'color' && e.name.text === 'color')
    if (spec) {
      tokensImport = stmt
      colorSpec = spec
    }
  }
  if (!tokensImport || !colorSpec) return { report }

  const needHook = new Set<Fn>()
  const depsToExtend = new Set<ts.ArrayLiteralExpression>()
  let manualLeft = 0
  let typeUses = 0

  const visit = (node: ts.Node): void => {
    // `typeof color` (type position)
    if (ts.isTypeQueryNode(node) && ts.isIdentifier(node.exprName) && node.exprName.text === 'color') {
      const parent = node.parent
      if (ts.isTypeOperatorNode(parent) && parent.operator === ts.SyntaxKind.KeyOfKeyword) {
        edits.push({ start: parent.getStart(sf), end: parent.getEnd(), text: 'ColorRole' })
      } else {
        edits.push({ start: node.getStart(sf), end: node.getEnd(), text: 'Colors' })
      }
      typeUses++
      return
    }
    // `typeof color.x` / indexed access on typeof color: leave to by-hand
    if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && ts.isIdentifier(node.expression) && node.expression.text === 'color') {
      const fns = enclosingFunctions(node)
      const scope = fns.find(isHookScope)
      // Only convert when the nearest hook scope is the component itself or the read sits in a closure inside it
      // (an event handler or memo callback closes over `c`, which is the current scheme at that render).
      if (scope !== undefined) {
        needHook.add(scope)
        edits.push({ start: node.expression.getStart(sf), end: node.expression.getEnd(), text: HOOK_NAME })
        report.converted++
        // Inside a memoised callback or effect of that scope: `c` joins its dependency list, or the value would
        // keep the old scheme's colour after a flip.
        for (const fn of fns) {
          if (fn === scope) break
          const call = fn.parent
          if (!ts.isCallExpression(call) || call.arguments[0] !== fn) continue
          if (!/^(React\.)?(useMemo|useCallback|useEffect|useLayoutEffect)$/.test(call.expression.getText(sf))) continue
          const deps = call.arguments[1]
          if (deps && ts.isArrayLiteralExpression(deps) && !deps.elements.some((e) => e.getText(sf) === HOOK_NAME)) {
            depsToExtend.add(deps)
          } else if (!deps) {
            const { line } = sf.getLineAndCharacterOfPosition(call.getStart(sf))
            report.manual.push({ line: line + 1, where: 'hook without a dependency list', text: call.getText(sf).slice(0, 90).replace(/\s+/g, ' ') })
          }
        }
      } else {
        const where = fns.length > 0 ? (fnName(fns[0]!) ?? '<anonymous>') : '<module>'
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
        report.manual.push({ line: line + 1, where, text: node.parent.getText(sf).slice(0, 90).replace(/\s+/g, ' ') })
        manualLeft++
      }
      return
    }
    // A bare `color` value (passed as an object): by hand
    if (ts.isIdentifier(node) && node.text === 'color' && node !== colorSpec!.name && node !== colorSpec!.propertyName) {
      const parent = node.parent
      const isPropName = (ts.isPropertyAccessExpression(parent) && parent.name === node) || ts.isPropertyAssignment(parent) && parent.name === node || ts.isShorthandPropertyAssignment(parent) || ts.isJsxAttribute(parent) || ts.isPropertySignature(parent) || ts.isParameter(parent) || ts.isBindingElement(parent) || ts.isPropertyDeclaration(parent)
      if (!isPropName && !ts.isImportSpecifier(parent)) {
        // a local named `color` (a prop or parameter) shadows the import: only count it if no declaration in scope
        const declaredLocally = enclosingFunctions(node).some((fn) => fn.parameters.some((p) => p.getText(sf).match(/\bcolor\b/)) || /\b(const|let)\s+color\b|\{[^}]*\bcolor\b[^}]*\}\s*=/.test(fn.body?.getText(sf) ?? ''))
        if (!declaredLocally) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
          report.manual.push({ line: line + 1, where: 'bare `color`', text: parent.getText(sf).slice(0, 90).replace(/\s+/g, ' ') })
          manualLeft++
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)

  if (report.converted === 0 && typeUses === 0) return { report }

  for (const deps of depsToExtend) {
    const end = deps.getEnd() - 1 // before `]`
    edits.push({ start: end, end, text: deps.elements.length === 0 ? HOOK_NAME : `, ${HOOK_NAME}` })
    report.depsExtended++
  }

  // Insert `const c = useColors()` as each hook scope's first statement (or turn an expression body into a block).
  for (const fn of needHook) {
    const body = fn.body
    if (!body) continue
    if (ts.isBlock(body)) {
      const already = body.statements.some((s) => /const c = useColors\(\)/.test(s.getText(sf)))
      if (already) continue
      const first = body.statements[0]
      const indent = first ? ' '.repeat(sf.getLineAndCharacterOfPosition(first.getStart(sf)).character) : '  '
      const at = first ? first.getStart(sf) : body.getStart(sf) + 1
      edits.push({ start: at, end: at, text: first ? `const ${HOOK_NAME} = useColors()\n${indent}` : `\n${indent}const ${HOOK_NAME} = useColors()\n` })
    } else {
      // Expression body: wrap. Expression edits inside it are applied to the same text, so rebuild it here.
      const startCol = sf.getLineAndCharacterOfPosition(fn.getStart(sf)).character
      const indent = ' '.repeat(startCol + 2)
      edits.push({ start: body.getStart(sf), end: body.getStart(sf), text: `{\n${indent}const ${HOOK_NAME} = useColors()\n${indent}return (` })
      edits.push({ start: body.getEnd(), end: body.getEnd(), text: `)\n${' '.repeat(startCol)}}` })
    }
  }

  // Imports: drop `color` from the tokens import (unless something by hand still reads it); add the scheme import.
  const named = tokensImport.importClause!.namedBindings as ts.NamedImports
  if (manualLeft === 0) {
    const others = named.elements.filter((e) => e !== colorSpec)
    if (others.length === 0 && !tokensImport.importClause!.name) {
      edits.push({ start: tokensImport.getStart(sf), end: tokensImport.getEnd() + (source[tokensImport.getEnd()] === '\n' ? 1 : 0), text: '' })
    } else {
      const text = others.map((e) => e.getText(sf)).join(', ')
      edits.push({ start: named.getStart(sf), end: named.getEnd(), text: `{ ${text} }` })
    }
  }
  const wants = [report.converted > 0 ? 'useColors' : null, ...(typeUses > 0 ? ['type Colors', 'type ColorRole'] : [])].filter((x): x is string => x !== null)
  const usedTypes = wants.filter((w) => !w.startsWith('type ') || source.includes(w === 'type Colors' ? 'typeof color' : 'keyof typeof color'))
  if (usedTypes.length > 0 && !source.includes(`from '${schemeSpecifier(file)}'`)) {
    edits.push({ start: tokensImport.getEnd(), end: tokensImport.getEnd(), text: `\nimport { ${usedTypes.join(', ')} } from '${schemeSpecifier(file)}'` })
  }

  edits.sort((a, b) => b.start - a.start || b.end - a.end)
  let output = source
  for (const e of edits) output = output.slice(0, e.start) + e.text + output.slice(e.end)
  return { report, output }
}

const files: string[] = []
for (const p of SCAN) walk(p, files)
let converted = 0
let manual = 0
const touched: string[] = []
for (const file of files.sort()) {
  const { report, output } = processFile(file)
  converted += report.converted
  manual += report.manual.length
  if (output !== undefined && report.converted + report.manual.length > 0) touched.push(file)
  if (report.converted > 0 || report.manual.length > 0) {
    console.log(`${file}: ${report.converted} converted${report.depsExtended ? `, ${report.depsExtended} dependency lists extended` : ''}${report.manual.length ? `, ${report.manual.length} by hand` : ''}`)
    for (const m of report.manual) console.log(`    l.${m.line} in ${m.where}: ${m.text}`)
  }
  if (WRITE && output !== undefined) writeFileSync(join(ROOT, file), output)
}
console.log(`\n${converted} converted automatically in ${touched.length} files; ${manual} left by hand.${WRITE ? '' : ' (dry run; --write to apply)'}`)
