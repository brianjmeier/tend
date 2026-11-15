import { readdir, readFile } from "node:fs/promises"
import { posix, relative, resolve } from "node:path"
import ts from "typescript"

const root = resolve(import.meta.dir, "..")
export type DaemonTree = { readonly source: string; readonly owner: string; readonly bootstrap: string }

export const DAEMON_TREES: readonly DaemonTree[] = [
  { source: "apps/daemon/src/", owner: "apps/daemon/src/runtime/", bootstrap: "apps/daemon/src/bootstrap/daemon-sidecar.ts" },
  { source: "next/apps/daemon/src/", owner: "next/apps/daemon/src/scope/", bootstrap: "next/apps/daemon/src/main.ts" },
]

const isChecked = (path: string): boolean => DAEMON_TREES.some((tree) => path.startsWith(tree.source) && !path.startsWith(tree.owner))

const isBootstrap = (path: string): boolean => DAEMON_TREES.some((tree) => tree.bootstrap === path)

export type RuntimeOwnershipAllowance = {
  readonly file: string
  readonly allow: readonly string[]
  readonly reason: string
}

const OWN_RUNTIME = new Set([
  "Effect.runPromise", "Effect.runPromiseExit", "Effect.runSync", "Effect.runSyncExit",
  "Effect.runCallback", "Effect.runtime",
  "Runtime.runPromise", "Runtime.runPromiseExit", "Runtime.runSync", "Runtime.runSyncExit",
  "Runtime.runCallback", "Runtime.make", "Runtime.defaultRuntime",
  "ManagedRuntime.make", "Layer.toRuntime", "Layer.toRuntimeWithMemoMap",
  "createDaemonRuntime",
])

const DETACHED_WORK = new Set(["Effect.runFork", "Runtime.runFork", "Effect.forkDaemon"])

const FOREIGN_BOUNDARY = new Set(["Effect.promise", "Effect.async"])

const DRAIN_METHODS = new Set(["close", "retire", "stop"])

const PROBE_CALLS = new Set(["lstat", "stat", "access"])

const PROMISE_COMBINATORS = new Set(["all", "allSettled", "race", "any"])

const PROCESS_HANDLERS = ["unhandledRejection", "uncaughtException"] as const

const EFFECT_MODULES = new Set(["Effect", "Runtime", "ManagedRuntime", "Layer"])

export const standaloneRuntimes: readonly RuntimeOwnershipAllowance[] = [
  {
    file: "apps/daemon/src/bootstrap/daemon-sidecar.ts",
    allow: ["createDaemonRuntime"],
    reason: "Bootstrap creates and disposes the one daemon runtime (EFF-02; ADR 2026-09-05-daemon-effect-runtime).",
  },
  {
    file: "apps/daemon/src/bootstrap/phone-probe-entry.ts",
    allow: ["createDaemonRuntime"],
    reason: "A separately packaged, bounded phone-only transient process owns one runtime and drains its sealed link, gateway and private control socket without starting daemon hosting or sessions.",
  },
  {
    file: "apps/daemon/src/machines/remote-user-service-upgrade.ts",
    allow: ["createDaemonRuntime"],
    reason: "Standalone maintenance entry point: the owner inventory keeps the user-service upgrade on its own bounded lifetime, separate from the running daemon.",
  },
  {
    file: "next/apps/daemon/src/main.ts",
    allow: ["createDaemonRuntime"],
    reason: "The rebuilt daemon's entry point creates and disposes its one runtime (backlog/gardens/rebuild.md, the tracer's scope module).",
  },
]

export const pendingOwners: readonly RuntimeOwnershipAllowance[] = [
  {
    file: "apps/daemon/src/machines/machine-ssh.ts",
    allow: ["Effect.runtime", "Runtime.runSync", "Runtime.runPromise"],
    reason: "Pending SSH/provisioner owner (EFF-04): captures the daemon fiber's runtime to derive executors for pool callbacks; work is forked into owned scopes. A later pass hands the pool a DaemonScope instead.",
  },
]

export type ErrorModelPattern = "silent drain" | "unowned void" | "Effect.promise" | "Effect.async"

