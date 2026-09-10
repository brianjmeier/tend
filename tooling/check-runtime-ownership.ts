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
 *
 * The same gate carries the error-model rules (CS-02, "the error-reporting
 * rule" in the same document): a failure must reach an owner, never vanish.
 *
 * - Rule A — a scope's `close()`, `retire()` or `stop()` is never silenced: not
 *   a bare `void x.close()`, not `.catch(() => undefined)`. A drain joined
 *   inside a `catch` clause or `finally` block is owned by shape: the primary
 *   error keeps precedence and the parent scope retains the drain failure. A
 *   drain inside `Promise.all([...])` (or `allSettled`/`race`/`any`) is judged
 *   by what happens to the combinator's promise.
 * - Rule B — a statement-level `void call()` is owned: a `.catch(handler)` or a
 *   two-armed `.then` reports its rejection. Owned by shape, not by file: a
 *   pre-observed promise (`void deferred.promise.catch(() => undefined)`,
 *   `void running.catch(() => {})`) and an existence probe
 *   (`void lstat(path).catch(() => undefined)`).
 * - Rule C — `Effect.promise` and `Effect.async` outside `runtime/` are
 *   hand-written foreign boundaries; `runtime/foreign-work.ts` replaces them.
 *   Holding a pre-observed deferred inside a fiber,
 *   `Effect.promise(() => settled.promise)`, is owned by shape.
 * - Rule D — bootstrap installs both `process.on("unhandledRejection")` and
 *   `process.on("uncaughtException")`: directly, or through one call that
 *   hands `process` to a function imported from a sibling daemon module
 *   (`installFatalHandlers({ process, … })`), whose body must then install
 *   both on that parameter. The gate follows exactly that one hop.
 *
 * A remaining site is carried by an `ErrorModelAllowance` with its exact
 * count. A site beyond the count fails; a site removed makes the count stale
 * and fails until it is ratcheted down; a file with no site left fails until
 * the row is removed. Rule C's rows sit beside the owner checklist's pending
 * rows (EFF-04/05) so the two ratchet together.
 */
import { readdir, readFile } from "node:fs/promises"
import { posix, relative, resolve } from "node:path"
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

/** Hand-written foreign boundaries (rule C); `runtime/foreign-work.ts` replaces them. */
const FOREIGN_BOUNDARY = new Set(["Effect.promise", "Effect.async"])

/** Methods that drain a scope or an owner built on one (rule A). */
const DRAIN_METHODS = new Set(["close", "retire", "stop"])

/** Existence probes whose rejection is the answer (rule B shape). */
const PROBE_CALLS = new Set(["lstat", "stat", "access"])

/** `Promise.all([x.close(), …])` and its siblings: a drain inside the array
 * is owned or silenced by what happens to the combinator's promise. */
const PROMISE_COMBINATORS = new Set(["all", "allSettled", "race", "any"])

const BOOTSTRAP = "apps/daemon/src/bootstrap/daemon-sidecar.ts"
const PROCESS_HANDLERS = ["unhandledRejection", "uncaughtException"] as const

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

export type ErrorModelPattern = "silent drain" | "unowned void" | "Effect.promise" | "Effect.async"

export type ErrorModelAllowance = {
  /** Repository-relative daemon source path. */
  readonly file: string
  /** Which rule the sites break: A (`silent drain`), B (`unowned void`), C (the two boundaries). */
  readonly pattern: ErrorModelPattern
  /** The exact number of sites still pending; the gate refuses more and reports fewer. */
  readonly count: number
  /** The owner checklist row or decision that justifies carrying the sites. */
  readonly reason: string
}

/** Sites the error-model rules still carry. Add a row only with its checklist
 * row; ratchet the count with every site you own; remove the row at zero. */
export const errorModelAllowances: readonly ErrorModelAllowance[] = [
  // Rule A — a drain whose failure the gate cannot see reaching its owner.
  {
    file: "apps/daemon/src/machines/machine-ssh.ts", pattern: "silent drain", count: 1,
    reason: "Pending SSH/provisioner owner (EFF-04): the closeAdmission `void stop()` runs the memoized stop whose failure is latched in `shutdownFailure` and rethrown to every `stop()` caller through the pre-observed `stopping` promise.",
  },
  // Rule B — fire-and-forget calls whose rejection is owned somewhere the gate cannot follow.
  {
    file: "apps/daemon/src/agents/pi-extension.ts", pattern: "unowned void", count: 2,
    reason: "Outside the daemon runtime by the ADR (runs in the Pi host): `refresh(current, false)` catches its own failure and schedules the retry; only `reportFailure` calls surface it.",
  },
  {
    file: "apps/daemon/src/contexts/context-hosting.ts", pattern: "unowned void", count: 1,
    reason: "Pending hosting owner (EFF-03/04): `settled` maps both arms of the poll pass before the fiber is resumed, so the void-ed then cannot reject; the adapter moves to foreignPromise with the hosting pass.",
  },
  {
    file: "apps/daemon/src/contexts/managed-work.ts", pattern: "unowned void", count: 1,
    reason: "Managed-work teardown diagnostic: `diagnose` is authored-facing and must never replace or delay the primary outcome, so its rejection is deliberately dropped after the primary error is preserved (rebuild plan §5, managed work).",
  },
  {
    file: "apps/daemon/src/conversations/pi-rpc-client.ts", pattern: "unowned void", count: 2,
    reason: "Pending conversation owner (EFF-04): the reader `cancel` memoizes its cancellation and records its failure through `recordFailure`, which the client's close reports; the void calls only trigger it.",
  },
  {
    file: "apps/daemon/src/machines/machine-ssh.ts", pattern: "unowned void", count: 2,
    reason: "Pending SSH/provisioner owner (EFF-04): `retirement` is returned to its caller, who owns it, and the latched arm keeps a failed retirement from clearing custody; `exitObserved` maps its failure to an outcome before the void-ed then.",
  },
  {
    file: "apps/daemon/src/machines/provision-lock-lease.ts", pattern: "unowned void", count: 1,
    reason: "Caller-owned lease bracket (checklist: done): `drained` is `completed.then(() => undefined)` over a promise that maps both arms, so the finally hook cannot reject; the caller awaits `completed`.",
  },
  {
    file: "apps/daemon/src/phone/phone-gateway.ts", pattern: "unowned void", count: 2,
    reason: "Pending phone/wire owner (EFF-05): `cancelInput` and `finish` record their failure in `cleanupFailure`, which the request's settlement rethrows, and pre-observe their own promise; the void calls only start them.",
  },
  {
    file: "apps/daemon/src/sessions/terminal-runtime.ts", pattern: "unowned void", count: 2,
    reason: "Pending terminal owner (EFF-04): the operation result's rejection is delivered to the spawn's caller through `terminalSpawnResult`, and `attemptOrphanCleanup` reports each attempt itself and never rejects.",
  },
  {
    file: "apps/daemon/src/transport/daemon-channel-client.ts", pattern: "unowned void", count: 3,
    reason: "Pending wait/attachment owner (EFF-04): each `cancel` memoizes and pre-observes the reader cancellation it returns, and the reader's own failure is the request's failure; the void calls only start it.",
  },
  {
    file: "apps/daemon/src/transport/daemon-server.ts", pattern: "unowned void", count: 2,
    reason: "Pending wait/attachment owner (EFF-04): `cancelBody` records its failure in `lifetime.cleanupFailure`, which the RPC handler rethrows after the reply, and resolves false instead of rejecting.",
  },
  // Rule C — hand-written foreign boundaries, one row per pending checklist row.
  {
    file: "apps/daemon/src/contexts/context-discovery-worker-client.ts", pattern: "Effect.promise", count: 2,
    reason: "Pending discovery owner (checklist row): the worker's reader adapters move to foreignPromise with the discovery pass.",
  },
  {
    file: "apps/daemon/src/contexts/context-hosting.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending hosting owner (checklist row): the source poll's settlement adapter moves to foreignPromise with the hosting pass.",
  },
  {
    file: "apps/daemon/src/contexts/context-hosting.ts", pattern: "Effect.async", count: 2,
    reason: "Pending hosting owner (checklist row): the poll observer and the raw timer wait move to foreignPromise/foreignCallback with the hosting pass.",
  },
  {
    file: "apps/daemon/src/contexts/managed-work.ts", pattern: "Effect.promise", count: 1,
    reason: "Managed-work teardown driver (checklist: done): the interruptible wait on an authored cleanup promise is raced against the injected-timer bound and cannot be cancelled further; nothing to join.",
  },
  {
    file: "apps/daemon/src/conversations/pi-rpc-client.ts", pattern: "Effect.promise", count: 2,
    reason: "Pending conversation owner (checklist row): the reader consumption and exit observation adapters move to foreignPromise with the child's kill as the cancel.",
  },
  {
    file: "apps/daemon/src/machines/machine-files.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending maintenance/transfer owner (EFF-05): the transfer worker's request adapter moves to foreignPromise with the transfer pass.",
  },
  {
    file: "apps/daemon/src/machines/machine-provisioner.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending SSH/provisioner owner (EFF-04): the deployment drain adapter moves to foreignPromise with the provisioner pass.",
  },
  {
    file: "apps/daemon/src/machines/machine-ssh.ts", pattern: "Effect.promise", count: 4,
    reason: "Pending SSH/provisioner owner (EFF-04): pool command/answer adapters move to foreignPromise once the pool takes a DaemonScope.",
  },
  {
    file: "apps/daemon/src/machines/machine-ssh.ts", pattern: "Effect.async", count: 2,
    reason: "Pending SSH/provisioner owner (EFF-04): master exit and run adapters move to foreignCallback once the pool takes a DaemonScope.",
  },
  {
    file: "apps/daemon/src/machines/remote-context-ownership.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending remote owner (EFF-04 remote pass): the serialized ownership request adapter moves to foreignPromise.",
  },
  {
    file: "apps/daemon/src/machines/remote-contexts.ts", pattern: "Effect.promise", count: 2,
    reason: "Pending remote owner (EFF-04 remote pass): the coordinator's serialized request adapters move to foreignPromise.",
  },
  {
    file: "apps/daemon/src/machines/remote-hosting.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending remote owner (EFF-04 remote pass): the controller's request adapter moves to foreignPromise.",
  },
  {
    file: "apps/daemon/src/machines/remote-machine-supervisor.ts", pattern: "Effect.promise", count: 2,
    reason: "Pending supervisor owner (checklist row): connection and stream request adapters move to foreignPromise.",
  },
  {
    file: "apps/daemon/src/machines/remote-machine-supervisor.ts", pattern: "Effect.async", count: 1,
    reason: "Pending supervisor owner (checklist row): the connection adapter moves to foreignCallback.",
  },
  {
    file: "apps/daemon/src/phone/device-sessions.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending phone/wire owner (EFF-05): the device lease adapter moves to foreignPromise with the phone pass.",
  },
  {
    file: "apps/daemon/src/phone/phone-gateway.ts", pattern: "Effect.promise", count: 2,
    reason: "Pending phone/wire owner (EFF-05): the transition worker and request answer adapters move to foreignPromise with the phone pass.",
  },
  {
    file: "apps/daemon/src/phone/sealed-door.ts", pattern: "Effect.promise", count: 2,
    reason: "Pending phone/wire owner (EFF-05): the seal's receive and send loops move to foreignPromise with the phone pass.",
  },
  {
    file: "apps/daemon/src/sessions/inbox.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending wait/attachment owner (EFF-04): the inbox worker's request adapter moves to foreignPromise.",
  },
  {
    file: "apps/daemon/src/sessions/session-host.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending session owner (checklist row): the hook run adapter moves to foreignPromise with the session pass.",
  },
  {
    file: "apps/daemon/src/sessions/session-host.ts", pattern: "Effect.async", count: 2,
    reason: "Pending session owner (checklist row): the hook deadline and run adapters move to foreignCallback with the session pass.",
  },
  {
    file: "apps/daemon/src/state/durable-document.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending durable-writer owner (EFF-05): the writer queue's request adapter moves to foreignPromise with the writer pass.",
  },
  {
    file: "apps/daemon/src/transport/answer-frames.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending wait/attachment owner (EFF-04): the answer's serving adapter moves to foreignPromise with the signal as the cancel.",
  },
  {
    file: "apps/daemon/src/transport/daemon-server.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending wait/attachment owner (EFF-04): the accepted RPC handler adapter moves to foreignPromise with the signal as the cancel.",
  },
  {
    file: "apps/daemon/src/transport/object-encoding.ts", pattern: "Effect.promise", count: 1,
    reason: "Object encoding job (transport, EFF-04 wait/attachment pass): the gzip job adapter moves to foreignPromise with its AbortController as the cancel.",
  },
]

export type SourceText = { readonly path: string; readonly text: string }

type Use = { readonly pattern: string; readonly line: number; readonly node: ts.Node }

/** Every forbidden pattern a source uses, resolved through its imports so an
 * aliased or module-path import cannot slip past the name. */
const findUses = (source: SourceText): { syntax: ts.SourceFile; uses: Use[] } => {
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
    if (!OWN_RUNTIME.has(pattern) && !DETACHED_WORK.has(pattern) && !FOREIGN_BOUNDARY.has(pattern)) return
    uses.push({ pattern, line: syntax.getLineAndCharacterOfPosition(node.getStart(syntax)).line + 1, node })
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
  return { syntax, uses }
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
    for (const use of findUses(source).uses) {
      if (FOREIGN_BOUNDARY.has(use.pattern)) continue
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

// --- the error-model rules -------------------------------------------------

const unwrap = (node: ts.Expression): ts.Expression => {
  let current = node
  for (;;) {
    if (ts.isParenthesizedExpression(current) || ts.isAwaitExpression(current) || ts.isNonNullExpression(current)) current = current.expression
    else if (ts.isAsExpression(current) || ts.isTypeAssertionExpression(current)) current = current.expression
    else return current
  }
}

/** A handler that observes nothing: `() => undefined`, `() => {}`, `() => null`, `() => void 0`, `() => ({})`. */
const isNoopHandler = (handler: ts.Expression | undefined): boolean => {
  if (handler === undefined) return false
  const fn = unwrap(handler)
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return false
  const body = fn.body
  if (ts.isBlock(body)) return body.statements.length === 0
  const value = unwrap(body)
  return (ts.isIdentifier(value) && value.text === "undefined")
    || value.kind === ts.SyntaxKind.NullKeyword
    || ts.isVoidExpression(value)
    || (ts.isObjectLiteralExpression(value) && value.properties.length === 0)
}

/** A `.then(...)`, `.catch(...)` or `.finally(...)` link of a promise chain. */
type Link = { readonly method: "then" | "catch" | "finally"; readonly call: ts.CallExpression }

const chainLink = (node: ts.Expression): Link | undefined => {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined
  const method = node.expression.name.text
  return method === "then" || method === "catch" || method === "finally" ? { method, call: node } : undefined
}

/** Peel a promise chain to its head; the links are returned innermost first. */
const peelChain = (node: ts.Expression): { head: ts.Expression; links: Link[] } => {
  const links: Link[] = []
  let current = unwrap(node)
  for (;;) {
    const link = chainLink(current)
    if (link === undefined) return { head: current, links: links.reverse() }
    links.push(link)
    current = unwrap((link.call.expression as ts.PropertyAccessExpression).expression)
  }
}

const calleeName = (call: ts.CallExpression): string | undefined => {
  const callee = unwrap(call.expression)
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text
  if (ts.isIdentifier(callee)) return callee.text
  return undefined
}

const isDrainCall = (node: ts.Expression): boolean => {
  const value = unwrap(node)
  if (!ts.isCallExpression(value)) return false
  const name = calleeName(value)
  return name !== undefined && DRAIN_METHODS.has(name) && value.arguments.length === 0
}

const isCombinatorCall = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
  && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === "Promise"
  && PROMISE_COMBINATORS.has(node.expression.name.text)

/** The `Promise.all(...)` call whose array literal holds `node`, if any. */
const combinatorHolding = (node: ts.Node): ts.CallExpression | undefined => {
  const array = node.parent
  if (array === undefined || !ts.isArrayLiteralExpression(array)) return undefined
  const call = array.parent
  return call !== undefined && isCombinatorCall(call) && call.arguments[0] === array ? call : undefined
}

/** `Promise.all([x.close()])`: the combinator's array holds a drain. */
const combinatorDrains = (node: ts.Expression): boolean => {
  const call = unwrap(node)
  if (!isCombinatorCall(call)) return false
  const array = call.arguments[0]
  return array !== undefined && ts.isArrayLiteralExpression(array) && array.elements.some(isDrainCall)
}

/** `.then(() => x.close())`: the callback is itself a drain. */
const thenDrains = (link: Link): boolean => {
  const callback = link.call.arguments[0]
  if (link.method !== "then" || callback === undefined) return false
  const fn = unwrap(callback)
  return (ts.isArrowFunction(fn)) && !ts.isBlock(fn.body) && isDrainCall(fn.body)
}

/** A chain whose rejection reaches a real handler. */
const isHandled = (links: readonly Link[]): boolean => links.some(link =>
  (link.method === "catch" && link.call.arguments.length > 0 && !isNoopHandler(link.call.arguments[0]))
  || (link.method === "then" && link.call.arguments.length > 1 && !isNoopHandler(link.call.arguments[1])))

const isSilenced = (links: readonly Link[]): boolean => links.some(link =>
  link.method === "catch" && isNoopHandler(link.call.arguments[0]))

/** Inside a `catch` clause or `finally` block, a drain is secondary to the
 * primary error and the parent scope retains its failure. */
const underPrimaryError = (node: ts.Node): boolean => {
  for (let current: ts.Node | undefined = node.parent; current !== undefined; current = current.parent) {
    if (ts.isCatchClause(current)) return true
    if (ts.isTryStatement(current) && current.finallyBlock !== undefined && current.finallyBlock.pos <= node.pos && node.end <= current.finallyBlock.end) return true
    if (ts.isFunctionLike(current)) return false
  }
  return false
}

/** The statement-level `void` whose operand chain starts at `node`, if any. */
const voidStatementOf = (node: ts.Node): ts.VoidExpression | undefined => {
  let current: ts.Node = node
  for (;;) {
    const parent: ts.Node | undefined = current.parent
    if (parent === undefined) return undefined
    if (ts.isVoidExpression(parent)) return ts.isExpressionStatement(parent.parent) ? parent : undefined
    if (ts.isParenthesizedExpression(parent) || ts.isAwaitExpression(parent) || ts.isNonNullExpression(parent)
      || ts.isAsExpression(parent) || ts.isTypeAssertionExpression(parent)) { current = parent; continue }
    if (ts.isPropertyAccessExpression(parent) && parent.expression === current && chainLink(parent.parent as ts.Expression) !== undefined) { current = parent.parent; continue }
    const combinator = combinatorHolding(current)
    if (combinator !== undefined) { current = combinator; continue }
    return undefined
  }
}

type Site = { readonly pattern: ErrorModelPattern; readonly line: number }

/** A bootstrap call that hands `process` to an imported function, which the
 * gate follows for rule D: `installFatalHandlers({ process, … })`. */
type HandlerDelegate = { readonly module: string; readonly name: string }

type Bootstrap = { readonly installed: ReadonlySet<string>; readonly delegates: readonly HandlerDelegate[] }

/** `process.on("x", …)` / `process.once("x", …)` where the receiver is the
 * `process` global or a parameter's `.process` property. */
const installsHandler = (node: ts.Node): string | undefined => {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined
  const receiver = node.expression.expression
  const onProcess = (ts.isIdentifier(receiver) && receiver.text === "process")
    || (ts.isPropertyAccessExpression(receiver) && receiver.name.text === "process")
  if (!onProcess || (node.expression.name.text !== "on" && node.expression.name.text !== "once")) return undefined
  const event = node.arguments[0]
  return node.arguments.length >= 2 && event !== undefined && ts.isStringLiteral(event) ? event.text : undefined
}

/** The handlers an exported function of `source` installs on its `process`
 * argument: the one hop rule D follows out of bootstrap. */
const delegatedHandlers = (source: SourceText, name: string): Set<string> => {
  const syntax = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true)
  const installed = new Set<string>()
  const collect = (node: ts.Node): void => {
    const handler = installsHandler(node)
    if (handler !== undefined) installed.add(handler)
    ts.forEachChild(node, collect)
  }
  for (const statement of syntax.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name && statement.body !== undefined) collect(statement.body)
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.name.text === name && declaration.initializer !== undefined) collect(declaration.initializer)
      }
    }
  }
  return installed
}

