/**
 * Daemon runtime ownership gate (docs/daemon-runtime-ownership.md).
 *
 * One daemon runtime is created at bootstrap; every other owner takes a scope
 * from it. This gate refuses any daemon source outside `apps/daemon/src/runtime`
 * that creates or captures an Effect runtime of its own, or detaches background
 * work outside a scope. The allowances below are the whole list of exceptions:
 * the daemon's own bootstrap, the two standalone maintenance runtimes, and the
 * owners still pending migration. An allowance that no longer matches fails the
 * gate, so the list ratchets down and never quietly grandfathers new uses.
 */
import { readdir, readFile } from "node:fs/promises"
import { relative, resolve } from "node:path"
import ts from "typescript"

const root = resolve(import.meta.dir, "..")
const DAEMON_SOURCE = "apps/daemon/src/"
const RUNTIME_OWNER = "apps/daemon/src/runtime/"

export type RuntimeOwnershipAllowance = {
  /** Repository-relative daemon source path. */
  readonly file: string
  /** The exact patterns this file may use; each must still occur. */
  readonly allow: readonly string[]
  /** The inventory row or decision that justifies the allowance. */
  readonly reason: string
}

/** Patterns that create, capture or derive an Effect runtime. */
const OWN_RUNTIME = new Set([
  "Effect.runPromise", "Effect.runPromiseExit", "Effect.runSync", "Effect.runSyncExit",
  "Effect.runCallback", "Effect.runtime",
  "Runtime.runPromise", "Runtime.runPromiseExit", "Runtime.runSync", "Runtime.runSyncExit",
  "Runtime.runCallback", "Runtime.make", "Runtime.defaultRuntime",
  "ManagedRuntime.make", "Layer.toRuntime", "Layer.toRuntimeWithMemoMap",
  "createDaemonRuntime",
])

/** Patterns that start background work no scope owns. */
const DETACHED_WORK = new Set(["Effect.runFork", "Runtime.runFork", "Effect.forkDaemon"])

const EFFECT_MODULES = new Set(["Effect", "Runtime", "ManagedRuntime", "Layer"])

/** The daemon's one runtime and the two standalone maintenance runtimes. */
export const standaloneRuntimes: readonly RuntimeOwnershipAllowance[] = [
  {
    file: "apps/daemon/src/bootstrap/daemon-sidecar.ts",
    allow: ["createDaemonRuntime"],
    reason: "Bootstrap creates and disposes the one daemon runtime (EFF-02; ADR 2026-09-05-daemon-effect-runtime).",
  },
  {
    file: "apps/daemon/src/machines/remote-maintenance-bootstrap-ssh.ts",
    allow: ["createDaemonRuntime"],
    reason: "Standalone maintenance entry point: the owner inventory keeps remote maintenance on its own bounded lifetime and never folds one-off remote utilities into daemon restart policy.",
  },
  {
    file: "apps/daemon/src/machines/remote-user-service-upgrade.ts",
    allow: ["createDaemonRuntime"],
    reason: "Standalone maintenance entry point: the owner inventory keeps the user-service upgrade on its own bounded lifetime, separate from the running daemon.",
  },
]

/** Owners the checklist still marks pending; each entry names what a later
 * pass replaces. Remove the entry with the migration. */
export const pendingOwners: readonly RuntimeOwnershipAllowance[] = [
  {
    file: "apps/daemon/src/machines/machine-ssh.ts",
    allow: ["Effect.runtime", "Runtime.runSync", "Runtime.runPromise"],
    reason: "Pending SSH/provisioner owner (EFF-04): captures the daemon fiber's runtime to derive executors for pool callbacks; work is forked into owned scopes. A later pass hands the pool a DaemonScope instead.",
  },
  {
    file: "apps/daemon/src/machines/machine-files.ts",
    allow: ["Effect.runSync"],
    reason: "Pending maintenance/transfer owner (EFF-05): synchronous Queue allocation on the default runtime; no fiber outlives the call.",
  },
  {
    file: "apps/daemon/src/sessions/inbox.ts",
    allow: ["Effect.runSync"],
    reason: "Pending wait/attachment owner (EFF-04): synchronous Queue allocation on the default runtime; no fiber outlives the call.",
  },
  {
    file: "apps/daemon/src/state/durable-document.ts",
    allow: ["Effect.runSync"],
    reason: "Pending durable-writer owner (EFF-05): synchronous Queue allocation on the default runtime; no fiber outlives the call.",
  },
  {
    file: "apps/daemon/src/phone/phone-gateway.ts",
    allow: ["Effect.runSync"],
    reason: "Pending phone/wire owner (EFF-05): synchronous Queue allocation on the default runtime; no fiber outlives the call.",
  },
]

export type SourceText = { readonly path: string; readonly text: string }

type Use = { readonly pattern: string; readonly line: number }

