import type { Dirent } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import { resolve, relative, dirname } from "node:path"
import ts from "typescript"

/** The two reads the walk makes; Node's own unless a test interposes. */
export type BoundaryFilesystem = {
  readonly readdir: (path: string, options: { withFileTypes: true }) => Promise<Dirent[]>
  readonly readFile: (path: string, encoding: "utf8") => Promise<string>
}
const nodeFilesystem: BoundaryFilesystem = { readdir: (path, options) => readdir(path, options), readFile: (path, encoding) => readFile(path, encoding) }

/** What the check found: the refusal that stopped it (an empty or missing
 *  tree), the violations, and how many modules it walked. A read that fails
 *  once the walk has begun rejects — it is the check's failure. */
export type BoundaryCheck = { readonly missing?: string; readonly violations: readonly string[]; readonly modules: number }

export const checkBoundaries = async (root: string, files: BoundaryFilesystem = nodeFilesystem): Promise<BoundaryCheck> => {
  const sources: string[] = []
  const skipped = (name: string) => name.startsWith(".") || ["node_modules", "dist", "gen", "target"].includes(name)
  const isSource = (name: string, path: string) => /\.(ts|tsx)$/.test(name) && !/\.test\.|\.gate\.|\.d\.ts$/.test(name) && !path.includes("test-support")
  // Once a walk has begun, every failure is the check's failure: a directory
  // that vanishes between its listing and its own readdir must not leave the
  // rest of the tree unvisited behind a clean exit.
  const visit = async (directory: string, entries: readonly Dirent[], into: string[]): Promise<void> => {
    for (const entry of entries) {
      if (skipped(entry.name)) continue
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) await visit(path, await files.readdir(path, { withFileTypes: true }), into)
      else if (isSource(entry.name, path)) into.push(path)
    }
  }
  // Only the top-level root itself may be absent (the tree simply has no such
  // directory); its own readdir is the one read allowed to answer ENOENT.
  const walkRoot = async (name: string, into: string[]): Promise<boolean> => {
    const directory = resolve(root, name)
    let entries: Dirent[]
    try {
      entries = await files.readdir(directory, { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
      throw error
    }
    await visit(directory, entries, into)
    return true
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
  if (missing !== undefined) return { missing, violations: [], modules: 0 }
  const sourceSet = new Set(sources)
  const isDaemonRuntime = (name: string) => name.startsWith("apps/daemon/src/")
  // Diagram syntax belongs to the renderer's lazy loader, including Mermaid's
  // own scoped packages. Other modules carry the source as bounded text.
  const mermaidLoader = "packages/renderer/src/boards/mermaid-render.ts"
  const isMermaid = (specifier: string) => specifier === "mermaid" || specifier.startsWith("mermaid/") || specifier.startsWith("@mermaid-js/")
  const violations: string[] = []
  const graph = new Map<string, string[]>()
  for (const file of [...sources, ...runtimeOnly]) {
    const name = relative(root, file)
    const text = await files.readFile(file, "utf8")
    const syntax = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const edges: string[] = []
    const check = (specifier: string, typeOnly: boolean) => {
      if ((specifier === "effect" || specifier.startsWith("effect/")) && !isDaemonRuntime(name)) violations.push(`${name}: code outside the daemon runtime imports ${specifier}`)
      if (isMermaid(specifier) && name !== mermaidLoader) violations.push(`${name}: only ${mermaidLoader} may import ${specifier}`)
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
      } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require" && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0]!)) {
        // A literal CommonJS load is the same runtime dependency as an import.
        check((node.arguments[0] as ts.StringLiteral).text, false)
      }
      ts.forEachChild(node, visit)
    }
    visit(syntax)
    if (sourceSet.has(file)) graph.set(file, edges)
  }
  // SDK-03: the daemon's generic conversation code, the state document and the
// protocol speak Tend's own conversation vocabulary; an agent program's
// words — pi's frame types, commands and mode ids, Claude Code's control
// protocol and stream events, Codex's app-server methods, and OpenCode's
// Agent Client Protocol methods and updates — live in that
// program's adapter (`packages/tend/src/pi-transport.ts`,
// `packages/tend/src/claude-code-transport.ts`,
// `packages/tend/src/codex-transport.ts`, and
// `packages/tend/src/opencode-transport.ts`) and nowhere else.
const PROGRAM_VOCABULARY = /\b(extension_ui_request|extension_ui_response|agent_settled|agent_start|message_update|message_end|tool_execution_start|tool_execution_update|tool_execution_end|get_entries|get_messages|get_session_stats|get_available_models|get_available_thinking_levels|set_thinking_level|set_model|compaction_start|compaction_end|steer|follow_up|steeringMessages|followUpMessages|assistantMessageEvent|toolcall_end|control_request|control_response|control_cancel_request|can_use_tool|set_permission_mode|compact_boundary|content_block_start|content_block_delta|content_block_stop|input_json_delta|stream_event|command_lifecycle|CLAUDE_CONFIG_DIR|thread\/start|thread\/resume|thread\/fork|thread\/read|thread\/compact\/start|turn\/start|turn\/steer|turn\/interrupt|turn\/started|turn\/completed|item\/started|item\/completed|item\/agentMessage\/delta|requestApproval|requestUserInput|serverRequest\/resolved|acceptForSession|CODEX_HOME|session\/prompt|session\/update|session\/load|session\/request_permission|session\/set_config_option|agent_message_chunk|agent_thought_chunk|user_message_chunk|tool_call_update|available_commands_update|config_option_update|usage_update|OPENCODE_CONFIG_CONTENT)\b/g
const PROGRAM_FREE_ROOTS = ["apps/daemon/src/conversations/", "apps/daemon/src/state/", "packages/protocol/src/"]
const PROGRAM_VOCABULARY_CARRIED = new Map<string, string>([])
for (const file of sources) {
  const name = relative(root, file)
  if (!PROGRAM_FREE_ROOTS.some((prefix) => name.startsWith(prefix))) continue
  const words = [...new Set([...(await readFile(file, "utf8")).matchAll(PROGRAM_VOCABULARY)].map((match) => match[1]!))]
  if (words.length === 0) {
    if (PROGRAM_VOCABULARY_CARRIED.has(name)) violations.push(`${name}: carries no agent program vocabulary any more; remove its allowance`)
    continue
  }
  if (!PROGRAM_VOCABULARY_CARRIED.has(name)) violations.push(`${name}: names an agent program's vocabulary (${words.join(", ")}); a program's words belong in its transport adapter`)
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
  return { violations, modules: sources.length + runtimeOnly.length }
}

if (import.meta.main) {
  const result = await checkBoundaries(resolve(process.argv[2] ?? resolve(import.meta.dir, "..")))
  if (result.missing !== undefined) {
    console.error(result.missing)
    process.exit(1)
  }
  if (result.violations.length) {
    console.error(result.violations.join("\n"))
    process.exitCode = 1
  } else {
    console.log(`Architecture boundaries checked across ${result.modules} source modules.`)
  }
}
