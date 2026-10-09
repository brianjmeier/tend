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
  caseNamed, caseOfUplifter, decodeState, dismissed, EMPTY_STATE, encodeState, installed, isWatchDue, landed, reportOfCase, specWritten, startedByYou, STATE,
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
  const load = async (): Promise<State> => {
    if (state !== null) return state
    const loaded = await loadDurableFile(settings.statePath, { decode: decodeState, missing: () => EMPTY_STATE })
    if (!loaded.ok) throw new Error(`${STATE.name} could not be read: ${loaded.error}`)
    state = loaded.value
    return state
  }
  const save = async (next: State): Promise<State> => {
    state = next
    await saveDurableFile(settings.statePath, encodeState(next))
    return next
  }
  const draw = async (tend: Tend<UpkeepDraw, WorkerCard>, standing: State) => {
    await tend.draw(drawOf(standing, listing, groups, settings.uplifter))
  }

  const isRunning = (ctx: StationProps, id: string): boolean => ctx.sessions.some((session) => session.id === id && laneWorking(session))
  const tell = (tend: UpkeepTend, ctx: StationProps, id: string, words: string): Promise<void> =>
    continueSession(tend.sessions, { id, running: isRunning(ctx, id) }, words, [])

  const spawnUplifter = async (tend: UpkeepTend, ctx: StationProps, held: Case, brief: string): Promise<string> => {
    const worker = await delegation.delegate(tend, ctx, {
      role: "frontline",
      goal: brief,
      origin: { kind: "station", stationId, goal: goalTitle(brief) },
      workspace: { mode: "isolated", repository: settings.workspaceRepo },
      ...settings.uplifter,
    })
    await tend.sessions.rename(worker.sessionId, { displayName: `${held.id} · ${held.title}` })
    return worker.sessionId
  }

  const reportersOf = (held: Case, watcher: string | null): string[] => {
    const report = reportOfCase(listing, held)
    if (report === null) return []
    const sessions = report.filings.flatMap((filing) => filing.by === "agent" && filing.session.id !== watcher ? [filing.session.id] : [])
    return [...new Set(sessions)].filter((session) => !held.told.includes(session))
  }

  const tellReporters = async (tend: UpkeepTend, standing: State, held: Case, words: string): Promise<State> => {
    const told: string[] = []
    for (const session of reportersOf(held, standing.watcher.session)) {
      try {
        await tend.sessions.send({ id: session, body: words, delivery: "queue" })
        told.push(session)
      } catch (error) {
        console.error(`[upkeep] ${held.id}: could not tell ${session}:`, error)
      }
    }
    return told.length === 0 ? standing : toldAll(standing, held.id, told)
  }

  const takeReports = async (tend: UpkeepTend, ctx: StationProps): Promise<State> => {
    listing = await tend.reports.list()
    const arrivals = withReports(await load(), listing)
    let standing = await save(arrivals.state)
    for (const fresh of arrivals.fresh) {
      const report = reportOfCase(listing, fresh)!
      const session = await spawnUplifter(tend, ctx, fresh, reportBrief(fresh, report))
      standing = await save(withUplifter(standing, fresh.id, session))
    }
    for (const back of arrivals.reopened) {
      const report = reportOfCase(listing, back)!
      const provided = await findOrCreateSession(tend.sessions, back.uplifter, async () => ({ id: await spawnUplifter(tend, ctx, back, reportBrief(back, report)) }))
      if (provided.how === "created") standing = await save(withUplifter(standing, back.id, provided.id))
      else await tell(tend, ctx, provided.id, joinedWords(back, report))
    }
    return standing
  }

  const spawnWatcher = async (tend: UpkeepTend, ctx: StationProps, first: string): Promise<{ id: string }> => {
    const worker = await delegation.delegate(tend, ctx, {
      role: "background",
      goal: `${WATCHER_BRIEF}\n\n${first}`,
      origin: { kind: "station", stationId, goal: goalTitle(WATCHER_BRIEF) },
      workspace: { mode: "conversation" },
      ...settings.watcher,
    })
    await tend.sessions.rename(worker.sessionId, { displayName: "Log watcher · Luna" })
    return { id: worker.sessionId }
  }

  const watch = async (tend: UpkeepTend, ctx: StationProps, standing: State): Promise<State> => {
    if (!isWatchDue(standing, now())) return standing
    const read: LogGroupListing = await tend.logs.groups()
    const passed = watcherPassed(standing, now(), read)
    groups = passed.fresh.length === 0 ? groups : passed.fresh
    let next = await save(passed.state)
    if (passed.fresh.length === 0) return next
    const words = groupsWords(passed.fresh)
    const provided = await findOrCreateSession(tend.sessions, next.watcher.session, () => spawnWatcher(tend, ctx, words))
    if (provided.id !== next.watcher.session) next = await save(watcherSession(next, provided.id))
    if (provided.how !== "created") await tell(tend, ctx, provided.id, words)
    return next
  }

  const pass = async (tend: UpkeepTend, ctx: StationProps) => {
    const standing = await watch(tend, ctx, await takeReports(tend, ctx))
    await draw(tend, standing)
  }

  const answered = async (tend: Tend<UpkeepDraw, WorkerCard>, standing: State) => {
    await draw(tend, await save(standing))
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
          const started = startedByYou(await load(), now())
          const session = await spawnUplifter(tend as UpkeepTend, ctx, started.opened, yourBrief(started.opened))
          await answered(tend, withUplifter(started.state, started.opened.id, session))
          return { report: started.opened.id, session }
        },
      },
      writeSpec: {
        description: "Write or rewrite the spec of the report you work: the title, problem, cause, change, tests and size. Brian reads it and presses Go ahead, or tells you what to change.",
        input: specInput,
        run: async (tend, input: InferActionInput<typeof specInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only the report's uplifter writes its spec.")
          const written = specWritten(await load(), session, input.title, { problem: input.problem, cause: input.cause, change: input.change, tests: input.tests, size: input.size as "reload" | "install" })
          await tend.sessions.rename(session, { displayName: `${written.held.id} · ${written.held.title}` })
          await answered(tend, written.state)
          return { report: written.held.id, waiting: "Brian's go-ahead" }
        },
      },
      notTend: {
        description: "Close the report you work as not a Tend problem, with the reason. Brian sees it, and the sessions that reported it are told.",
        input: reasonInput,
        run: async (tend, input: InferActionInput<typeof reasonInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only the report's uplifter closes it; Brian presses Not a Tend problem.")
          const standing = await load()
          const closed = dismissed(standing, caseOfUplifter(standing, session), "uplifter", input.reason)
          await answered(tend, await tellReporters(tend as UpkeepTend, closed.state, closed.held, closedWords(closed.held, input.reason)))
          return { report: closed.held.id, closed: true }
        },
      },
      goAhead: {
        description: "Go ahead: the uplifter builds its spec test-first, pushes to tend main, and lands it.",
        input: caseInput, access: "user",
        run: async (tend, input: InferActionInput<typeof caseInput>, ctx: ActionProps) => {
          const went = wentAhead(await load(), input.report)
          await answered(tend, went.state)
          if (went.held.uplifter !== null) await tell(tend as UpkeepTend, ctx, went.held.uplifter, goAheadWords(went.held, settings.contextsRoot))
          return { report: went.held.id, building: true }
        },
      },
      dismiss: {
        description: "Not a Tend problem: close the report; its uplifter stops and the sessions that reported it are told.",
        input: dismissInput, access: "user",
        run: async (tend, input: InferActionInput<typeof dismissInput>, ctx: ActionProps) => {
          const standing = await load()
          const closed = dismissed(standing, caseNamed(standing, input.report), "you", input.reason)
          if (closed.held.uplifter !== null) await tell(tend as UpkeepTend, ctx, closed.held.uplifter, dismissedWords(closed.held, input.reason))
          await answered(tend, await tellReporters(tend as UpkeepTend, closed.state, closed.held, closedWords(closed.held, input.reason)))
          return { report: closed.held.id, closed: true }
        },
      },
      landed: {
        description: "Say the fix of the report you work is on tend main: the commit and the size. Station code is done with its reload; app code waits for Brian's install.",
        input: landedInput,
        run: async (tend, input: InferActionInput<typeof landedInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only the report's uplifter says its fix landed.")
          const size = input.size as "reload" | "install"
          const done = landed(await load(), session, input.commit, size)
          const standing = size === "reload" ? await tellReporters(tend as UpkeepTend, done.state, done.held, fixedWords(done.held, input.commit, size)) : done.state
          await answered(tend, standing)
          return { report: done.held.id, waiting: size === "reload" ? "nothing" : "Brian's install" }
        },
      },
      installed: {
        description: "Installed: the app now carries the fix; the sessions that reported it are told.",
        input: caseInput, access: "user",
        run: async (tend, input: InferActionInput<typeof caseInput>) => {
          const done = installed(await load(), input.report)
          const commit = done.held.outcome.kind === "landed" ? done.held.outcome.commit : ""
          await answered(tend, await tellReporters(tend as UpkeepTend, done.state, done.held, fixedWords(done.held, commit, "install")))
          return { report: done.held.id, done: true }
        },
      },
      watch: {
        description: "Turn the log watcher on or off. Off reads no logs and files nothing on its own; reports from agents and from Brian still arrive.",
        input: watchInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof watchInput>) => {
          const standing = watcherSwitched(await load(), input.on)
          if (!input.on && standing.watcher.session !== null) await tend.sessions.rest(standing.watcher.session)
          await answered(tend, standing)
          return { on: input.on }
        },
      },
    }),
  })
}
