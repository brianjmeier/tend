import type { Skill, TendyId } from "../../../../packages/protocol/src/index"
import { gated, tendGuidance, type Capabilities, type LaunchPlan, type Program, type ProgramEvent, type Running } from "../../../../packages/programs/src/index"
import { liveRun, RunId, type Run, type RunEnd } from "../../../../packages/programs/src/run"
import type { World } from "../../../../packages/world/src/index"
import type { DaemonScope } from "../scope/daemon-runtime"
import { ownTask, type Report } from "../scope/task"

export type Helper = { readonly command: string; readonly args: readonly string[] }

export type RunsOptions = {
  readonly world: World
  readonly program: Program
  readonly scope: DaemonScope
  readonly report: Report
  readonly under: string
  readonly socket: string
  readonly helper: Helper
  readonly opened: (tendy: TendyId, run: RunId, running: Running, can: Capabilities) => void
}

export type Launching = { readonly tendy: TendyId; readonly skills: readonly Skill[]; readonly brief: string }

export type Launched = { readonly kind: "launched"; readonly run: RunId } | { readonly kind: "refused"; readonly why: string }

export type Runs = {
  launch(launching: Launching): Promise<Launched>
  holder(credential: string): TendyId | null
  all(): readonly Run[]
}

export const TOKEN_VARIABLE = "TEND_TENDY_TOKEN"

const CREDENTIAL_BYTES = 32

const hex = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")

const briefed = (brief: string): readonly string[] => (brief.trim() === "" ? [] : [`Your brief: ${brief}`])

export const runs = (options: RunsOptions): Runs => {
  const { world, program, scope, report, under, socket, helper, opened } = options
  const records: Run[] = []
  const credentials = new Map<string, TendyId>()
  const starting = new Set<TendyId>()

  const at = (): string => new Date(world.clock.now()).toISOString()
  const update = (id: RunId, change: (run: Run) => Run): void => {
    const index = records.findIndex((run) => run.id === id)
    if (index >= 0) records[index] = change(records[index]!)
  }
  const credential = (): string => {
    const bytes = new Uint8Array(CREDENTIAL_BYTES)
    world.random.fill(bytes)
    return hex(bytes)
  }

  const planFor = async (run: RunId, launching: Launching, token: string): Promise<LaunchPlan> => {
    const cwd = `${under}/work/${launching.tendy}`
    const folder = `${under}/runs/${run}`
    await world.files.createDirAll(cwd)
    await world.files.createDirAll(folder)
    const guidance = tendGuidance()
    const env = { [TOKEN_VARIABLE]: token }
    return {
      cwd,
      folder,
      guidance: { items: [...guidance.items, ...briefed(launching.brief)] },
      skills: launching.skills,
      route: { program: program.name, credential: { kind: "own" }, model: null, effort: null },
      mcp: { command: helper.command, args: [...helper.args, "mcp", "--socket", socket], env },
      hook: gated(program.can()) ? { command: helper.command, args: [...helper.args, "hook", "--socket", socket, "--program", program.name], env } : null,
      resume: null,
    }
  }

  const ended = (run: RunId, token: string, why: RunEnd): void => {
    credentials.delete(token)
    update(run, (record) => ({ ...record, ended: { at: at(), why } }))
  }

  const launch = async (launching: Launching): Promise<Launched> => {
    const { tendy } = launching
    if (liveRun(records, tendy) !== null || starting.has(tendy)) return { kind: "refused", why: `${tendy} has a live run already; replacing a run is not wired yet` }
    if (!scope.accepting) return { kind: "refused", why: "the daemon is stopping" }
    starting.add(tendy)
    try {
      return await started(launching)
    } finally {
      starting.delete(tendy)
    }
  }

  const started = async (launching: Launching): Promise<Launched> => {
    const { tendy } = launching
    const id = RunId.spelled(`run-${world.ids.mint()}`)
    const token = credential()
    const plan = await planFor(id, launching, token)
    const outcome = Promise.withResolvers<Launched>()
    ownTask(scope, `the run ${id} of ${tendy}`, report, async (signal) => {
      const launched = await program.launch(plan, signal).catch((error: unknown) => ({ kind: "invalid", why: String(error) }) as const)
      if (launched.kind !== "running") {
        outcome.resolve({ kind: "refused", why: `${program.name} did not start: ${launched.why}` })
        return
      }
      records.push({ id, tendy, plan, startedAt: at(), token: null, ended: null })
      credentials.set(token, tendy)
      let exit: RunEnd = { kind: "exited", code: null }
      const over = Promise.withResolvers<void>()
      const seen = (event: ProgramEvent): void => {
        if (event.kind === "resumable") update(id, (record) => ({ ...record, token: event.token }))
        if (event.kind === "exited") exit = { kind: "exited", code: event.code }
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
            over.resolve()
            throw error
          }
          over.resolve()
        },
      }
      const stopped = new Promise<void>((resolve) => {
        if (signal.aborted) resolve()
        signal.addEventListener("abort", () => resolve(), { once: true })
      })
      try {
        try {
          opened(tendy, id, watched, program.can())
        } catch (error) {
          outcome.resolve({ kind: "refused", why: `the run's conversation did not open: ${String(error)}` })
          throw error
        }
        outcome.resolve({ kind: "launched", run: id })
        await Promise.race([over.promise, stopped])
      } finally {
        ended(id, token, signal.aborted ? { kind: "stopped", by: { kind: "tend" } } : exit)
      }
    })
    return outcome.promise
  }

  return {
    launch,
    holder: (token) => credentials.get(token) ?? null,
    all: () => [...records],
  }
}
