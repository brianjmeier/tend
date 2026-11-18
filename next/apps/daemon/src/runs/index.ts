import type { Hand, Skill, TendyId } from "../../../../packages/protocol/src/index"
import { programOf, type Adapters } from "../../../../packages/programs/src/adapters"
import { chosenEntry, type ProgramEntry } from "../../../../packages/programs/src/entries"
import { gated, sameRoute, tendGuidance, type Capabilities, type Hook, type LaunchPlan, type McpServer, type Program, type ProgramEvent, type ResumeToken, type Route, type Running } from "../../../../packages/programs/src/index"
import { liveRun, RunId, type Run, type RunEnd } from "../../../../packages/programs/src/run"
import type { MachineId, World } from "../../../../packages/world/src/index"
import type { DaemonScope } from "../scope/daemon-runtime"
import { ownTask, type Report } from "../scope/task"

export type Helper = { readonly command: string; readonly args: readonly string[] }

export type RunsOptions = {
  readonly world: World
  readonly adapters: Adapters
  readonly machine: MachineId
  readonly entries: (tendy: TendyId) => readonly ProgramEntry[]
  readonly scope: DaemonScope
  readonly report: Report
  readonly under: string
  readonly socket: string
  readonly helper: Helper
  readonly opened: (tendy: TendyId, run: RunId, running: Running, can: Capabilities) => void
}

export type Launching = {
  readonly tendy: TendyId
  readonly worktree: string | null
  readonly skills: readonly Skill[]
  readonly brief: string
  readonly route: Route
  readonly home: Route
  readonly resume: ResumeToken | null
}

export type RunRecord = Run & { readonly home: Route; readonly leftFrom: Route | null }

export type Launched = { readonly kind: "launched"; readonly run: RunId } | { readonly kind: "refused"; readonly why: string }

export type Runs = {
  launch(launching: Launching): Promise<Launched>
  replace(tendy: TendyId, to: Route): Promise<Launched>
  live(tendy: TendyId): RunRecord | null
  end(tendy: TendyId, by: Hand): Promise<void>
  holder(credential: string): TendyId | null
  all(): readonly RunRecord[]
}

export const TOKEN_VARIABLE = "TEND_TENDY_TOKEN"

const CREDENTIAL_BYTES = 32

const hex = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")

const briefed = (brief: string): readonly string[] => (brief.trim() === "" ? [] : [`Your brief: ${brief}`])

