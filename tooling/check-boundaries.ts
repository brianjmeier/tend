import { readdir, readFile } from "node:fs/promises"
import { resolve, relative, dirname } from "node:path"
import ts from "typescript"

const root = resolve(process.argv[2] ?? resolve(import.meta.dir, ".."))
const sources: string[] = []
const walk = async (directory: string, into: string[]): Promise<void> => {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || ["node_modules", "dist", "gen", "target"].includes(entry.name)) continue
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) await walk(path, into)
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.|\.d\.ts$/.test(entry.name) && !path.includes("test-support")) into.push(path)
  }
}
// Only a top-level root may be absent; any deeper readdir failure still fails the check.
const walkRoot = async (name: string, into: string[]): Promise<boolean> => {
  try {
    await walk(resolve(root, name), into)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
    throw error
  }
}
// Authored contexts and tooling answer only for the runtime boundary: Effect
// stays inside daemon lifecycle owners, and the authoring surface stays plain.
const runtimeOnly: string[] = []
const [hasApps, hasPackages] = await Promise.all([
  ...["apps", "packages"].map((name) => walkRoot(name, sources)),
  ...["examples", "tooling"].map((name) => walkRoot(name, runtimeOnly)),
])
// An empty walk is not a clean check.
const missing = !hasApps && !hasPackages
  ? `${root}: no apps/ or packages/ tree to check`
  : sources.length + runtimeOnly.length === 0
    ? `${root}: no source modules found under apps/, packages/, examples/ or tooling/`
    : undefined
if (missing !== undefined) {
  console.error(missing)
  process.exit(1)
}
const sourceSet = new Set(sources)
const isDaemonRuntime = (name: string) => name.startsWith("apps/daemon/src/")
const violations: string[] = []
const graph = new Map<string, string[]>()
for (const file of [...sources, ...runtimeOnly]) {
  const name = relative(root, file)
  const text = await readFile(file, "utf8")
  const syntax = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const edges: string[] = []
  const check = (specifier: string, typeOnly: boolean) => {
    if ((specifier === "effect" || specifier.startsWith("effect/")) && !isDaemonRuntime(name)) violations.push(`${name}: code outside the daemon runtime imports ${specifier}`)
    if (!sourceSet.has(file)) return
    if (specifier.startsWith("@tauri-apps/") && !name.startsWith("apps/desktop/") && !name.startsWith("apps/mobile/")) violations.push(`${name}: native implementation imports ${specifier}`)
    if (!specifier.startsWith(".")) return
    const base = resolve(dirname(file), specifier)
    const target = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((path) => sourceSet.has(path))
    if (target === undefined) return
    const targetName = relative(root, target)
    if (!typeOnly) edges.push(target)
    if (name.startsWith("packages/") && targetName.startsWith("apps/")) violations.push(`${name}: shared code imports application ${targetName}`)
    if (name.startsWith("packages/kit/") && targetName.startsWith("packages/renderer/")) violations.push(`${name}: public kit imports application renderer ${targetName}`)
    if (name.startsWith("apps/daemon/") && /^apps\/(desktop|mobile|relay)\//.test(targetName)) violations.push(`${name}: daemon imports another runtime ${targetName}`)
  }
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly === true : node.isTypeOnly
      check(node.moduleSpecifier.text, typeOnly)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      check(node.argument.literal.text, true)
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0]!)) {
      check((node.arguments[0] as ts.StringLiteral).text, false)
    }
    ts.forEachChild(node, visit)
  }
  visit(syntax)
  if (sourceSet.has(file)) graph.set(file, edges)
}
// Runtime cycles make initialization order another hidden interface.
const complete = new Set<string>(), active = new Set<string>(), trail: string[] = []
const visitGraph = (file: string): void => {
  if (active.has(file)) {
    violations.push(`Runtime cycle: ${[...trail.slice(trail.indexOf(file)), file].map((path) => relative(root, path)).join(" -> ")}`)
    return
  }
  if (complete.has(file)) return
  active.add(file); trail.push(file)
  for (const target of graph.get(file) ?? []) visitGraph(target)
  trail.pop(); active.delete(file); complete.add(file)
}
for (const source of sources) visitGraph(source)
if (violations.length) {
  console.error(violations.join("\n"))
  process.exitCode = 1
} else {
  console.log(`Architecture boundaries checked across ${sources.length + runtimeOnly.length} source modules.`)
}