const errorModelSites = (source: SourceText): { sites: Site[]; bootstrap?: Bootstrap } => {
  const { syntax, uses } = findUses(source)
  const sites: Site[] = []
  const line = (node: ts.Node) => syntax.getLineAndCharacterOfPosition(node.getStart(syntax)).line + 1
  for (const use of uses) {
    if (!FOREIGN_BOUNDARY.has(use.pattern)) continue
    const call = use.node.parent
    // Holding a pre-observed deferred inside a fiber: `Effect.promise(() => settled.promise)`.
    if (use.pattern === "Effect.promise" && ts.isCallExpression(call) && call.expression === use.node && call.arguments.length === 1) {
      const thunk = unwrap(call.arguments[0]!)
      if (ts.isArrowFunction(thunk) && !ts.isBlock(thunk.body)) {
        const body = unwrap(thunk.body)
        if (ts.isPropertyAccessExpression(body) && body.name.text === "promise") continue
      }
    }
    sites.push({ pattern: use.pattern as ErrorModelPattern, line: use.line })
  }
  const reported = new Set<ts.Node>()
  const visit = (node: ts.Node): void => {
    // Rule A: every drain call, wherever its chain lives.
    if (ts.isCallExpression(node) && isDrainCall(node) && !reported.has(node)) {
      const chainRoot = (() => {
        let current: ts.Node = node
        for (;;) {
          const parent = current.parent
          if (ts.isParenthesizedExpression(parent) || ts.isAwaitExpression(parent) || ts.isNonNullExpression(parent)) { current = parent; continue }
          if (ts.isPropertyAccessExpression(parent) && parent.expression === current && chainLink(parent.parent as ts.Expression) !== undefined) { current = parent.parent; continue }
          const combinator = combinatorHolding(current)
          if (combinator !== undefined) { current = combinator; continue }
          return current
        }
      })()
      const { links } = peelChain(chainRoot as ts.Expression)
      const statement = voidStatementOf(node)
      const silenced = isSilenced(links) || (statement !== undefined && links.length === 0)
      if (silenced && !isHandled(links) && !underPrimaryError(node)) {
        reported.add(node)
        sites.push({ pattern: "silent drain", line: line(statement ?? node) })
      }
    }
    // Rule A through a `.then(() => x.close())` callback, and rule B.
    if (ts.isVoidExpression(node) && ts.isExpressionStatement(node.parent)) {
      const { head, links } = peelChain(node.expression)
      // A drain at the head, or inside a combinator's array, was reported above per call.
      const drained = isDrainCall(head) || combinatorDrains(head) || links.some(thenDrains)
      if (drained) {
        if (!isDrainCall(head) && !combinatorDrains(head) && !isHandled(links) && !underPrimaryError(node)) sites.push({ pattern: "silent drain", line: line(node) })
      } else if (ts.isCallExpression(head) || links.length > 0) {
        const preObserved = !ts.isCallExpression(head) && links.length > 0 && isSilenced(links)
        const probe = ts.isCallExpression(head) && PROBE_CALLS.has(calleeName(head) ?? "") && isSilenced(links)
        if (!isHandled(links) && !preObserved && !probe) sites.push({ pattern: "unowned void", line: line(node) })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(syntax)
  sites.sort((left, right) => left.line - right.line)
  if (source.path !== BOOTSTRAP) return { sites }
  const relativeImports = new Map<string, HandlerDelegate>()
  for (const statement of syntax.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.moduleSpecifier.text.startsWith(".")) continue
    const bindings = statement.importClause?.namedBindings
    if (statement.importClause?.isTypeOnly || bindings === undefined || !ts.isNamedImports(bindings)) continue
    for (const element of bindings.elements) {
      if (!element.isTypeOnly) relativeImports.set(element.name.text, { module: statement.moduleSpecifier.text, name: (element.propertyName ?? element.name).text })
    }
  }
  const installed = new Set<string>()
  const delegates: HandlerDelegate[] = []
  const passesProcess = (argument: ts.Expression): boolean => {
    const value = unwrap(argument)
    if (ts.isIdentifier(value)) return value.text === "process"
    return ts.isObjectLiteralExpression(value) && value.properties.some((property) =>
      (ts.isShorthandPropertyAssignment(property) && property.name.text === "process")
      || (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === "process"
        && ts.isIdentifier(unwrap(property.initializer)) && (unwrap(property.initializer) as ts.Identifier).text === "process"))
  }
  const findHandlers = (node: ts.Node): void => {
    const handler = installsHandler(node)
    if (handler !== undefined) installed.add(handler)
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.arguments.some(passesProcess)) {
      const delegate = relativeImports.get(node.expression.text)
      if (delegate !== undefined) delegates.push(delegate)
    }
    ts.forEachChild(node, findHandlers)
  }
  findHandlers(syntax)
  return { sites, bootstrap: { installed, delegates } }
}

/** Rule D: the handlers bootstrap lacks after following each delegate one hop. */
const missingProcessHandlers = (bootstrap: Bootstrap, sources: readonly SourceText[]): string[] => {
  const installed = new Set(bootstrap.installed)
  for (const delegate of bootstrap.delegates) {
    const path = posix.join(posix.dirname(BOOTSTRAP), delegate.module)
    const target = sources.find((source) => source.path === path || source.path === `${path}.ts`)
    if (target === undefined) continue
    for (const handler of delegatedHandlers(target, delegate.name)) installed.add(handler)
  }
  return PROCESS_HANDLERS.filter((handler) => !installed.has(handler))
}

const describeSite = (pattern: ErrorModelPattern): string => {
  switch (pattern) {
    case "silent drain": return "a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter"
    case "unowned void": return "a bare void call has no owner for its rejection (rule B); report it or hand it to a scope"
    default: return `${pattern} is a hand-written foreign boundary (rule C); use runtime/foreign-work.ts or ratchet an allowance`
  }
}

/** Violations of the error-model rules A–D; empty when the tree is clean. */
export const checkErrorModel = (
  sources: readonly SourceText[],
  allowances: readonly ErrorModelAllowance[] = errorModelAllowances,
): string[] => {
  const violations: string[] = []
  const byKey = new Map(allowances.map((allowance) => [`${allowance.file}\0${allowance.pattern}`, allowance]))
  const seen = new Set<string>()
  for (const source of sources) {
    if (!source.path.startsWith(DAEMON_SOURCE) || source.path.startsWith(RUNTIME_OWNER)) continue
    seen.add(source.path)
    const { sites, bootstrap } = errorModelSites(source)
    const patterns: ErrorModelPattern[] = ["silent drain", "unowned void", "Effect.promise", "Effect.async"]
    for (const pattern of patterns) {
      const found = sites.filter((site) => site.pattern === pattern)
      const allowance = byKey.get(`${source.path}\0${pattern}`)
      if (allowance === undefined) {
        for (const site of found) violations.push(`${source.path}:${site.line}: ${describeSite(pattern)}`)
      } else if (found.length === 0) {
        violations.push(`${source.path}: stale allowance for ${pattern}: no site remains; remove it from tooling/check-runtime-ownership.ts`)
      } else if (found.length < allowance.count) {
        violations.push(`${source.path}: stale allowance for ${pattern}: ${found.length} site${found.length === 1 ? "" : "s"} remain${found.length === 1 ? "s" : ""} against a count of ${allowance.count}; ratchet it down in tooling/check-runtime-ownership.ts`)
      } else if (found.length > allowance.count) {
        violations.push(`${source.path}: ${found.length} ${pattern} sites exceed the allowance of ${allowance.count} (lines ${found.map((site) => site.line).join(", ")}); own the new site or ratchet the count in tooling/check-runtime-ownership.ts`)
      }
    }
    for (const handler of bootstrap === undefined ? [] : missingProcessHandlers(bootstrap, sources)) {
      violations.push(`${source.path}: bootstrap does not install a process.on("${handler}") handler (rule D); a lost rejection must log and exit through the memoized shutdown`)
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
  const violations = [...checkRuntimeOwnership(sources), ...checkErrorModel(sources)]
  if (violations.length) {
    console.error(violations.join("\n"))
    process.exitCode = 1
  } else {
    const carried = errorModelAllowances.reduce((total, allowance) => total + allowance.count, 0)
    console.log(`Daemon runtime ownership checked across ${sources.length} daemon modules (${standaloneRuntimes.length} standalone runtimes, ${pendingOwners.length} pending owners; error model rules A–D, ${carried} carried sites in ${errorModelAllowances.length} allowances).`)
  }
}
