import { defineStation, local, type ActionInputSchema, type AgentProgram, type StationProps, type SpawnLink, type Tend, type Terminal } from "tend"
import type { LifecycleState, LifecycleStore, Worker } from "./store"
import type { LifecycleWorkspaces } from "./workspaces"
import type { Scenario } from "./scenario-program"

type Delegate = {
  role: "frontline" | "background"; goal: string; model?: string
  workspace?: { mode: "isolated" | "shared"; branch?: string }; scenario?: string
  /** The whiteboard shape the new Worker's card stands on (WB-01): the intake's Delegate… prefill. */
  link?: SpawnLink
}
const delegateInput: ActionInputSchema = {
  role: { type: "string", optional: true }, goal: "string", model: { type: "string", optional: true },
  scenario: { type: "string", optional: true },
  workspace: { type: "object", optional: true, properties: {
    mode: { type: "string", enum: ["isolated", "shared"] }, branch: { type: "string", optional: true },
  } },
  link: { type: "object", optional: true, properties: {
    session: { type: "string", optional: true }, board: "string", shape: "string",
  } },
}
/** A link is judged before a slot is admitted: the delegate answers "accepted" and launches later, so a
 *  shape that cannot take the card refuses here, speakably, and nothing is recorded or spawned. The daemon
 *  judges the same link again in the spawn's one accept — this is the intake's honesty, not the authority. */
const assertLinkable = async (tend: Tend, link: SpawnLink): Promise<void> => {
  if (link.session === undefined) throw new Error("A spawn link needs the session whose board holds the shape.")
  const answer = await tend.board.read({ session: link.session, board: link.board })
  const board = "boards" in answer ? answer.boards[link.board] : undefined
  const shape = board !== undefined && "shapes" in board ? board.shapes.find((candidate) => candidate.id === link.shape) : undefined
  if (shape === undefined) throw new Error(`The board "${link.board}" holds no shape "${link.shape}".`)
  if (shape.link !== undefined) throw new Error(`The shape "${link.shape}" already stands for "${shape.link.session}"; unlink it first.`)
}
const modelRoute = (route?: string) => {
  if (route === undefined) return undefined
  const [provider, ...parts] = route.split("/")
  if (parts.length === 0 || [provider, ...parts].some((part) => !part || part.startsWith("-"))) {
    throw new Error("The worker model route is invalid: expected provider/model, e.g. fireworks/accounts/fireworks/routers/kimi-k3-us.")
  }
  return { provider, modelId: parts.join("/") }
}
const workerIn = (state: LifecycleState, slot: string) => state.entries.find((entry) => entry.slot === slot)!
/** Walk supervisors through the given session index; a missing parent still counts as one level. */
const ancestry = (bySession: Map<string, Worker>, entry: Worker) => {
  let root = entry, depth = 0
  const seen = new Set<string>()
  while (root.supervisor && !seen.has(root.supervisor)) {
    seen.add(root.supervisor); depth++
    const parent = bySession.get(root.supervisor)
    if (!parent) break
    root = parent
  }
  return { root, depth }
}