/** Every forbidden pattern a source uses, resolved through its imports so an
 * aliased or module-path import cannot slip past the name. */
const findUses = (source: SourceText): Use[] => {
  const syntax = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true)
  const moduleBindings = new Map<string, string>()
  const memberBindings = new Map<string, string>()
  const bindModule = (local: string, module: string) => { if (EFFECT_MODULES.has(module)) moduleBindings.set(local, module) }
  for (const statement of syntax.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const specifier = statement.moduleSpecifier.text
    const clause = statement.importClause
    if (clause === undefined || clause.isTypeOnly) continue
    const bindings = clause.namedBindings
    if (specifier === "effect" && bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (element.isTypeOnly) continue
        bindModule(element.name.text, (element.propertyName ?? element.name).text)
      }
    } else if (specifier.startsWith("effect/")) {
      const module = specifier.slice("effect/".length)
      if (bindings !== undefined && ts.isNamespaceImport(bindings)) bindModule(bindings.name.text, module)
      else if (bindings !== undefined && EFFECT_MODULES.has(module)) {
        for (const element of bindings.elements) {
          if (!element.isTypeOnly) memberBindings.set(element.name.text, `${module}.${(element.propertyName ?? element.name).text}`)
        }
      }
    } else if (/(^|\/)daemon-runtime$/.test(specifier) && bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (!element.isTypeOnly && (element.propertyName ?? element.name).text === "createDaemonRuntime") {
          memberBindings.set(element.name.text, "createDaemonRuntime")
        }
      }
    }
  }
  const uses: Use[] = []
  const record = (pattern: string, node: ts.Node) => {
    if (!OWN_RUNTIME.has(pattern) && !DETACHED_WORK.has(pattern)) return
    uses.push({ pattern, line: syntax.getLineAndCharacterOfPosition(node.getStart(syntax)).line + 1 })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const module = moduleBindings.get(node.expression.text)
      if (module !== undefined) record(`${module}.${node.name.text}`, node)
    } else if (ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
      && !ts.isImportSpecifier(node.parent)) {
      const pattern = memberBindings.get(node.text)
      if (pattern !== undefined) record(pattern, node)
    }
    ts.forEachChild(node, visit)
  }
  visit(syntax)
  return uses
}

const describe = (pattern: string) =>
  DETACHED_WORK.has(pattern) ? `${pattern} detaches background work outside a scope` : `${pattern} creates its own Effect runtime`

/** Violations for the given daemon sources; empty when the tree is clean. */
export const checkRuntimeOwnership = (
  sources: readonly SourceText[],
  allowances: readonly RuntimeOwnershipAllowance[] = [...standaloneRuntimes, ...pendingOwners],
): string[] => {
  const violations: string[] = []
  const byFile = new Map(allowances.map((allowance) => [allowance.file, allowance]))
  const seen = new Set<string>()
  for (const source of sources) {
    if (!source.path.startsWith(DAEMON_SOURCE) || source.path.startsWith(RUNTIME_OWNER)) continue
    seen.add(source.path)
    const allowance = byFile.get(source.path)
    const allowed = new Set(allowance?.allow ?? [])
    const used = new Set<string>()
    for (const use of findUses(source)) {
      used.add(use.pattern)
      if (allowed.has(use.pattern)) continue
      violations.push(`${source.path}:${use.line}: ${describe(use.pattern)}; take a scope from the daemon runtime instead`)
    }
    for (const pattern of allowed) {
      if (!used.has(pattern)) violations.push(`${source.path}: stale allowance for ${pattern}; remove it from tooling/check-runtime-ownership.ts`)
    }
  }
  for (const allowance of allowances) {
    if (!seen.has(allowance.file)) violations.push(`${allowance.file}: allowance names a daemon source that was not checked; remove or correct it`)
  }
  return violations
}

/** Production daemon sources, tests and test support excluded. */
export const collectDaemonSources = async (): Promise<SourceText[]> => {
  const files: string[] = []
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || ["node_modules", "dist", "gen", "target"].includes(entry.name)) continue
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) await walk(path)
      else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.|\.d\.ts$/.test(entry.name) && !path.includes("test-support")) files.push(path)
    }
  }
  await walk(resolve(root, DAEMON_SOURCE))
  files.sort()
  return Promise.all(files.map(async (file) => ({ path: relative(root, file), text: await readFile(file, "utf8") })))
}

if (import.meta.main) {
  const sources = await collectDaemonSources()
  const violations = checkRuntimeOwnership(sources)
  if (violations.length) {
    console.error(violations.join("\n"))
    process.exitCode = 1
  } else {
    console.log(`Daemon runtime ownership checked across ${sources.length} daemon modules (${standaloneRuntimes.length} standalone runtimes, ${pendingOwners.length} pending owners).`)
  }
}
