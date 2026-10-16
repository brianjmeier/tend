import { local, OWN_ACCOUNT, skillNameOf, type ActionProps, type InferActionInput, type LogGroup, type LogGroupListing, type ReportListing, type StationHealth, type StationHealthListing, type StationProps, type Tend } from "tend"
import { agentProgramsFor, withSkills } from "tend/agents"
import { zellij } from "tend/terminals"

import { closedWords, dismissedWords, failedAgainWords, fixBrief, fixedWords, goAheadWords, groupsWords, healthyWords, joinedWords, landedWords, reportBrief, WATCHER_BRIEF, yourBrief } from "./brief"
import { afterHealth, cannotFix, decodeBook, EMPTY_BOOK, encodeBook, failingStationsOf, failureOf, FIX_BOOK, fixNamed, landable, landedFix, letGo, openFixOf, opened, stationOn, withFixer, type Fix, type FixBook, type Moved } from "./fixes"
import { changeOf, landFixFrom, type LandingIo } from "./landing"
import { titled } from "./lib/action-titles"
import { agentSessionOf } from "./lib/caller"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import { findOrCreateSession } from "./lib/find-or-create-session"
import type { ManagedCommandHost, ManagedCommandRunner } from "./lib/managed-command"
import type { ManagedRepository } from "./lib/managed-workspaces"
import { continueSession } from "./lib/lane-session"
import { createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "./lib/profile-workers"
import { goalTitle, laneWorking, type WorkerCard, type WorkerTend } from "./lib/worker-delegation"
import type { WorkflowProfile } from "./lib/workflow-profile"
import {
  caseNamed, caseOfUplifter, decodeState, dismissed, EMPTY_STATE, encodeState, installed, isWatchDue, landed, needsUplifter, reportOfCase, specWritten, startedByYou, STATE,
  toldAll, wentAhead, watcherPassed, watcherSession, watcherSwitched, withReports, withUplifter, isLiteLLM, pickId, uplifterName, uplifterLadderSet, watcherPicked,
  type AgentPick, type Case, type GroupSeen, type State,
} from "./memory"
import { setupStationsOf, type Settings } from "./settings"
import { upkeepSkill } from "./skill"
import { drawOf, pickLabel, stationRowsOf, type UpkeepDraw } from "./view"

export type { UpkeepDraw } from "./view"

type UpkeepTend = Tend<UpkeepDraw, WorkerCard> & WorkerTend

export type UpkeepSeams = {
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  now: () => number
  environment: Readonly<Record<string, string | undefined>>
  commands: (tend: ManagedCommandHost) => ManagedCommandRunner
}

const UPKEEP_TITLES: Readonly<Record<string, string>> = {
  report: "Report a problem",
  goAhead: "Go ahead",
  dismiss: "Not a Tend problem",
  installed: "Installed",
  watch: "Log watcher on or off",
  uplifters: "Choose the uplifters' models",
  watcherModel: "Choose the log watcher's model",
  fix: "Fix in Upkeep",
  letGo: "Let it go",
}

const OFFERING_PROGRAMS = ["claude-code", "pi"] as const

const modelValuesOf = (models: unknown): string[] => {
  const listed = typeof models === "object" && models !== null ? (models as { models?: unknown }).models : undefined
  if (!Array.isArray(listed)) return []
  return listed.flatMap((entry) => {
    const value = typeof entry === "object" && entry !== null ? (entry as { value?: unknown }).value : undefined
    return typeof value === "string" ? [value] : []
  })
}

const delegationOf = (pick: AgentPick) => pick.program === "claude-code"
  ? { program: pick.program, model: pick.model, account: OWN_ACCOUNT }
  : { program: pick.program, model: pick.model }

const NO_REPORTS: ReportListing = { hosts: [], unreachable: [] }
const NO_HEALTH: StationHealthListing = { hosts: [], unreachable: [] }
const HISTORY_SHOWN = 3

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
const pickInput = { type: "object", properties: { program: { type: "string" }, model: { type: "string" } } } as const
const laddersInput = { ladder: { type: "array", items: pickInput, description: "The models uplifters start on, in order: one, or one then another to fall back to. Each must be offered on this Mac; never LiteLLM." } } as const
const watcherModelInput = { pick: { ...pickInput, description: "The log watcher's model; offered on this Mac, never LiteLLM." } } as const
const watchInput = { on: { type: "boolean", description: "true reads both daemons' logs every five minutes and hands new trouble to the watcher; false reads nothing and files nothing on its own." } } as const
const fixInput = {
  stationId: { type: "string", description: "The failing station's id, as the station health read names it." },
  machine: { type: "string", description: "The machine the station runs on, as the station health read names it: local, or the devbox." },
} as const
const landFixInput = { summary: { type: "string", description: "One line saying what you changed and why it fixes the failure; it becomes the commit subject, with your words after it in the body." } } as const
const cannotFixInput = { reason: { type: "string", description: "Why you cannot fix it, in one or two sentences Brian can act on." } } as const
const letGoInput = { fix: { type: "string", description: "The fix's id as the page names it, like F-3." } } as const

const mentions = (group: LogGroup, stationId: string): boolean =>
  [group.message, ...group.detail].some((line) => line.includes(`"${stationId}"`))

export const createUpkeepStation = (profile: WorkflowProfile, settings: Settings, seams: UpkeepSeams) => {
  const stationId = "upkeep"
  const base = profile.execution.machine()
  const skills = { [skillNameOf(upkeepSkill)!]: upkeepSkill }
  const programs = agentProgramsFor(base).map((program) => withSkills(program, skills))
  const machine = local({ terminal: zellij(), agent: programs[0]!, agents: programs.slice(1) })
  const { delegation, roster } = createProfileWorkers(profile, { namespace: "upkeep", environment: seams.environment, now: seams.now, machine, ...seams.workers })
  const { now } = seams

  let state: State | null = null
  let book: FixBook | null = null
  let health: StationHealthListing | null = null
  let listing: ReportListing = NO_REPORTS
  let groups: readonly GroupSeen[] = []
  let offered: readonly AgentPick[] = []
  let tail: Promise<unknown> = Promise.resolve()
  let landings: Promise<unknown> = Promise.resolve()
  const oneLandingAtATime = <T>(work: () => Promise<T>): Promise<T> => {
    const result = landings.then(work)
    landings = result.then(() => undefined, () => undefined)
    return result
  }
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
  const loadBook = async (): Promise<FixBook> => {
    if (book !== null) return book
    const loaded = await loadDurableFile(settings.fixesPath, { decode: decodeBook, missing: () => EMPTY_BOOK })
    if (!loaded.ok) throw new Error(`${FIX_BOOK.name} could not be read: ${loaded.error}`)
    book = loaded.value
    return book
  }
  const updateBook = <T>(change: (standing: FixBook) => { book: FixBook; value: T }): Promise<T> => {
    const result = tail.then(async () => {
      const changed = change(await loadBook())
      await saveDurableFile(settings.fixesPath, encodeBook(changed.book))
      book = changed.book
      return changed.value
    })
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const draw = async (tend: Tend<UpkeepDraw, WorkerCard>) => {
    const stations = stationRowsOf(await loadBook(), failingStationsOf(health ?? NO_HEALTH, stationId))
    await tend.draw(drawOf(await load(), listing, groups, offered, stations))
  }

  const isRunning = (ctx: StationProps, id: string): boolean => ctx.sessions.some((session) => session.id === id && laneWorking(session))
  const tell = (tend: UpkeepTend, ctx: StationProps, id: string, words: string): Promise<void> =>
    continueSession(tend.sessions, { id, running: isRunning(ctx, id) }, words, [], `upkeep-${profile.execution.newId()}`)

  const briefOf = (held: Case): string => {
    const report = reportOfCase(listing, held)
    if (report !== null) return reportBrief(held, report)
    return yourBrief(held, held.origin.kind === "you" ? held.origin.page : null)
  }

  const delegateOnLadder = async (tend: UpkeepTend, ctx: StationProps, brief: string, repository: ManagedRepository): Promise<string> => {
    const failures: string[] = []
    for (const pick of (await load()).agents.uplifters) {
      try {
        const worker = await delegation.delegate(tend, ctx, {
          role: "frontline",
          goal: brief,
          origin: { kind: "station", stationId, goal: goalTitle(brief) },
          workspace: { mode: "isolated", repository },
          ...delegationOf(pick),
        })
        return worker.sessionId
      } catch (error) {
        failures.push(`${pickLabel(pick)}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    throw new Error(`No uplifter could start — ${failures.join("; ")}`)
  }

  const nameUplifter = async (tend: UpkeepTend, held: Case): Promise<void> => {
    if (held.uplifter === null) return
    try { await tend.sessions.rename(held.uplifter, { displayName: uplifterName(held) }) }
    catch (error) { console.error(`[upkeep] ${held.id}: could not name its uplifter:`, error) }
  }

  const startUplifter = async (tend: UpkeepTend, ctx: StationProps, held: Case): Promise<string> => {
    const session = await delegateOnLadder(tend, ctx, briefOf(held), settings.workspaceRepo)
    await update((standing) => ({ state: withUplifter(standing, held.id, session), value: null }))
    await nameUplifter(tend, { ...held, uplifter: session })
    return session
  }

  const takeOffers = async (tend: UpkeepTend): Promise<void> => {
    const found: AgentPick[] = []
    for (const program of OFFERING_PROGRAMS) {
      const answer = await tend.stations.models({ stationId, program }).catch(() => null)
      for (const model of modelValuesOf(answer?.models)) {
        if (!isLiteLLM({ program, model })) found.push({ program, model })
      }
    }
    offered = found
  }

  const tellReporters = async (tend: UpkeepTend, held: Case, words: string): Promise<void> => {
    listing = await tend.reports.list()
    const watcher = (await load()).watcher.session
    const report = reportOfCase(listing, held)
    const sessions = report === null ? [] : [...new Set(report.filings.flatMap((filing) => filing.by === "agent" && filing.session.id !== watcher ? [filing.session.id] : []))]
    const told: string[] = []
    for (const session of sessions.filter((candidate) => !held.told.includes(candidate))) {
      try {
        await tend.sessions.send({ id: session, body: words, delivery: "queue", requestId: `upkeep-told-${held.id}-${session}` })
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
      ...delegationOf((await load()).agents.watcher),
    })
    await update((standing) => ({ state: watcherSession(standing, worker.sessionId), value: null }))
    await tend.sessions.rename(worker.sessionId, { displayName: `Log watcher · ${pickLabel((await load()).agents.watcher)}` })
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

  const startFixer = async (tend: UpkeepTend, ctx: StationProps, fix: Fix): Promise<{ id: string }> => {
    const history = await tend.stations.history({ stationId: fix.stationId, limit: HISTORY_SHOWN })
    const read = await tend.logs.groups().catch((): LogGroupListing => ({ hosts: [], unreachable: [] }))
    const trouble = read.hosts.filter((host) => host.machine === fix.machine).flatMap((host) => host.groups.filter((group) => mentions(group, fix.stationId)))
    const session = await delegateOnLadder(tend, ctx, fixBrief(fix, settings.setup, { history: history.changes, groups: trouble }), settings.setup.repository)
    await updateBook((standing) => ({ book: withFixer(standing, fix.id, session), value: null }))
    try { await tend.sessions.rename(session, { displayName: `${fix.id} · fix · ${fix.title}` }) }
    catch (error) { console.error(`[upkeep] ${fix.id}: could not name its fixer:`, error) }
    return { id: session }
  }

  const openFix = async (tend: UpkeepTend, station: StationHealth, machine: string): Promise<Fix> => {
    const standing = openFixOf(await loadBook(), station.stationId, machine)
    if (standing !== null) return standing
    const failure = failureOf(station)
    if (failure === null) throw new Error(`${station.title} on ${machine} is not failing.`)
    const source = await tend.stations.source({ stationId: station.stationId })
    return updateBook((standing) => {
      const made = opened(standing, { stationId: station.stationId, machine, title: station.title, destinationName: source.destinationName, failure, expectedSourceDigest: source.sourceDigest, at: now() })
      return { book: made.book, value: made.fix }
    })
  }

  const starting = new Map<string, Promise<{ id: string }>>()
  const fixerOf = (tend: UpkeepTend, ctx: StationProps, id: string): Promise<{ id: string }> => {
    const held = starting.get(id)
    if (held !== undefined) return held
    const started = (async () => {
      const fix = fixNamed(await loadBook(), id)
      return findOrCreateSession(tend.sessions, fix.fixer, () => startFixer(tend, ctx, fix))
    })().finally(() => starting.delete(id))
    starting.set(id, started)
    return started
  }

  const io = (tend: UpkeepTend): LandingIo => {
    const runner = seams.commands(tend)
    return { run: (argv, options) => runner.run(argv, options), load: (input) => tend.stations.load(input), now, newId: profile.execution.newId }
  }

  const cloneOf = async (session: string): Promise<string> => {
    const workspace = (await roster.entries()).find((entry) => entry.sessionId === session)?.workspace
    if (workspace?.mode !== "isolated") throw new Error("Upkeep keeps no clone for this session; only a fixer it started lands a fix.")
    return workspace.cwd
  }

  const MOVE_WORDS: Readonly<Record<Moved["move"], ((fix: Fix) => string) | null>> = {
    watching: null,
    "failed-again": failedAgainWords,
    "needs-you": null,
    healthy: healthyWords,
  }

  const moveFixes = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    const heard = health
    if (heard === null) return
    const at = now()
    const moves = await updateBook((standing) => {
      const after = afterHealth(standing, heard, at)
      return { book: after.book, value: after.moves }
    })
    for (const { fix, move } of moves) {
      const words = MOVE_WORDS[move]
      if (words !== null && fix.fixer !== null) await tell(tend, ctx, fix.fixer, words(fix))
      if (move === "healthy" && fix.fixer !== null) await tend.sessions.rest(fix.fixer)
    }
  }

  const pass = async (tend: UpkeepTend, ctx: StationProps) => {
    const failures: unknown[] = []
    const step = async (work: () => Promise<void>) => {
      try { await work() } catch (error) { failures.push(error) }
    }
    await step(() => takeOffers(tend))
    await step(() => takeReports(tend, ctx))
    await step(() => watch(tend, ctx))
    await step(() => moveFixes(tend, ctx))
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
    offers: { stationFailure: "fix" },
    loop: { every: "60s", run: (tend, ctx) => pass(tend as UpkeepTend, ctx) },
    stationHealth: {
      run: async (tend, heard, ctx) => {
        health = heard
        await moveFixes(tend as UpkeepTend, ctx)
        await draw(tend)
      },
    },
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
            const started = startedByYou(standing, now(), ctx.from?.page ?? null)
            return { state: started.state, value: started.opened }
          })
          const session = await startUplifter(tend as UpkeepTend, ctx, opened)
          await draw(tend)
          return { report: opened.id, session, open: { session } }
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
          await nameUplifter(tend as UpkeepTend, held)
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
          await tell(tend as UpkeepTend, ctx, waiting.uplifter, goAheadWords(waiting, setupStationsOf(settings.setup)))
          const held = await changed(tend, (standing) => {
            const went = wentAhead(standing, input.report)
            return { state: went.state, value: went.held }
          })
          await nameUplifter(tend as UpkeepTend, held)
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
      uplifters: {
        description: "Choose the models uplifters start on, in order: one, or one then another Upkeep falls back to when the first cannot start. Only models offered on this Mac; never LiteLLM.",
        input: laddersInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof laddersInput>) => {
          const ladder = input.ladder.map((pick) => ({ program: pick.program, model: pick.model }))
          await changed(tend, (standing) => ({ state: uplifterLadderSet(standing, ladder, offered), value: null }))
          return { uplifters: ladder.map(pickId) }
        },
      },
      watcherModel: {
        description: "Choose the log watcher's model. The watcher running now rests; the next one starts on this model. Only models offered on this Mac; never LiteLLM.",
        input: watcherModelInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof watcherModelInput>) => {
          const pick = { program: input.pick.program, model: input.pick.model }
          const resting = (await load()).watcher.session
          await changed(tend, (standing) => ({ state: watcherPicked(standing, pick, offered), value: null }))
          if (resting !== null) await tend.sessions.rest(resting)
          return { watcher: pickId(pick) }
        },
      },
      fix: {
        description: "Fix a failing station: Upkeep starts a fixer on this Mac in a clone of the setup, briefed with the failure, the station's recent changes and its tests, and opens it. Pressing it again opens the same fixer.",
        input: fixInput, access: "user",
        run: async (tend, input: InferActionInput<typeof fixInput>, ctx: ActionProps) => {
          if (input.stationId === stationId) throw new Error("Upkeep does not fix itself: press Restart, or start a Worker on it.")
          const read = await (tend as UpkeepTend).stations.health()
          health = read
          const station = stationOn(read, input.machine, input.stationId)
          if (station === null) throw new Error(`No station ${input.stationId} runs on ${input.machine}.`)
          const fix = await openFix(tend as UpkeepTend, station, input.machine)
          const provided = await fixerOf(tend as UpkeepTend, ctx, fix.id)
          await draw(tend)
          return { fix: fix.id, session: provided.id, open: { session: provided.id } }
        },
      },
      landFix: {
        description: "Land your fix: Upkeep runs the station's tests in your clone, checks the live checkout is on main with nothing uncommitted in the station and your clone's base still matches origin's station, loads the station from your clone through a guarded replace, commits only that station's files in the live checkout and pushes main. Every refusal says what to do, and lands nothing.",
        input: landFixInput,
        run: async (tend, input: InferActionInput<typeof landFixInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only a fix's fixer lands it.")
          const callsign = ctx.caller.kind === "agent" ? ctx.caller.callsign : session
          const { landed, landing } = await oneLandingAtATime(async () => {
            const fix = landable(await loadBook(), session)
            const landing = await landFixFrom(io(tend as UpkeepTend), settings.setup, fix, await cloneOf(session), changeOf(fix, input.summary, callsign))
            const landed = await updateBook((standing) => {
              const done = landedFix(standing, session, landing)
              return { book: done.book, value: done.fix }
            })
            return { landed, landing }
          })
          await draw(tend)
          return { fix: landed.id, sourceDigest: landing.sourceDigest, recorded: landing.recorded, next: landedWords(landed) }
        },
      },
      cannotFix: {
        description: "Say you cannot fix the station you were started on, with the reason. Brian sees it on Upkeep's page.",
        input: cannotFixInput,
        run: async (tend, input: InferActionInput<typeof cannotFixInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only a fix's fixer gives it up.")
          const fix = await updateBook((standing) => {
            const done = cannotFix(standing, session, input.reason)
            return { book: done.book, value: done.fix }
          })
          await draw(tend)
          return { fix: fix.id, waiting: "Brian" }
        },
      },
      letGo: {
        description: "Let a fix go: Upkeep stops watching it and its fixer stops.",
        input: letGoInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof letGoInput>) => {
          const fixer = fixNamed(await loadBook(), input.fix).fixer
          const fix = await updateBook((standing) => {
            const done = letGo(standing, input.fix)
            return { book: done.book, value: done.fix }
          })
          if (fixer !== null) await tend.sessions.rest(fixer)
          await draw(tend)
          return { fix: fix.id, closed: true }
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