/** An authored workload: core sees sessions, lifecycle hooks, draws, and mail. */
export const lifecycleStation = (ports: {
  store: LifecycleStore; workspaces(tend: Tend): LifecycleWorkspaces; terminal: Terminal; program: AgentProgram
  scenarioEnvironment(scenario: Scenario, goal: string, supervisor: string | null): Record<string, string>
}) => {
  const draw = (tend: Tend, worker: Worker) => worker.sessionId === undefined ? Promise.resolve() :
    tend.sessions.draw(worker.sessionId, {
      title: `${worker.role} worker`, chips: [worker.workspace.repository, worker.workspace.branch], tone: "active",
    })
  const reconcileNow = async (tend: Tend, ctx: StationProps) => {
    const sessions = new Map(ctx.sessions.map((session) => [session.id, session]))
    const current = await ports.store.update((state) => {
      const entries = state.entries.filter((entry) => !entry.archived)
      const bySession = new Map(entries.filter((entry) => entry.sessionId).map((entry) => [entry.sessionId!, entry]))
      for (const entry of entries) if (entry.supervisor && !sessions.has(entry.supervisor)) entry.supervisor = null
      for (const entry of entries) entry.root = ancestry(bySession, entry).root.slot
      return state
    })
    for (const entry of current.entries) {
      if (entry.archived || !entry.sessionId) continue
      const session = sessions.get(entry.sessionId)
      if (!session) continue
      if (session.alive) {
        if (!current.observedAlive?.[entry.slot]) {
          const supervisorMail = entry.supervisor ? await tend.sessions.messages({ id: entry.supervisor }) : undefined
          await ports.store.update((state) => {
            const worker = workerIn(state, entry.slot)
            if (state.observedAlive?.[entry.slot] || worker.supervisor !== entry.supervisor) return
            ;(state.observedAlive ??= {})[entry.slot] = true
            worker.reportRevision = supervisorMail?.nextRevision ?? 0
            delete worker.restNotifiedAt
          })
        }
        continue
      }
      if (entry.role !== "background" || !entry.supervisor || entry.restNotifiedAt) continue
      const mail = await tend.sessions.messages({ id: entry.supervisor })
      const reported = mail.messages.some((message) => message.revision > (entry.reportRevision ?? 0) &&
        message.from.kind === "agent" && message.from.sessionId === entry.sessionId)
      const claimed = await ports.store.update((state) => {
        const worker = workerIn(state, entry.slot)
        if (worker.restNotifiedAt) return false
        worker.restNotifiedAt = new Date().toISOString()
        ;(state.observedAlive ??= {})[entry.slot] = false
        return true
      })
      if (claimed && !reported) {
        await tend.sessions.send({ id: entry.supervisor, body: `${entry.goal}: came to rest without reporting.`, delivery: "queue" })
      }
      if (claimed && sessions.get(entry.supervisor)?.alive === false) await tend.sessions.revive(entry.supervisor)
    }
  }
  let reconciliation: Promise<void> = Promise.resolve()
  const reconcile = (tend: Tend, ctx: StationProps): Promise<void> => {
    const result = reconciliation.then(() => reconcileNow(tend, ctx))
    reconciliation = result.catch(() => {})
    return result
  }
  const inspect = async (tend: Tend, input: { root?: string; sessionId?: string }, ctx: StationProps) => {
    await reconcile(tend, ctx)
    const { entries } = await ports.store.read()
    const sessions = new Map(ctx.sessions.map((session) => [session.id, session]))
    const bySession = new Map(entries.filter((entry) => entry.sessionId).map((entry) => [entry.sessionId!, entry]))
    const selected = entries.filter((entry) => !entry.archived &&
      (!input.root || entry.root === input.root) && (!input.sessionId || entry.sessionId === input.sessionId))
    const workers = await Promise.all(selected.map(async (entry) => {
      const session = entry.sessionId ? sessions.get(entry.sessionId) : undefined
      const mail = session ? await tend.sessions.messages({ id: session.id }) : undefined
      return {
        slot: entry.slot, sessionId: entry.sessionId ?? null, goal: entry.goal, role: entry.role,
        origin: entry.origin, supervisor: entry.supervisor, root: entry.root, depth: ancestry(bySession, entry).depth,
        workspace: entry.workspace,
        state: !entry.sessionId ? "pending" : !session ? "departed" : session.alive ? "running" : "returned",
        mail: { revision: mail?.nextRevision ?? 0, count: mail?.messages.length ?? 0 },
        ...(entry.launchFailure ? { failure: entry.launchFailure } : {}),
      }
    }))
    return { workers, ungrouped: ctx.sessions.filter((session) => !bySession.has(session.id)).map((session) => session.id) }
  }
  const descendants = (entries: Worker[], root: Worker): Worker[] => {
    const children = entries.filter((entry) => !entry.archived && entry.supervisor === root.sessionId && entry !== root)
    return children.flatMap((child) => [...descendants(entries, child), child])
  }
  return defineStation({
    id: "workers", title: "Lifecycle workers", machine: local({ terminal: ports.terminal, agent: ports.program }),
    sessionCapabilities: { async forSession(session, ctx) {
      const { entries } = await ports.store.read()
      const owned = entries.find((entry) => !entry.archived && entry.sessionId === session.id)
      if (!owned || !ctx.sessions.some((held) => held.id === session.id && held.conversation)) return []
      const recipients = entries.flatMap((entry) =>
        !entry.archived && entry.sessionId && entry.sessionId !== session.id &&
        ctx.sessions.some((held) => held.id === entry.sessionId)
          ? [entry.sessionId] : [])
      const children = entries.flatMap((entry) =>
        !entry.archived && entry.sessionId && entry.supervisor === session.id ? [entry.sessionId] : [])
      return [
        { resources: ["@action"], operations: ["actions.workers.inspect", "actions.workers.delegate"] },
        ...(recipients.length === 0 ? [] : [{ resources: recipients, operations: ["sessions.send"] }]),
        ...(children.length === 0 ? [] : [{ resources: children, operations: ["actions.workers.dismiss"] }]),
      ]
    } },
    loop: { every: "1s", run: reconcile },
    arrival: { async run(tend, session) {
      const worker = (await ports.store.read()).entries.find((entry) => entry.sessionId === session.id)
      if (worker) await draw(tend, worker)
    } },
    sessionLifecycle: { async remove(tend, event) {
      const { entries } = await ports.store.read()
      const worker = entries.find((entry) => entry.sessionId === event.session.id)
      if (!worker || worker.archived) return
      for (const child of descendants(entries, worker)) if (child.sessionId) await tend.sessions.archive(child.sessionId)
      await ports.store.update((state) => {
        if (!state.cleanup.some((intent) => intent.slot === worker.slot)) {
          state.cleanup.push({ slot: worker.slot, sessionId: event.session.id, reason: event.reason })
        }
      })
      await ports.workspaces(tend).reclaim(worker.slot, worker.workspace)
      await ports.store.update((state) => {
        workerIn(state, worker.slot).archived = true
        state.cleanup = state.cleanup.filter((intent) => intent.slot !== worker.slot)
      })
    } },
    actions: {
      admitPending: { description: "Record a workload and prepare its checkout without launching it.", access: "user", input: { slot: "string" },
        async run(tend, input: { slot: string }) {
          if (!/^[0-9a-f-]{36}$/.test(input.slot)) throw new Error("The pending slot must be a UUID.")
          const workspaces = ports.workspaces(tend)
          const workspace = workspaces.describe(input.slot)
          await ports.store.update((state) => {
            if (state.entries.some((entry) => entry.slot === input.slot)) throw new Error("The slot is already admitted.")
            state.entries.push({ slot: input.slot, role: "background", origin: { kind: "user" }, supervisor: null,
              root: input.slot, goal: "A delegation whose spawn was lost", workspace })
          })
          await workspaces.prepare(workspace)
        },
      },
      delegate: { description: "Delegate a lifecycle workload.", input: delegateInput,
        async run(tend, input: Delegate, ctx) {
          if (input.role !== "frontline" && input.role !== "background") throw new Error('The input is missing "role". Choose one of "frontline" or "background". Choose explicitly: frontline creates a durable top-level sibling; background creates a bounded child grouped under the Worker that delegates it.')
          const model = modelRoute(input.model)
          if (input.link !== undefined) await assertLinkable(tend, input.link)
          const workspaces = ports.workspaces(tend)
          const supervisor = input.role === "background" && ctx.caller.kind === "agent" ? ctx.caller.sessionId : null
          const parentRoot = (await ports.store.read()).entries.find((entry) => entry.sessionId === supervisor)?.root
          const slot = crypto.randomUUID()
          const worker: Worker = { slot, goal: input.goal, role: input.role,
            origin: ctx.caller.kind === "user" ? { kind: "user" } : { kind: "session", sessionId: ctx.caller.sessionId },
            supervisor, root: parentRoot ?? slot, workspace: workspaces.describe(slot, input.workspace) }
          await ports.store.update((state) => { state.entries.push(worker) })
          void tend.manage(() => {
            const result = (async () => {
              try {
                await workspaces.prepare(worker.workspace)
                const spawned = await tend.sessions.spawn({ displayName: `worker:${slot} · ${input.goal}`,
                  ...(supervisor ? { parent: supervisor } : {}),
                  ...(input.link ? { link: input.link } : {}),
                  conversation: { cwd: worker.workspace.cwd,
                    prompt: `${input.goal}${supervisor ? `\n\nSupervisor session: ${supervisor}.` : ""}`,
                    ...(model ? { model } : {}),
                    env: ports.scenarioEnvironment(input.scenario ? JSON.parse(input.scenario) as Scenario : { kind: "idle", tag: slot }, input.goal, supervisor) } })
                // Record only what the launch learned; reconcile owns supervisor and root meanwhile.
                await ports.store.update((state) => { workerIn(state, slot).sessionId = spawned.id; (state.observedAlive ??= {})[slot] = true })
                await draw(tend, { ...worker, sessionId: spawned.id })
              } catch (error) {
                await ports.store.update((state) => { workerIn(state, slot).launchFailure = { message: error instanceof Error ? error.message : String(error) } })
              }
            })()
            return { result, teardown: () => result }
          }).catch(() => {})
          return { status: "accepted", slot }
        },
      },
      inspect: { description: "Inspect lifecycle workloads.", input: { root: { type: "string", optional: true }, sessionId: { type: "string", optional: true } }, run: inspect },
      dismiss: { description: "Archive a returned background lane.", input: { sessionId: "string" }, grantResource: "sessionId",
        async run(tend, input: { sessionId: string }, ctx) {
          const worker = (await ports.store.read()).entries.find((entry) => entry.sessionId === input.sessionId)
          if (!worker || (ctx.caller.kind === "agent" && worker.supervisor !== ctx.caller.sessionId)) throw new Error("Only the supervisor or user may dismiss this lane.")
          await tend.sessions.archive(input.sessionId)
          return { slot: worker.slot, sessionId: input.sessionId, role: worker.role }
        },
      },
      stopTree: { description: "Archive background descendants.", access: "user", input: { root: "string" },
        async run(tend, input: { root: string }) {
          const { entries } = await ports.store.read()
          const root = entries.find((entry) => entry.slot === input.root)
          if (!root) throw new Error("Unknown worker root.")
          const stopped: string[] = [], failures: string[] = []
          for (const child of descendants(entries, root)) if (child.sessionId) {
            try { await tend.sessions.archive(child.sessionId); stopped.push(child.slot) }
            catch (error) { failures.push(String(error)) }
          }
          return { stopped, failures, spared: [root.slot] }
        },
      },
    },
  })
}
