import { local, skillNameOf, type ActionProps, type InferActionInput, type LogGroupListing, type ReportListing, type StationProps, type Tend } from "tend"
import { agentProgramsFor, withSkills } from "tend/agents"
import { zellij } from "tend/terminals"

import { closedWords, dismissedWords, fixedWords, goAheadWords, groupsWords, joinedWords, reportBrief, WATCHER_BRIEF, yourBrief } from "./brief"
import { titled } from "./lib/action-titles"
import { agentSessionOf } from "./lib/caller"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import { findOrCreateSession } from "./lib/find-or-create-session"
import { continueSession } from "./lib/lane-session"
import { createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "./lib/profile-workers"
import { goalTitle, laneWorking, type WorkerCard, type WorkerTend } from "./lib/worker-delegation"
import type { WorkflowProfile } from "./lib/workflow-profile"
import {
  caseNamed, caseOfUplifter, decodeState, dismissed, EMPTY_STATE, encodeState, installed, isWatchDue, landed, needsUplifter, reportOfCase, specWritten, startedByYou, STATE,
  toldAll, wentAhead, watcherPassed, watcherSession, watcherSwitched, withReports, withUplifter, type Case, type GroupSeen, type State,
} from "./memory"
import type { Settings } from "./settings"
import { upkeepSkill } from "./skill"
import { drawOf, type UpkeepDraw } from "./view"

export type { UpkeepDraw } from "./view"

type UpkeepTend = Tend<UpkeepDraw, WorkerCard> & WorkerTend

export type UpkeepSeams = {
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  now: () => number
  environment: Readonly<Record<string, string | undefined>>
}

const UPKEEP_TITLES: Readonly<Record<string, string>> = {
  report: "Report a problem",
  goAhead: "Go ahead",
  dismiss: "Not a Tend problem",
  installed: "Installed",
  watch: "Log watcher on or off",
}

const NO_REPORTS: ReportListing = { hosts: [], unreachable: [] }

const specInput = {
  title: { type: "string", description: "One line naming the problem, as Brian will read it in the list." },
  problem: { type: "string", description: "What goes wrong, in plain words." },
  cause: { type: "string", description: "Why: the code that does it, with file and line." },
  change: { type: "string", description: "What you will change." },
  tests: { type: "string", description: "The tests that prove it: the one that fails today and passes after." },
  size: { type: "string", enum: ["reload", "install"], description: "reload when only station code under examples/stations changes; install when daemon, renderer, kit, protocol or app code changes." },
} as const
const reasonInput = { reason: { type: "string", description: "Why this is not a Tend problem, in one or two sentences." } } as const
const landedInput = {
  commit: { type: "string", description: "The tend commit on main that carries the fix." },
  size: { type: "string", enum: ["reload", "install"], description: "reload for station code, install for app code." },
} as const
const caseInput = { report: { type: "string", description: "The report's id as the page names it, like R-14." } } as const
const dismissInput = { ...caseInput, reason: { type: "string", description: "Why this is not a Tend problem." } } as const
const watchInput = { on: { type: "boolean", description: "true reads both daemons' logs every five minutes and hands new trouble to the watcher; false reads nothing and files nothing on its own." } } as const

export const createUpkeepStation = (profile: WorkflowProfile, settings: Settings, seams: UpkeepSeams) => {
  const stationId = "upkeep"
  const base = profile.execution.machine()
  const skills = { [skillNameOf(upkeepSkill)!]: upkeepSkill }
  const programs = agentProgramsFor(base).map((program) => withSkills(program, skills))
  const machine = local({ terminal: zellij(), agent: programs[0]!, agents: programs.slice(1) })
  const { delegation } = createProfileWorkers(profile, { namespace: "upkeep", environment: seams.environment, now: seams.now, machine, ...seams.workers })
  const { now } = seams

  let state: State | null = null
  let listing: ReportListing = NO_REPORTS
  let groups: readonly GroupSeen[] = []
  let tail: Promise<unknown> = Promise.resolve()
  const load = async (): Promise<State> => {
    if (state !== null) return state
    const loaded = await loadDurableFile(settings.statePath, { decode: decodeState, missing: () => EMPTY_STATE })
    if (!loaded.ok) throw new Error(`${STATE.name} could not be read: ${loaded.error}`)
    state = loaded.value
    return state
  }
  const update = <T>(change: (standing: State) => { state: State; value: T }): Promise<T> => {
    const result = tail.then(async () => {
      const changed = change(await load())
      await saveDurableFile(settings.statePath, encodeState(changed.state))
      state = changed.state
      return changed.value
    })
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const draw = async (tend: Tend<UpkeepDraw, WorkerCard>) => {
    await tend.draw(drawOf(await load(), listing, groups, settings.uplifter))
  }

  const isRunning = (ctx: StationProps, id: string): boolean => ctx.sessions.some((session) => session.id === id && laneWorking(session))
  const tell = (tend: UpkeepTend, ctx: StationProps, id: string, words: string): Promise<void> =>
    continueSession(tend.sessions, { id, running: isRunning(ctx, id) }, words, [])

  const briefOf = (held: Case): string => {
    const report = reportOfCase(listing, held)
    return report === null ? yourBrief(held) : reportBrief(held, report)
  }

  const startUplifter = async (tend: UpkeepTend, ctx: StationProps, held: Case): Promise<string> => {
    const brief = briefOf(held)
    const worker = await delegation.delegate(tend, ctx, {
      role: "frontline",
      goal: brief,
      origin: { kind: "station", stationId, goal: goalTitle(brief) },
      workspace: { mode: "isolated", repository: settings.workspaceRepo },
      ...settings.uplifter,
    })
    await update((standing) => ({ state: withUplifter(standing, held.id, worker.sessionId), value: null }))
    try { await tend.sessions.rename(worker.sessionId, { displayName: `${held.id} · ${held.title}` }) }
    catch (error) { console.error(`[upkeep] ${held.id}: could not name its uplifter:`, error) }
    return worker.sessionId
  }

  const tellReporters = async (tend: UpkeepTend, held: Case, words: string): Promise<void> => {
    listing = await tend.reports.list()
    const watcher = (await load()).watcher.session
    const report = reportOfCase(listing, held)
    const sessions = report === null ? [] : [...new Set(report.filings.flatMap((filing) => filing.by === "agent" && filing.session.id !== watcher ? [filing.session.id] : []))]
    const told: string[] = []
    for (const session of sessions.filter((candidate) => !held.told.includes(candidate))) {
      try {
        await tend.sessions.send({ id: session, body: words, delivery: "queue" })
        told.push(session)
      } catch (error) {
        console.error(`[upkeep] ${held.id}: could not tell ${session}:`, error)
      }
    }
    if (told.length > 0) await update((standing) => ({ state: toldAll(standing, held.id, told), value: null }))
  }

  const takeReports = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    if (tend.reports === undefined) throw new Error("This Tend build keeps no reports: Upkeep starts with the build after alpha.89 — install it.")
    listing = await tend.reports.list()
    const arrivals = await update((standing) => {
      const arrived = withReports(standing, listing)
      return { state: arrived.state, value: arrived }
    })
    for (const held of (await load()).cases.filter(needsUplifter)) await startUplifter(tend, ctx, held)
    for (const back of arrivals.reopened) {
      if (back.uplifter === null) continue
      const report = reportOfCase(listing, back)!
      const provided = await findOrCreateSession(tend.sessions, back.uplifter, async () => ({ id: await startUplifter(tend, ctx, back) }))
      if (provided.how !== "created") await tell(tend, ctx, provided.id, joinedWords(back, report))
    }
    for (const closed of arrivals.joinedDismissed) {
      if (closed.outcome.kind === "dismissed") await tellReporters(tend, closed, closedWords(closed, closed.outcome.reason))
    }
  }

  const spawnWatcher = async (tend: UpkeepTend, ctx: StationProps, first: string): Promise<{ id: string }> => {
    const worker = await delegation.delegate(tend, ctx, {
      role: "background",
      goal: `${WATCHER_BRIEF}\n\n${first}`,
      origin: { kind: "station", stationId, goal: goalTitle(WATCHER_BRIEF) },
      workspace: { mode: "conversation" },
      ...settings.watcher,
    })
    await update((standing) => ({ state: watcherSession(standing, worker.sessionId), value: null }))
    await tend.sessions.rename(worker.sessionId, { displayName: "Log watcher · Luna" })
    return { id: worker.sessionId }
  }

  const watch = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    if (!isWatchDue(await load(), now())) return
    const read: LogGroupListing = await tend.logs.groups()
    const at = now()
    const fresh = watcherPassed(await load(), at, read).fresh
    if (fresh.length > 0) {
      const words = groupsWords(fresh)
      const provided = await findOrCreateSession(tend.sessions, (await load()).watcher.session, () => spawnWatcher(tend, ctx, words))
      if (provided.how !== "created") await tell(tend, ctx, provided.id, words)
      groups = fresh
    }
    await update((standing) => ({ state: watcherPassed(standing, at, read).state, value: null }))
  }

  const pass = async (tend: UpkeepTend, ctx: StationProps) => {
    const failures: unknown[] = []
    const step = async (work: () => Promise<void>) => {
      try { await work() } catch (error) { failures.push(error) }
    }
    await step(() => takeReports(tend, ctx))
    await step(() => watch(tend, ctx))
    await draw(tend)
    if (failures.length > 0) throw failures[0]
  }

  const changed = async <T>(tend: Tend<UpkeepDraw, WorkerCard>, change: (standing: State) => { state: State; value: T }): Promise<T> => {
    const value = await update(change)
    await draw(tend)
    return value
  }

  return defineWorkerStation<UpkeepDraw, WorkerCard>(delegation, {
    id: stationId,
    title: "Upkeep",
    icon: "wrench",
    machine,
    loop: { every: "60s", run: (tend, ctx) => pass(tend as UpkeepTend, ctx) },
    sessionLifecycle: {
      remove: (tend, event, ctx) => delegation.remove(tend as UpkeepTend, event, ctx),
      restore: (tend, session) => delegation.restore(tend as UpkeepTend, session),
    },
    actions: titled(UPKEEP_TITLES, {}, {
      report: {
        description: "Start an uplifter that waits for your words about what went wrong with Tend: it finds the place, writes the spec on its board, and waits for your go-ahead.",
        input: {}, access: "user", delegable: true,
        run: async (tend, _input, ctx: ActionProps) => {
          const opened = await update((standing) => {
            const started = startedByYou(standing, now())
            return { state: started.state, value: started.opened }
          })
          const session = await startUplifter(tend as UpkeepTend, ctx, opened)
          await draw(tend)
          return { report: opened.id, session }
        },
      },
      writeSpec: {
        description: "Write or rewrite the spec of the report you work: the title, problem, cause, change, tests and size. Brian reads it and presses Go ahead, or tells you what to change.",
        input: specInput,
        run: async (tend, input: InferActionInput<typeof specInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only the report's uplifter writes its spec.")
          const spec = { problem: input.problem, cause: input.cause, change: input.change, tests: input.tests, size: input.size as "reload" | "install" }
          const held = await changed(tend, (standing) => {
            const written = specWritten(standing, session, input.title, spec)
            return { state: written.state, value: written.held }
          })
          await tend.sessions.rename(session, { displayName: `${held.id} · ${held.title}` })
          return { report: held.id, waiting: "Brian's go-ahead" }
        },
      },
      notTend: {
        description: "Close the report you work as not a Tend problem, with the reason. Brian sees it, and the sessions that reported it are told.",
        input: reasonInput,
        run: async (tend, input: InferActionInput<typeof reasonInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only the report's uplifter closes it; Brian presses Not a Tend problem.")
          const held = await changed(tend, (standing) => {
            const closed = dismissed(standing, caseOfUplifter(standing, session), "uplifter", input.reason)
            return { state: closed.state, value: closed.held }
          })
          await tellReporters(tend as UpkeepTend, held, closedWords(held, input.reason))
          return { report: held.id, closed: true }
        },
      },
      goAhead: {
        description: "Go ahead: the uplifter builds its spec test-first, pushes to tend main, and lands it.",
        input: caseInput, access: "user",
        run: async (tend, input: InferActionInput<typeof caseInput>, ctx: ActionProps) => {
          const waiting = wentAhead(await load(), input.report).held
          if (waiting.uplifter === null) throw new Error(`${waiting.id} has no uplifter to build it.`)
          await tell(tend as UpkeepTend, ctx, waiting.uplifter, goAheadWords(waiting, settings.setupStations))
          const held = await changed(tend, (standing) => {
            const went = wentAhead(standing, input.report)
            return { state: went.state, value: went.held }
          })
          return { report: held.id, building: true }
        },
      },
      dismiss: {
        description: "Not a Tend problem: close the report; its uplifter stops and the sessions that reported it are told.",
        input: dismissInput, access: "user",
        run: async (tend, input: InferActionInput<typeof dismissInput>, ctx: ActionProps) => {
          const held = await changed(tend, (standing) => {
            const closed = dismissed(standing, caseNamed(standing, input.report), "you", input.reason)
            return { state: closed.state, value: closed.held }
          })
          if (held.uplifter !== null) await tell(tend as UpkeepTend, ctx, held.uplifter, dismissedWords(held, input.reason))
          await tellReporters(tend as UpkeepTend, held, closedWords(held, input.reason))
          return { report: held.id, closed: true }
        },
      },
      landed: {
        description: "Say the fix of the report you work is on tend main: the commit and the size. Station code is done with its reload; app code waits for Brian's install.",
        input: landedInput,
        run: async (tend, input: InferActionInput<typeof landedInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only the report's uplifter says its fix landed.")
          const size = input.size as "reload" | "install"
          const held = await changed(tend, (standing) => {
            const done = landed(standing, session, input.commit, size)
            return { state: done.state, value: done.held }
          })
          if (size === "reload") await tellReporters(tend as UpkeepTend, held, fixedWords(held, input.commit, size))
          return { report: held.id, waiting: size === "reload" ? "nothing" : "Brian's install" }
        },
      },
      installed: {
        description: "Installed: the app now carries the fix; the sessions that reported it are told.",
        input: caseInput, access: "user",
        run: async (tend, input: InferActionInput<typeof caseInput>) => {
          const held = await changed(tend, (standing) => {
            const done = installed(standing, input.report)
            return { state: done.state, value: done.held }
          })
          const commit = held.outcome.kind === "landed" ? held.outcome.commit : ""
          await tellReporters(tend as UpkeepTend, held, fixedWords(held, commit, "install"))
          return { report: held.id, done: true }
        },
      },
      watch: {
        description: "Turn the log watcher on or off. Off reads no logs and files nothing on its own; reports from agents and from Brian still arrive.",
        input: watchInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof watchInput>) => {
          const standing = await changed(tend, (held) => {
            const switched = watcherSwitched(held, input.on)
            return { state: switched, value: switched }
          })
          if (!input.on && standing.watcher.session !== null) await tend.sessions.rest(standing.watcher.session)
          return { on: input.on }
        },
      },
    }),
  })
}