export type ErrorModelAllowance = {
  readonly file: string
  readonly pattern: ErrorModelPattern
  readonly count: number
  readonly reason: string
}

export const errorModelAllowances: readonly ErrorModelAllowance[] = [
  {
    file: "apps/daemon/src/machines/machine-ssh.ts", pattern: "silent drain", count: 1,
    reason: "Pending SSH/provisioner owner (EFF-04): the closeAdmission `void stop()` runs the memoized stop whose failure is latched in `shutdownFailure` and rethrown to every `stop()` caller through the pre-observed `stopping` promise.",
  },
  {
    file: "apps/daemon/src/stations/station-hosting.ts", pattern: "unowned void", count: 1,
    reason: "Pending hosting owner (EFF-03/04): `settled` maps both arms of the poll pass before the fiber is resumed, so the void-ed then cannot reject; the adapter moves to foreignPromise with the hosting pass.",
  },
  {
    file: "apps/daemon/src/stations/managed-work.ts", pattern: "unowned void", count: 1,
    reason: "Managed-work teardown diagnostic: `diagnose` is authored-facing and must never replace or delay the primary outcome, so its rejection is deliberately dropped after the primary error is preserved (docs/daemon-runtime-ownership.md, primary-error precedence).",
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
  {
    file: "apps/daemon/src/stations/station-discovery-worker-client.ts", pattern: "Effect.promise", count: 2,
    reason: "Pending discovery owner (checklist row): the worker's reader adapters move to foreignPromise with the discovery pass.",
  },
  {
    file: "apps/daemon/src/stations/station-hosting.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending hosting owner (checklist row): the source poll's settlement adapter moves to foreignPromise with the hosting pass.",
  },
  {
    file: "apps/daemon/src/stations/station-hosting.ts", pattern: "Effect.async", count: 2,
    reason: "Pending hosting owner (checklist row): the poll observer and the raw timer wait move to foreignPromise/foreignCallback with the hosting pass.",
  },
  {
    file: "apps/daemon/src/stations/managed-work.ts", pattern: "Effect.promise", count: 1,
    reason: "Managed-work teardown driver (checklist: done): the interruptible wait on an authored cleanup promise is raced against the injected-timer bound and cannot be cancelled further; nothing to join.",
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
    file: "apps/daemon/src/machines/remote-stations.ts", pattern: "Effect.promise", count: 2,
    reason: "Pending remote owner (EFF-04 remote pass): the coordinator's serialized request adapters move to foreignPromise.",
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
    file: "apps/daemon/src/phone/phone-gateway.ts", pattern: "Effect.promise", count: 1,
    reason: "Pending phone/wire owner (EFF-05): the request answer adapter moves to foreignPromise with the phone pass; the transition worker is runtime/serial-worker.ts.",
  },
  {
    file: "apps/daemon/src/phone/sealed-door.ts", pattern: "Effect.promise", count: 2,
    reason: "Pending phone/wire owner (EFF-05): the seal's receive and send loops move to foreignPromise with the phone pass.",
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

export const checkRuntimeOwnership = (
  sources: readonly SourceText[],
  allowances: readonly RuntimeOwnershipAllowance[] = [...standaloneRuntimes, ...pendingOwners],
): string[] => {
  const violations: string[] = []
  const byFile = new Map(allowances.map((allowance) => [allowance.file, allowance]))
  const seen = new Set<string>()
  for (const source of sources) {
    if (!isChecked(source.path)) continue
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


const unwrap = (node: ts.Expression): ts.Expression => {
  let current = node
  for (;;) {
    if (ts.isParenthesizedExpression(current) || ts.isAwaitExpression(current) || ts.isNonNullExpression(current)) current = current.expression
    else if (ts.isAsExpression(current) || ts.isTypeAssertionExpression(current)) current = current.expression
    else return current
  }
}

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

type Link = { readonly method: "then" | "catch" | "finally"; readonly call: ts.CallExpression }

const chainLink = (node: ts.Expression): Link | undefined => {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined
  const method = node.expression.name.text
  return method === "then" || method === "catch" || method === "finally" ? { method, call: node } : undefined
}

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

const combinatorHolding = (node: ts.Node): ts.CallExpression | undefined => {
  const array = node.parent
  if (array === undefined || !ts.isArrayLiteralExpression(array)) return undefined
  const call = array.parent
  return call !== undefined && isCombinatorCall(call) && call.arguments[0] === array ? call : undefined
}

const combinatorDrains = (node: ts.Expression): boolean => {
  const call = unwrap(node)
  if (!isCombinatorCall(call)) return false
  const array = call.arguments[0]
  return array !== undefined && ts.isArrayLiteralExpression(array) && array.elements.some(isDrainCall)
}

const thenDrains = (link: Link): boolean => {
  const callback = link.call.arguments[0]
  if (link.method !== "then" || callback === undefined) return false
  const fn = unwrap(callback)
  return (ts.isArrowFunction(fn)) && !ts.isBlock(fn.body) && isDrainCall(fn.body)
}

const isHandled = (links: readonly Link[]): boolean => links.some(link =>
  (link.method === "catch" && link.call.arguments.length > 0 && !isNoopHandler(link.call.arguments[0]))
  || (link.method === "then" && link.call.arguments.length > 1 && !isNoopHandler(link.call.arguments[1])))

const isSilenced = (links: readonly Link[]): boolean => links.some(link =>
  link.method === "catch" && isNoopHandler(link.call.arguments[0]))

const underPrimaryError = (node: ts.Node): boolean => {
  for (let current: ts.Node | undefined = node.parent; current !== undefined; current = current.parent) {
    if (ts.isCatchClause(current)) return true
    if (ts.isTryStatement(current) && current.finallyBlock !== undefined && current.finallyBlock.pos <= node.pos && node.end <= current.finallyBlock.end) return true
    if (ts.isFunctionLike(current)) return false
  }
  return false
}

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

type HandlerDelegate = { readonly module: string; readonly name: string }

type Bootstrap = { readonly path: string; readonly installed: ReadonlySet<string>; readonly delegates: readonly HandlerDelegate[] }

const installsHandler = (node: ts.Node): string | undefined => {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined
  const receiver = node.expression.expression
  const onProcess = (ts.isIdentifier(receiver) && receiver.text === "process")
    || (ts.isPropertyAccessExpression(receiver) && receiver.name.text === "process")
  if (!onProcess || (node.expression.name.text !== "on" && node.expression.name.text !== "once")) return undefined
  const event = node.arguments[0]
  return node.arguments.length >= 2 && event !== undefined && ts.isStringLiteral(event) ? event.text : undefined
}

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
    if (ts.isVoidExpression(node) && ts.isExpressionStatement(node.parent)) {
      const { head, links } = peelChain(node.expression)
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
  if (!isBootstrap(source.path)) return { sites }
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
  return { sites, bootstrap: { path: source.path, installed, delegates } }
}

const missingProcessHandlers = (bootstrap: Bootstrap, sources: readonly SourceText[]): string[] => {
  const installed = new Set(bootstrap.installed)
  for (const delegate of bootstrap.delegates) {
    const path = posix.join(posix.dirname(bootstrap.path), delegate.module)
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

export const checkErrorModel = (
  sources: readonly SourceText[],
  allowances: readonly ErrorModelAllowance[] = errorModelAllowances,
): string[] => {
  const violations: string[] = []
  const byKey = new Map(allowances.map((allowance) => [`${allowance.file}\0${allowance.pattern}`, allowance]))
  const seen = new Set<string>()
  for (const source of sources) {
    if (!isChecked(source.path)) continue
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

export const collectDaemonSources = async (): Promise<SourceText[]> => {
  const files: string[] = []
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || ["node_modules", "dist", "gen", "target"].includes(entry.name)) continue
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) await walk(path)
      else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.|\.gate\.|\.d\.ts$/.test(entry.name) && !path.includes("test-support")) files.push(path)
    }
  }
  for (const tree of DAEMON_TREES) await walk(resolve(root, tree.source))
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