export const runs = (options: RunsOptions): Runs => {
  const { world, adapters, machine, entries, scope, report, under, socket, helper, opened } = options
  const records: RunRecord[] = []
  const credentials = new Map<string, TendyId>()
  const starting = new Set<TendyId>()
  const enders = new Map<RunId, (why: RunEnd) => void>()
  const over = new Map<RunId, Promise<void>>()

  const at = (): string => new Date(world.clock.now()).toISOString()
  const update = (id: RunId, change: (run: RunRecord) => RunRecord): void => {
    const index = records.findIndex((run) => run.id === id)
    if (index >= 0) records[index] = change(records[index]!)
  }
  const credential = (): string => {
    const bytes = new Uint8Array(CREDENTIAL_BYTES)
    world.random.fill(bytes)
    return hex(bytes)
  }

  const helpers = (token: string, program: Program): { readonly mcp: McpServer; readonly hook: Hook | null } => {
    const env = { [TOKEN_VARIABLE]: token }
    return {
      mcp: { command: helper.command, args: [...helper.args, "mcp", "--socket", socket], env },
      hook: gated(program.can()) ? { command: helper.command, args: [...helper.args, "hook", "--socket", socket, "--kind", program.kind], env } : null,
    }
  }

  const programFor = (tendy: TendyId, route: Route): Program | string => {
    const chosen = chosenEntry(entries(tendy), machine, route.program)
    return chosen.kind === "chosen" ? programOf(adapters, { world, homes: `${under}/homes` }, chosen.entry) : chosen.why
  }

  const folderOf = async (run: RunId): Promise<string> => {
    const folder = `${under}/runs/${run}`
    await world.files.createDirAll(folder)
    return folder
  }

  const planFor = async (run: RunId, launching: Launching, token: string, program: Program): Promise<LaunchPlan> => {
    const cwd = launching.worktree ?? `${under}/work/${launching.tendy}`
    if (launching.worktree === null) await world.files.createDirAll(cwd)
    const guidance = tendGuidance()
    return {
      cwd,
      folder: await folderOf(run),
      guidance: { items: [...guidance.items, ...briefed(launching.brief)] },
      skills: launching.skills,
      route: launching.route,
      ...helpers(token, program),
      resume: launching.resume === null ? null : { kind: "continue", token: launching.resume },
    }
  }

  const ended = (run: RunId, token: string, why: RunEnd): void => {
    credentials.delete(token)
    enders.delete(run)
    update(run, (record) => (record.ended === null ? { ...record, ended: { at: at(), why } } : record))
  }

  const held = async (tendy: TendyId, work: () => Promise<Launched>): Promise<Launched> => {
    if (!scope.accepting) return { kind: "refused", why: "the daemon is stopping" }
    starting.add(tendy)
    try {
      return await work()
    } finally {
      starting.delete(tendy)
    }
  }

  const live = (tendy: TendyId): RunRecord | null => records.find((run) => run.tendy === tendy && run.ended === null) ?? null

  const launch = async (launching: Launching): Promise<Launched> => {
    const { tendy } = launching
    if (liveRun(records, tendy) !== null || starting.has(tendy)) return { kind: "refused", why: `${tendy} has a live run already` }
    const program = programFor(tendy, launching.route)
    if (typeof program === "string") return { kind: "refused", why: program }
    return held(tendy, async () => {
      const id = RunId.spelled(`run-${world.ids.mint()}`)
      const token = credential()
      return started(id, tendy, program, await planFor(id, launching, token, program), token, launching.home, sameRoute(launching.route, launching.home) ? null : launching.home)
    })
  }

  const replace = async (tendy: TendyId, to: Route): Promise<Launched> => {
    const was = live(tendy)
    if (was === null) return { kind: "refused", why: `${tendy} has no live run to move` }
    if (starting.has(tendy)) return { kind: "refused", why: `${tendy} is being launched already` }
    if (was.token === null) return { kind: "refused", why: `${tendy}'s program has not named its conversation yet, so it cannot be carried over` }
    const holding = was.plan.route.program
    if (to.program !== holding) return { kind: "refused", why: `${tendy}'s conversation is held by the program ${holding}, and Tend does not carry a conversation to another program yet, so it stays on ${holding}` }
    const program = programFor(tendy, to)
    if (typeof program === "string") return { kind: "refused", why: program }
    const resume = was.token
    return held(tendy, async () => {
      const id = RunId.spelled(`run-${world.ids.mint()}`)
      const token = credential()
      const plan: LaunchPlan = { ...was.plan, folder: await folderOf(id), route: to, ...helpers(token, program), resume: { kind: "continue", token: resume } }
      const launched = await started(id, tendy, program, plan, token, was.home, sameRoute(to, was.home) ? null : was.plan.route)
      if (launched.kind === "launched") {
        update(was.id, (record) => ({ ...record, ended: { at: at(), why: { kind: "replaced", by: id } } }))
        enders.get(was.id)?.({ kind: "replaced", by: id })
      }
      return launched
    })
  }

  const started = async (id: RunId, tendy: TendyId, program: Program, plan: LaunchPlan, token: string, home: Route, leftFrom: Route | null): Promise<Launched> => {
    const outcome = Promise.withResolvers<Launched>()
    ownTask(scope, `the run ${id} of ${tendy}`, report, async (signal) => {
      const replaced = new AbortController()
      const ending = AbortSignal.any([signal, replaced.signal])
      const launched = await program.launch(plan, ending).catch((error: unknown) => ({ kind: "invalid", why: String(error) }) as const)
      if (launched.kind !== "running") {
        outcome.resolve({ kind: "refused", why: `${program.name} did not start: ${launched.why}` })
        return
      }
      records.push({ id, tendy, plan, startedAt: at(), token: null, ended: null, home, leftFrom })
      credentials.set(token, tendy)
      let exit: RunEnd = { kind: "exited", code: null }
      const finished = Promise.withResolvers<void>()
      over.set(id, finished.promise)
      enders.set(id, (why) => {
        exit = why
        replaced.abort()
      })
      const read = Promise.withResolvers<void>()
      const seen = (event: ProgramEvent): void => {
        if (event.kind === "resumable") update(id, (record) => ({ ...record, token: event.token }))
        if (event.kind === "exited" && exit.kind === "exited") exit = { kind: "exited", code: event.code }
      }
      const inner = launched.running
      const watched: Running = {
        deliver: (delivery) => inner.deliver(delivery),
        stop: () => inner.stop(),
        events: async function* () {
          try {
            for await (const event of inner.events()) {
              seen(event)
              yield event
            }
          } catch (error) {
            read.resolve()
            throw error
          }
          read.resolve()
        },
      }
      const stopped = new Promise<void>((resolve) => {
        if (ending.aborted) resolve()
        ending.addEventListener("abort", () => resolve(), { once: true })
      })
      try {
        try {
          opened(tendy, id, watched, program.can())
        } catch (error) {
          outcome.resolve({ kind: "refused", why: `the run's conversation did not open: ${String(error)}` })
          throw error
        }
        outcome.resolve({ kind: "launched", run: id })
        await Promise.race([read.promise, stopped])
      } finally {
        ended(id, token, signal.aborted ? { kind: "stopped", by: { kind: "tend" } } : exit)
        over.delete(id)
        finished.resolve()
      }
    })
    return outcome.promise
  }

  return {
    launch,
    replace,
    live,
    end: async (tendy, by) => {
      const run = live(tendy)
      if (run === null) return
      const finishing = over.get(run.id) ?? Promise.resolve()
      enders.get(run.id)?.({ kind: "stopped", by })
      await finishing
    },
    holder: (token) => credentials.get(token) ?? null,
    all: () => [...records],
  }
}
