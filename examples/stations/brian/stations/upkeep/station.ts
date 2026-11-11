import { local, skillNameOf, type ActionProps, type StationAgentsFence, type ActionSection, type InferActionInput, type LogGroup, type LogGroupListing, type ReportListing, type StationHealthListing, type StationProps, type Tend } from "tend"
import { agentProgramsFor, withSkills } from "tend/agents"
import { zellij } from "tend/terminals"

import {
  buildBrief, closedWords, dismissedWords, failedAgainWords, fixBrief, fixedWords, groupsWords, handedMail, healthyWords, holdWords, KEEPER_NAME, keeperBrief, landedKeeperWords,
  landedWords, noAnswerWords, rebuildWords, reporterAnswerWords, revivedWords, reporterQuestionWords, settledAskWords, stationFailingWords, WATCHER_BRIEF, yourReportWords,
} from "./brief"
import { afterHealth, cannotFix, failingStationsOf, failureOf, FIXES_FILE, fixNamed, landable, landedFix, letGo, openFixOf, opened, stationOn, withFixer, type Fix, type Moved } from "./fixes"
import { CLONE_SWEEP_EVERY_MS, createCloneSweep, type CloneSweepIo, type KeptClone } from "./clones"
import { changeOf, landFixFrom, type LandingIo } from "./landing"
import { setupInStep } from "./setup-check"
import { titled } from "./lib/action-titles"
import { agentSessionOf } from "./lib/caller"
import { messageOf } from "./lib/errors"
import { findOrCreateSession, isOnBoard } from "./lib/find-or-create-session"
import type { ManagedCommandHost, ManagedCommandRunner } from "./lib/managed-command"
import type { ManagedRepository } from "./lib/managed-workspaces"
import { inSeries } from "./lib/in-series"
import { speakableGoal } from "./lib/delegation-admission"
import { activationScopeOf, continueSession } from "./lib/lane-session"
import { PassStopped, passSteps } from "./lib/pass-step"
import { renamedTo, renameSession } from "./lib/session-identity"
import { createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "./lib/profile-workers"
import { goalTitle, laneWorking, type WorkerCard, type WorkerTend } from "./lib/worker-delegation"
import type { WorkflowProfile } from "./lib/workflow-profile"
import { finalMessageOf, itemOf, textOf, type WorkerTranscript } from "./lib/worker-diagnostics"
import {
  askedOnBoard, askedReporters, askedYou, askMarkOf, BUILDER_IDLE_MS, builderBack, builderExited, builderRevived, builderStopped, keeperCase, STOPPED, buildRefused, buildStarted, builderName, caseNamed, dismissed, failureKeyOf, failureMailed, failuresHeard, handed, held, installed, isLiteLLM, isWatchDue, joinedTo, keeperOnly, keeperRenewed,
  landed, merged, pickId, REPORTER_ANSWERS_MS, reporterAnswered, reportOfCase, retiredAll, specWritten, startedByYou, STATE_FILE, swept, toBuild, toHand, toldAll,
  uplifterPicked, watcherPassed, watcherPicked, watcherSession, watcherSwitched, withReports, youAnswered,
  type AgentPick, type Case, type GroupSeen, type State,
} from "./memory"
import { setupStationsOf, UPKEEP_SETTINGS, type Settings } from "./settings"
import { carryingRelease, type ReleaseIo } from "./release"
import { upkeepSkill } from "./skill"
import { storedAt } from "./stored"
import { drawOf, pickLabel, stationRowsOf, type UpkeepDraw } from "./view"
import { EMPTY_BOOK, isUnread, listingOf, readInto, sinceOf, type ReportLister } from "./report-book"

export type { UpkeepDraw } from "./view"

type UpkeepTend = Tend<UpkeepDraw, WorkerCard> & WorkerTend

export type UpkeepSeams = {
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  now: () => number
  wait: (ms: number, signal: AbortSignal) => Promise<void>
  environment: Readonly<Record<string, string | undefined>>
  commands: (tend: ManagedCommandHost) => ManagedCommandRunner
}

const UPKEEP_TITLES: Readonly<Record<string, string>> = {
  report: "Report a problem",
  keeper: "Open the keeper",
  dismiss: "Not a Tend problem",
  watch: "Log watcher on or off",
  uplifters: "Choose the uplifters' model",
  watcherModel: "Choose the log watcher's model",
  fix: "Fix in Upkeep",
  letGo: "Let it go",
}

export const UPKEEP_AGENTS: StationAgentsFence = { programs: ["claude-code", "pi"], providers: { deny: ["litellm"] } }

const OFFERING_PROGRAMS = ["claude-code", "pi"] as const

const modelValuesOf = (models: unknown): string[] => {
  const listed = typeof models === "object" && models !== null ? (models as { models?: unknown }).models : undefined
  if (!Array.isArray(listed)) return []
  return listed.flatMap((entry) => {
    const value = typeof entry === "object" && entry !== null ? (entry as { value?: unknown }).value : undefined
    return typeof value === "string" ? [value] : []
  })
}

const delegationOf = (pick: AgentPick) => ({ program: pick.program, model: pick.model })

const NO_REPORTS: ReportListing = { hosts: [], unreachable: [] }
const NO_HEALTH: StationHealthListing = { hosts: [], unreachable: [] }
const HISTORY_SHOWN = 3
const KEEPER_GRANTS = [
  { operations: ["updates.install", "updates.switch"], resources: ["@tool"] },
  { operations: ["sessions.send", "sessions.transcript"], resources: ["@sessions"] },
  { operations: ["reports.list", "logs.groups"], resources: ["@tool"] },
]

const caseInput = { report: { type: "string", description: "The report's id as the page names it, like R-14." } } as const
const specInput = {
  ...caseInput,
  title: { type: "string", description: "One line naming the problem, as Brian will read it in the list." },
  problem: { type: "string", description: "What goes wrong, in plain words." },
  cause: { type: "string", description: "Why: the code that does it, with file and line." },
  change: { type: "string", description: "What the builder will change." },
  tests: { type: "string", description: "The tests that prove it: the one that fails today and passes after." },
  size: { type: "string", enum: ["reload", "install"], description: "reload when only station code under examples/stations changes; install when daemon, renderer, kit, protocol or app code changes." },
} as const
const reasonInput = { ...caseInput, reason: { type: "string", description: "Why this is not a Tend problem, in one or two sentences." } } as const
const mergeInput = { ...caseInput, into: { type: "string", description: "The open report of the same trouble it joins, like R-9." } } as const
const askInput = { ...caseInput, question: { type: "string", description: "The question, plain and short, with the facts it needs." } } as const
const optionInput = { type: "object", properties: { label: { type: "string", description: "The answer, a few words." }, consequence: { type: "string", description: "What choosing it would change." } } } as const
const askYouInput = { ...askInput, options: { type: "array", items: optionInput, description: "Two to four answers, your recommendation first; [] when only his words answer it." } } as const
const holdInput = { reason: { type: "string", description: "What stops the build, in one or two sentences the keeper can act on." } } as const
const landedInput = {
  commit: { type: "string", description: "The tend commit on main that carries the fix." },
  size: { type: "string", enum: ["reload", "install"], description: "reload for station code, install for app code." },
} as const
const ANSWER_READ_AFTER_MS = 60 * 1000
const dismissInput = { ...caseInput, reason: { type: "string", description: "Why this is not a Tend problem." } } as const
const pickInput = { type: "object", properties: { program: { type: "string" }, model: { type: "string" } } } as const
const uplifterInput = { pick: { ...pickInput, description: "The model uplifters start on; offered on this Mac, never LiteLLM. Settings › Agents' ladder moves them on a spent limit." } } as const
const watcherModelInput = { pick: { ...pickInput, description: "The log watcher's model; offered on this Mac, never LiteLLM." } } as const
const watchInput = { on: { type: "boolean", description: "true reads both daemons' logs every five minutes and hands new trouble to the watcher; false reads nothing and files nothing on its own." } } as const
const fixInput = {
  stationId: { type: "string", description: "The failing station's id, as the station health read names it." },
  machine: { type: "string", description: "The machine the station runs on, as the station health read names it: local, or the devbox." },
} as const
const landFixInput = { summary: { type: "string", description: "One line saying what you changed and why it fixes the failure; it becomes the commit subject, with your words after it in the body." } } as const
const cannotFixInput = { reason: { type: "string", description: "Why you cannot fix it, in one or two sentences Brian can act on." } } as const
const letGoInput = { fix: { type: "string", description: "The fix's id as the page names it, like F-3." } } as const

const PASS_SLOW_MS = 60 * 1000
const PASS_STEP_LIMIT_MS = 5 * 60 * 1000
const SLOWEST_NAMED = 3

type Took = { step: string; ms: number }

const secondsOf = (ms: number): string => `${(ms / 1000).toFixed(1)}s`

const slowPassLine = (total: number, took: readonly Took[]): string =>
  `[upkeep] a pass took ${secondsOf(total)}; slowest: ${[...took].sort((a, b) => b.ms - a.ms).slice(0, SLOWEST_NAMED).map((one) => `${one.step} ${secondsOf(one.ms)}`).join(", ")}`

const mentions = (group: LogGroup, stationId: string): boolean =>
  [group.message, ...group.detail].some((line) => line.split(/[^\w-]+/).includes(stationId))

export const createUpkeepStation = (profile: WorkflowProfile, settings: Settings, seams: UpkeepSeams) => {
  const stationId = "upkeep"
  const base = profile.execution.machine()
  const skills = { [skillNameOf(upkeepSkill)!]: upkeepSkill }
  const programs = agentProgramsFor(base).map((program) => withSkills(program, skills))
  const machine = local({ terminal: zellij(), agent: programs[0]!, agents: programs.slice(1) })
  const { delegation, roster, clones, clonesRoot, peers } = createProfileWorkers(profile, { namespace: "upkeep", environment: seams.environment, now: seams.now, machine, idleClones: "leave", finishedPrs: "archive", checksRestedWork: false, ...seams.workers })
  const { now } = seams

  let health: StationHealthListing | null = null
  let listing: ReportListing = NO_REPORTS
  let book = EMPTY_BOOK
  let groups: readonly GroupSeen[] = []
  let offered: readonly AgentPick[] = []
  let kept: readonly KeptClone[] = []
  const cloneSweep = createCloneSweep()
  const oneLandingAtATime = inSeries()
  const { within, current: stopOf } = activationScopeOf<AbortSignal>("Upkeep")
  const series = inSeries()
  const inTurn = <R>(run: () => Promise<R>): Promise<R> => {
    const stop = stopOf()
    return series(async () => {
      stop.throwIfAborted()
      return run()
    })
  }
  const commandsOf = (tend: UpkeepTend): ManagedCommandRunner => {
    const runner = seams.commands(tend)
    return { run: (argv, options) => runner.run(argv, { ...options, signal: stopOf() }) }
  }
  const upkeepFile = storedAt(settings.statePath, STATE_FILE, { inTurn, always: series })
  const fixesFile = storedAt(settings.fixesPath, FIXES_FILE, { inTurn, always: series })
  const draw = async (tend: Tend<UpkeepDraw, WorkerCard>) => {
    const stations = stationRowsOf(await fixesFile.read(), failingStationsOf(health ?? NO_HEALTH, stationId))
    await tend.draw(drawOf(await upkeepFile.read(), listing, groups, offered, stations, kept, book.outages))
  }

  const isRunning = (ctx: StationProps, id: string): boolean => ctx.sessions.some((session) => session.id === id && laneWorking(session))
  const newRequestId = (): string => `upkeep-${profile.execution.newId()}`

  const tell = (tend: UpkeepTend, ctx: StationProps, id: string, words: string, requestId: string): Promise<void> =>
    continueSession(tend.sessions, { id, running: isRunning(ctx, id) }, speakableGoal(words), [], requestId)

  const delegateUplifter = async (tend: UpkeepTend, ctx: StationProps, words: string, repository: ManagedRepository): Promise<string> => {
    const brief = speakableGoal(words)
    const pick = (await upkeepFile.read()).agents.uplifter
    stopOf().throwIfAborted()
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
      throw new Error(`No uplifter could start on ${pickLabel(pick)}: ${messageOf(error)}`)
    }
  }

  const rename = async (tend: UpkeepTend, session: string, name: string): Promise<void> => {
    try { await renameSession(tend.sessions, session, renamedTo(name)) }
    catch (error) { console.error(`[upkeep] could not name ${session}:`, error) }
  }

  const spawnKeeper = async (tend: UpkeepTend, ctx: StationProps, first: string, handing: readonly string[]): Promise<{ id: string }> => {
    const session = await delegateUplifter(tend, ctx, `${keeperBrief(setupStationsOf(settings.setup))}\n\n${first}`, settings.workspaceRepo)
    await upkeepFile.update((standing) => ({ next: keeperRenewed(standing, session, handing), value: null }))
    await rename(tend, session, KEEPER_NAME)
    return { id: session }
  }

  const toKeeper = async (tend: UpkeepTend, ctx: StationProps, words: string, handing: readonly string[], requestId: string): Promise<string> => {
    const provided = await findOrCreateSession(tend.sessions, (await upkeepFile.read()).keeper, () => spawnKeeper(tend, ctx, words, handing))
    if (provided.how !== "created") await tell(tend, ctx, provided.id, words, requestId)
    return provided.id
  }

  const tellKeeper = async (tend: UpkeepTend, ctx: StationProps, words: string, handing: readonly string[], requestId: string): Promise<void> => {
    try { await toKeeper(tend, ctx, words, handing, requestId) }
    catch (error) { console.error("[upkeep] could not tell the keeper:", error) }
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

  const reportersOf = (standing: State, held: Case): { held: Case; sessions: readonly string[] }[] =>
    [held, ...joinedTo(standing, held.id)].map((one) => {
      const report = reportOfCase(listing, one)
      const sessions = report === null ? [] : report.filings.flatMap((filing) => filing.by === "agent" && filing.session.id !== standing.watcher.session && filing.session.id !== standing.keeper ? [filing.session.id] : [])
      return { held: one, sessions: [...new Set(sessions)] }
    })

  const readReports = async (tend: UpkeepTend): Promise<void> => {
    const lister: ReportLister = tend.reports
    const answer = await lister.list({ since: sinceOf(book) })
    const read = readInto(book, answer, now())
    book = read.book
    listing = listingOf(book)
    for (const outage of read.began) console.error(`[upkeep] ${outage.machine} reports unread: ${outage.detail}`)
  }

  const tellReporters = async (tend: UpkeepTend, held: Case, words: string): Promise<void> => {
    await readReports(tend)
    for (const { held: one, sessions } of reportersOf(await upkeepFile.read(), held)) {
      const told: string[] = []
      for (const session of sessions.filter((candidate) => !one.told.includes(candidate))) {
        try {
          await tend.sessions.send({ id: session, body: speakableGoal(words), delivery: "steer", when: "now", requestId: `upkeep-told-${one.id}-${session}` })
          told.push(session)
        } catch (error) {
          console.error(`[upkeep] ${one.id}: could not tell ${session}:`, error)
        }
      }
      if (told.length > 0) await upkeepFile.update((standing) => ({ next: toldAll(standing, one.id, told), value: null }))
    }
  }

  const takeReports = async (tend: UpkeepTend): Promise<void> => {
    if (tend.reports === undefined) throw new Error("This Tend build keeps no reports: Upkeep starts with the build after alpha.89 — install it.")
    await readReports(tend)
    const arrivals = await upkeepFile.update((standing) => {
      const arrived = withReports(standing, listing)
      return { next: arrived.state, value: arrived }
    })
    for (const closed of arrivals.joinedDismissed) {
      if (closed.outcome.kind === "dismissed") await tellReporters(tend, closed, closedWords(closed, closed.outcome.reason))
    }
  }

  const retire = async (tend: UpkeepTend): Promise<void> => {
    const rested: string[] = []
    for (const session of (await upkeepFile.read()).retired) {
      try { await tend.sessions.rest(session) }
      catch (error) { console.error(`[upkeep] could not rest the retired uplifter ${session}:`, error) }
      rested.push(session)
    }
    if (rested.length > 0) await upkeepFile.update((standing) => ({ next: retiredAll(standing, rested), value: null }))
  }

  const handToKeeper = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    const before = await upkeepFile.read()
    if (before.keeper !== null && isRunning(ctx, before.keeper)) return
    if (before.keeper !== null && !(await isOnBoard(tend.sessions, before.keeper))) await toKeeper(tend, ctx, "Upkeep brought you back; carry on with the backlog.", [], newRequestId())
    const batch = toHand(await upkeepFile.read(), (held) => held.origin.kind !== "report" || reportOfCase(listing, held) !== null || !isUnread(book, held.origin.machine))
    if (batch.length === 0) return
    const mail = handedMail(batch.map((held) => ({ held, report: reportOfCase(listing, held) })))
    await toKeeper(tend, ctx, mail.words, mail.ids, newRequestId())
    await upkeepFile.update((current) => ({ next: handed(current, mail.ids), value: null }))
  }

  const answered = async (tend: UpkeepTend, ctx: StationProps, waiting: Case, words: string): Promise<void> => {
    const moved = await upkeepFile.update((standing) => {
      const heard = reporterAnswered(standing, waiting.id, waiting.asked!.at)
      return { next: heard.state, value: heard.moved }
    })
    if (moved) await tellKeeper(tend, ctx, words, [waiting.id], newRequestId())
  }

  const answerOf = async (tend: UpkeepTend, session: string, mark: string): Promise<string | null> => {
    const transcript = await tend.sessions.transcript({ id: session }).catch(() => null)
    if (transcript === null || transcript.status === "running") return null
    const items = (transcript as WorkerTranscript).items
    const asked = items.map((row) => itemOf(row).role === "user" && textOf(itemOf(row).parts).includes(mark)).lastIndexOf(true)
    return asked === -1 ? null : finalMessageOf({ items: items.slice(asked + 1) })
  }

  const hearReporters = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    const at = now()
    for (const waiting of (await upkeepFile.read()).cases.filter((held) => held.phase === "waiting" && held.asked !== null)) {
      const asked = waiting.asked!
      if (at - asked.at >= REPORTER_ANSWERS_MS) {
        await answered(tend, ctx, waiting, noAnswerWords(waiting))
        continue
      }
      if (at - asked.at < ANSWER_READ_AFTER_MS) continue
      for (const session of asked.sessions) {
        const answer = await answerOf(tend, session, askMarkOf(waiting, asked.at))
        if (answer === null) continue
        await answered(tend, ctx, waiting, reporterAnswerWords(waiting, session, answer))
        break
      }
    }
  }

  const hearYou = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    const standing = await upkeepFile.read()
    const asks = ctx.sessions.find((session) => session.id === standing.keeper)?.asks ?? []
    for (const asking of standing.cases.filter((held) => held.phase === "asking" && held.boardAsk !== null)) {
      if (asks.find((ask) => ask.id === asking.boardAsk)?.answer == null) continue
      await upkeepFile.update((current) => ({ next: youAnswered(current, asking.id, asking.boardAsk!).state, value: null }))
    }
    await withdrawSettled(tend, ctx, standing)
  }

  const withdrawSettled = async (tend: UpkeepTend, ctx: StationProps, standing: State): Promise<void> => {
    const verb: unknown = (tend.sessions as { withdrawAsk?: unknown }).withdrawAsk
    if (typeof verb !== "function" || standing.keeper === null) return
    const withdrawAsk = (verb as (id: string, input: { ask: string; why: string }) => Promise<void>).bind(tend.sessions)
    const keeper = standing.keeper
    const asks = ctx.sessions.find((session) => session.id === keeper)?.asks ?? []
    for (const ask of asks.filter((one) => one.answer === null && one.raisedBy.kind === "station" && one.raisedBy.stationId === ctx.id)) {
      const settled = standing.cases.find((held) => held.phase !== "asking" && ask.context.startsWith(`Upkeep report ${held.id} — `))
      if (settled === undefined) continue
      try { await withdrawAsk(keeper, { ask: ask.id, why: settledAskWords(settled) }) }
      catch (error) { console.error(`[upkeep] ${settled.id}: could not withdraw its question ${ask.id}:`, error) }
    }
  }

  const restBuilder = async (tend: UpkeepTend, closed: Case): Promise<void> => {
    if (closed.builder === null) return
    try { await tend.sessions.rest(closed.builder) }
    catch (error) { console.error(`[upkeep] ${closed.id}: could not rest its builder:`, error) }
  }

  const unrecordedBuilderOf = (ctx: StationProps, queued: Case): string | null =>
    ctx.sessions.find((session) => session.alive && (session.displayName.startsWith(`${queued.id} · `) || session.displayName.includes(`${queued.id} — `)))?.id ?? null

  const startBuilder = async (tend: UpkeepTend, ctx: StationProps, queued: Case): Promise<void> => {
    const spec = queued.spec!
    const setupStations = setupStationsOf(settings.setup)
    const spawn = async () => ({ id: await delegateUplifter(tend, ctx, buildBrief(queued, spec, reportOfCase(listing, queued), setupStations), settings.workspaceRepo) })
    const provided = await findOrCreateSession(tend.sessions, queued.builder ?? unrecordedBuilderOf(ctx, queued), spawn)
    if (provided.how !== "created") await tell(tend, ctx, provided.id, rebuildWords(queued, spec, setupStations), newRequestId())
    const started = await upkeepFile.record((standing) => {
      const built = buildStarted(standing, queued.id, provided.id)
      return { next: built.state, value: built.held }
    })
    if (started === null) {
      await restBuilder(tend, { ...queued, builder: provided.id })
      return
    }
    await rename(tend, provided.id, builderName(started))
  }

  const oneStartAtATime = inSeries()
  const startBuilders = (tend: UpkeepTend, ctx: StationProps): Promise<void> => oneStartAtATime(async () => {
    for (const queued of toBuild(await upkeepFile.read(), now(), settings.buildersAtOnce)) {
      try { await startBuilder(tend, ctx, queued) }
      catch (error) {
        stopOf().throwIfAborted()
        console.error(`[upkeep] ${queued.id}: no builder could start:`, error)
        await upkeepFile.update((standing) => ({ next: buildRefused(standing, queued.id, now(), messageOf(error)), value: null }))
      }
    }
  })

  const revive = (tend: UpkeepTend, ctx: StationProps, held: Case, builder: string): Promise<void> =>
    tell(tend, ctx, builder, revivedWords(held, held.spec!, reportOfCase(listing, held), setupStationsOf(settings.setup)), newRequestId())

  const reviveResting = async (tend: UpkeepTend, ctx: StationProps, id: string, builder: string): Promise<void> => {
    const revived = await upkeepFile.update((standing) => {
      const moved = builderRevived(standing, id, builder)
      return { next: moved.state, value: moved.held }
    })
    if (revived !== null) await revive(tend, ctx, revived, builder)
  }

  const reviveExited = async (tend: UpkeepTend, ctx: StationProps, id: string, builder: string): Promise<void> => {
    const session = ctx.sessions.find((one) => one.id === builder)
    if (session === undefined) return
    if (session.alive && session.conversation?.status !== "exited") {
      if (caseNamed(await upkeepFile.read(), id).stopped) await upkeepFile.update((standing) => ({ next: builderBack(standing, id, builder), value: null }))
      else if (!isRunning(ctx, builder)) await reviveResting(tend, ctx, id, builder)
      return
    }
    const stopped = await upkeepFile.update((standing) => {
      const moved = builderExited(standing, id, builder)
      return { next: moved.state, value: moved.held }
    })
    if (stopped === null) return
    try { await revive(tend, ctx, stopped, builder) }
    catch (error) {
      await upkeepFile.update((standing) => ({ next: builderBack(standing, id, builder), value: null }))
      throw error
    }
  }

  const restingSince = new Map<string, number>()
  const watchBuilders = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    const at = now()
    const building = (await upkeepFile.read()).cases.filter((held) => held.phase === "building" && held.builder !== null)
    for (const held_ of building) {
      const builder = held_.builder!
      const isGone = !(await isOnBoard(tend.sessions, builder))
      if (!isGone) await reviveExited(tend, ctx, held_.id, builder)
      if (!isGone && isRunning(ctx, builder)) {
        restingSince.delete(builder)
        continue
      }
      if (!isGone && at - (restingSince.get(builder) ?? at) < BUILDER_IDLE_MS) {
        if (!restingSince.has(builder)) restingSince.set(builder, at)
        continue
      }
      restingSince.delete(builder)
      const stopped = await upkeepFile.update((standing) => {
        const moved = builderStopped(standing, held_.id, builder, isGone)
        return { next: moved.state, value: moved.held }
      })
      if (stopped !== null && stopped.phase === "reading") await tellKeeper(tend, ctx, holdWords(stopped, STOPPED), [stopped.id], newRequestId())
    }
  }

  const spawnWatcher = async (tend: UpkeepTend, ctx: StationProps, first: string): Promise<{ id: string }> => {
    const worker = await delegation.delegate(tend, ctx, {
      role: "background",
      goal: `${WATCHER_BRIEF}\n\n${first}`,
      origin: { kind: "station", stationId, goal: goalTitle(WATCHER_BRIEF) },
      workspace: { mode: "conversation" },
      ...delegationOf((await upkeepFile.read()).agents.watcher),
    })
    await upkeepFile.update((standing) => ({ next: watcherSession(standing, worker.sessionId), value: null }))
    await renameSession(tend.sessions, worker.sessionId, renamedTo(`Log watcher · ${pickLabel((await upkeepFile.read()).agents.watcher)}`))
    return { id: worker.sessionId }
  }

  const watch = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    if (!isWatchDue(await upkeepFile.read(), now())) return
    const read: LogGroupListing = await tend.logs.groups()
    const at = now()
    const fresh = watcherPassed(await upkeepFile.read(), at, read).fresh
    if (fresh.length > 0) {
      const words = groupsWords(fresh)
      const provided = await findOrCreateSession(tend.sessions, (await upkeepFile.read()).watcher.session, () => spawnWatcher(tend, ctx, words))
      if (provided.how !== "created") await tell(tend, ctx, provided.id, words, newRequestId())
      groups = fresh
    }
    await upkeepFile.update((standing) => ({ next: watcherPassed(standing, at, read).state, value: null }))
  }

  const startFixer = async (tend: UpkeepTend, ctx: StationProps, fix: Fix): Promise<{ id: string }> => {
    const [history, read] = await Promise.all([
      tend.stations.history({ stationId: fix.stationId, limit: HISTORY_SHOWN }),
      tend.logs.groups().catch((): LogGroupListing => ({ hosts: [], unreachable: [] })),
    ])
    const trouble = read.hosts.filter((host) => host.machine === fix.machine).flatMap((host) => host.groups.filter((group) => mentions(group, fix.stationId)))
    const session = await delegateUplifter(tend, ctx, fixBrief(fix, settings.setup, { history: history.changes, groups: trouble }), settings.setup.repository)
    await fixesFile.update((standing) => ({ next: withFixer(standing, fix.id, session), value: null }))
    try { await renameSession(tend.sessions, session, renamedTo(`${fix.id} · fix · ${fix.title}`)) }
    catch (error) { console.error(`[upkeep] ${fix.id}: could not name its fixer:`, error) }
    return { id: session }
  }

  const openFix = async (tend: UpkeepTend, failingId: string, machine: string): Promise<Fix> => {
    const standing = openFixOf(await fixesFile.read(), failingId, machine)
    if (standing !== null) return standing
    health = await tend.stations.health()
    const station = stationOn(health, machine, failingId)
    if (station === null) throw new Error(`No station ${failingId} runs on ${machine}.`)
    const failure = failureOf(station)
    if (failure === null) throw new Error(`${station.title} on ${machine} is not failing.`)
    const source = await tend.stations.source({ stationId: station.stationId })
    return fixesFile.update((standing) => {
      const made = opened(standing, { stationId: station.stationId, machine, title: station.title, destinationName: source.destinationName, failure, expectedSourceDigest: source.sourceDigest, at: now() })
      return { next: made.book, value: made.fix }
    })
  }

  const starting = new Map<string, Promise<{ id: string }>>()
  const fixerOf = (tend: UpkeepTend, ctx: StationProps, id: string): Promise<{ id: string }> => {
    const held = starting.get(id)
    if (held !== undefined) return held
    const started = (async () => {
      const fix = fixNamed(await fixesFile.read(), id)
      return findOrCreateSession(tend.sessions, fix.fixer, () => startFixer(tend, ctx, fix))
    })().finally(() => starting.delete(id))
    starting.set(id, started)
    return started
  }

  const io = (tend: UpkeepTend): LandingIo => {
    const runner = commandsOf(tend)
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

  const mailFailures = async (tend: UpkeepTend, ctx: StationProps, heard: StationHealthListing): Promise<void> => {
    const failing = failingStationsOf(heard, stationId).map((one) => ({ ...one, key: failureKeyOf(one.machine, one.station.stationId, one.failure.detail) }))
    const machines = heard.hosts.map((host) => host.machine)
    const fresh = await upkeepFile.update((standing) => {
      const after = failuresHeard(standing, machines, failing.map((one) => one.key))
      return { next: after.state, value: after.fresh }
    })
    for (const one of failing.filter((candidate) => fresh.includes(candidate.key))) {
      try {
        await toKeeper(tend, ctx, stationFailingWords(one.machine, one.station.stationId, one.station.title, one.failure), [], newRequestId())
        await upkeepFile.update((standing) => ({ next: failureMailed(standing, one.key), value: null }))
      } catch (error) {
        console.error(`[upkeep] could not tell the keeper that ${one.station.stationId} on ${one.machine} is failing:`, error)
      }
    }
  }

  const moveFixes = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    const heard = health
    if (heard === null) return
    const at = now()
    const moves = afterHealth(await fixesFile.read(), heard, at).moves.length === 0 ? [] : await fixesFile.update((standing) => {
      const after = afterHealth(standing, heard, at)
      return { next: after.book, value: after.moves }
    })
    for (const { fix, move } of moves) {
      const words = MOVE_WORDS[move]
      if (words !== null && fix.fixer !== null) await tell(tend, ctx, fix.fixer, words(fix), newRequestId())
      if (move === "healthy" && fix.fixer !== null) await tend.sessions.rest(fix.fixer)
    }
  }

  const installedNow = async (tend: UpkeepTend, id: string): Promise<void> => {
    const done = await upkeepFile.update((standing) => {
      if (caseNamed(standing, id).phase !== "installing") return { next: standing, value: null }
      const made = installed(standing, id)
      return { next: made.state, value: made.held }
    })
    if (done === null || done.outcome.kind !== "landed") return
    await tellReporters(tend, done, fixedWords(done, done.outcome.commit, "install"))
  }

  const releases = new Map<string, string>()
  const installCheck = async (tend: UpkeepTend): Promise<void> => {
    const waiting = (await upkeepFile.read()).cases.flatMap((held) => held.phase === "installing" && held.outcome.kind === "landed" ? [{ id: held.id, commit: held.outcome.commit }] : [])
    if (waiting.length === 0) return
    const runner = commandsOf(tend)
    const release: ReleaseIo = { run: (argv) => runner.run(argv, { cwd: settings.tendCheckout, timeoutMs: 60_000, source: "upkeep.install-check" }), log: (line) => console.error(`[upkeep] ${line}`) }
    for (const id of await carryingRelease(release, () => tend.updates.status(), releases, waiting)) await installedNow(tend, id)
  }

  const sweepIo = (tend: UpkeepTend, ctx: StationProps): CloneSweepIo => {
    const runner = commandsOf(tend)
    return {
      clones: clones(tend),
      root: clonesRoot,
      entries: () => roster.entries(),
      peerEntries: async () => (await peers()).flatMap((peer) => peer.entries),
      sizeOf: async (dir) => {
        const measured = await runner.run(["du", "-sk", dir], { cwd: clonesRoot, timeoutMs: 120_000, source: "upkeep.clone-size" })
        const kibibytes = Number.parseInt(measured.stdout, 10)
        return measured.exitCode === 0 && Number.isFinite(kibibytes) ? kibibytes * 1024 : null
      },
      archive: async (session) => {
        stopOf().throwIfAborted()
        try { await tend.sessions.archive(session) }
        catch (error) { console.error(`[upkeep] could not archive the finished builder ${session}:`, error) }
      },
      settle: async (archived) => {
        stopOf().throwIfAborted()
        await delegation.reclaimClones(tend, { ...ctx, sessions: ctx.sessions.filter((session) => !archived.includes(session.id)) })
      },
    }
  }

  let sweptAt: number | null = null
  const sweepClones = async (tend: UpkeepTend, ctx: StationProps): Promise<void> => {
    const at = now()
    if (sweptAt !== null && at - sweptAt < CLONE_SWEEP_EVERY_MS) return
    sweptAt = at
    const io = sweepIo(tend, ctx)
    const { freed, bytes } = await cloneSweep.run(io, await upkeepFile.read(), ctx.sessions, (id) => isRunning(ctx, id))
    if (freed > 0) await upkeepFile.update((standing) => ({ next: swept(standing, now(), freed, bytes), value: null }))
    kept = await cloneSweep.keptOf(io, await upkeepFile.read())
  }

  const overrunning = new Set<string>()
  /** A step past its limit keeps running on its own while passes go on; they skip it until it settles, so it never runs twice. */
  const limited = async (tend: UpkeepTend, step: string, work: Promise<void>): Promise<void> => {
    const settled = new AbortController()
    const overran = seams.wait(PASS_STEP_LIMIT_MS, settled.signal).then(() => !settled.signal.aborted)
    const finished = work.then(() => false)
    try {
      if (!(await Promise.race([finished, overran]))) return
    } finally {
      settled.abort()
    }
    overrunning.add(step)
    console.error(`[upkeep] ${step} has run past ${PASS_STEP_LIMIT_MS / 60_000} min; the pass goes on, and passes skip it until it finishes.`)
    const settles = work.catch((error: unknown) => console.error(`[upkeep] ${step} failed after it ran past its limit:`, error)).finally(() => overrunning.delete(step))
    if (typeof tend.manage === "function") void Promise.resolve(tend.manage(() => ({ result: settles, teardown: () => settles }))).catch(() => undefined)
  }

  const pass = (tend: UpkeepTend, ctx: StationProps): Promise<void> => within(ctx.signal, async () => {
    const wait = passSteps(ctx.signal)
    const steps: readonly [string, () => Promise<void>][] = [
      ["reading the offered models", () => takeOffers(tend)],
      ["reading reports", () => takeReports(tend)],
      ["resting retired uplifters", () => retire(tend)],
      ["handing reports to the keeper", () => handToKeeper(tend, ctx)],
      ["hearing reporters", () => hearReporters(tend, ctx)],
      ["hearing Brian", () => hearYou(tend, ctx)],
      ["watching builders", () => watchBuilders(tend, ctx)],
      ["starting builders", () => startBuilders(tend, ctx)],
      ["watching the logs", () => watch(tend, ctx)],
      ["moving fixes", () => moveFixes(tend, ctx)],
      ["checking installs", () => installCheck(tend)],
      ["sweeping clones", () => sweepClones(tend, ctx)],
    ]
    const failures: unknown[] = []
    const took: Took[] = []
    const began = now()
    for (const [step, work] of steps) {
      if (overrunning.has(step)) continue
      const at = now()
      try { await wait(step, limited(tend, step, work())) }
      catch (error) {
        if (error instanceof PassStopped || ctx.signal.aborted) return
        failures.push(error)
      }
      took.push({ step, ms: now() - at })
    }
    const total = now() - began
    if (total > PASS_SLOW_MS) console.error(slowPassLine(total, took))
    try { await wait("drawing", draw(tend)) }
    catch (error) {
      if (error instanceof PassStopped) return
      throw error
    }
    if (failures.length > 0) throw failures[0]
  })

  const stoppable = (actions: Record<string, ActionSection<UpkeepDraw, WorkerCard>>): Record<string, ActionSection<UpkeepDraw, WorkerCard>> =>
    Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, {
      ...action,
      run: (tend, input, ctx: ActionProps) => within(ctx.signal, () => passSteps(ctx.signal)(`actions.upkeep.${name}`, Promise.resolve(action.run(tend, input, ctx)))),
    }]))

  const changed = async <T>(tend: Tend<UpkeepDraw, WorkerCard>, change: (standing: State) => { next: State; value: T }): Promise<T> => {
    const value = await upkeepFile.update(change)
    await draw(tend)
    return value
  }

  const afterAnswer = (tend: Tend<UpkeepDraw, WorkerCard>, action: string, work: () => Promise<void>): void => {
    const stop = stopOf()
    const done = work().then(() => draw(tend)).catch((error: unknown) => {
      if (!stop.aborted) console.error(`[upkeep] ${action}: its follow-up failed after it answered:`, error)
    })
    if (typeof tend.manage === "function") void Promise.resolve(tend.manage(() => ({ result: done, teardown: () => done }))).catch(() => undefined)
  }

  return defineWorkerStation<UpkeepDraw, WorkerCard>(delegation, {
    id: stationId,
    title: "Upkeep",
    icon: "wrench",
    machine,
    settings: UPKEEP_SETTINGS,
    agents: UPKEEP_AGENTS,
    offers: { stationFailure: "fix" },
    loop: { every: "60s", run: (tend, ctx) => pass(tend as UpkeepTend, ctx) },
    stationHealth: {
      run: (tend, heard, ctx) => within(ctx.signal, async () => {
        const wait = passSteps(ctx.signal)
        try {
          await wait("reading station health", Promise.resolve())
          health = heard
          await wait("mailing failures", mailFailures(tend as UpkeepTend, ctx, heard))
          await wait("moving fixes", moveFixes(tend as UpkeepTend, ctx))
          await wait("drawing", draw(tend))
        } catch (error) {
          if (error instanceof PassStopped) return
          throw error
        }
      }),
    },
    sessionCapabilities: {
      forSession: async (session, ctx) => {
        const delegated = await delegation.capabilitiesFor(session, ctx)
        return (await upkeepFile.read()).keeper === session.id ? [...delegated, ...KEEPER_GRANTS] : delegated
      },
    },
    sessionLifecycle: {
      remove: (tend, event, ctx) => delegation.remove(tend as UpkeepTend, event, ctx),
      restore: (tend, session) => delegation.restore(tend as UpkeepTend, session),
    },
    actions: stoppable(titled(UPKEEP_TITLES, {}, {
      report: {
        description: "Report a problem with Tend: opens Upkeep's keeper, where you tell it what went wrong; it writes it up and keeps it in the backlog until its fix lands.",
        input: {}, access: "user", delegable: true,
        run: async (tend, _input, ctx: ActionProps) => {
          const made = await upkeepFile.update((standing) => {
            const started = startedByYou(standing, now(), ctx.from?.page ?? null)
            return { next: started.state, value: started.opened }
          })
          const session = await toKeeper(tend as UpkeepTend, ctx, yourReportWords(made), [made.id], newRequestId())
          await draw(tend)
          return { report: made.id, session, open: { session } }
        },
      },
      keeper: {
        description: "Open Upkeep's keeper: the one conversation that keeps the backlog, asks you its product questions, and starts the builders.",
        input: {}, access: "user", delegable: true,
        run: async (tend, _input, ctx: ActionProps) => {
          const standing = (await upkeepFile.read()).keeper
          const provided = await findOrCreateSession(tend.sessions, standing, () => spawnKeeper(tend as UpkeepTend, ctx, "Upkeep mails you each report as it arrives.", []))
          await draw(tend)
          return { session: provided.id, open: { session: provided.id } }
        },
      },
      merge: {
        description: "Join a report to an open report of the same trouble. Its reporters hear when the fix of the other lands.",
        input: mergeInput,
        run: async (tend, input: InferActionInput<typeof mergeInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only Upkeep's keeper joins reports.")
          const joined = await changed(tend, (standing) => {
            keeperOnly(standing, session)
            const made = merged(standing, input.report, input.into)
            return { next: made.state, value: made.held }
          })
          afterAnswer(tend, "merge", () => restBuilder(tend as UpkeepTend, joined))
          return { report: joined.id, joined: input.into }
        },
      },
      ask: {
        description: "Ask Brian a product decision on a report: Upkeep puts the question on your board, marks the report waiting on him, and mails you his answer; then write the spec. Keep working the other reports meanwhile.",
        input: askYouInput,
        run: async (tend, input: InferActionInput<typeof askYouInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only Upkeep's keeper asks Brian.")
          const asked = await changed(tend, (standing) => {
            keeperOnly(standing, session)
            const made = askedYou(standing, input.report, input.question)
            return { next: made.state, value: made.held }
          })
          if (typeof tend.sessions.ask !== "function") {
            return { report: asked.id, waiting: "Brian's answer on your board: raise this question there with sessions.ask now, waits false, naming the report; his answer reaches you as mail." }
          }
          const raised = await tend.sessions.ask(session, {
            context: `Upkeep report ${asked.id} — ${asked.title}. Your answer settles its spec.`,
            questions: [{ question: input.question, options: (input.options ?? []).map((option) => ({ label: option.label ?? "", consequence: option.consequence ?? "" })) }],
            waits: false,
            assumption: `${asked.id} waits for your answer; the keeper works the other reports meanwhile.`,
          })
          await changed(tend, (standing) => ({ next: askedOnBoard(standing, asked.id, raised.id), value: null }))
          return { report: asked.id, ask: raised.id, waiting: "Brian's answer on your board; it reaches you as mail. Work the other reports meanwhile." }
        },
      },
      askReporter: {
        description: "Ask the agents that filed a report for the facts only they have. Upkeep mails them and mails you their answer, or tells you when none came in two hours.",
        input: askInput,
        run: async (tend, input: InferActionInput<typeof askInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only Upkeep's keeper asks a reporter.")
          keeperOnly(await upkeepFile.read(), session)
          await readReports(tend as UpkeepTend)
          const standing = await upkeepFile.read()
          const target = keeperCase(standing, input.report)
          const at = now()
          const reached: string[] = []
          for (const reporter of [...new Set(reportersOf(standing, target).flatMap((one) => one.sessions))]) {
            try {
              await tend.sessions.send({ id: reporter, body: speakableGoal(reporterQuestionWords(target, input.question, askMarkOf(target, at))), delivery: "steer", when: "now", requestId: `upkeep-asked-${target.id}-${reporter}-${at}` })
              reached.push(reporter)
            } catch (error) {
              console.error(`[upkeep] ${target.id}: could not ask ${reporter}:`, error)
            }
          }
          const asked = await changed(tend, (current) => {
            const made = askedReporters(current, input.report, input.question, reached, at)
            return { next: made.state, value: made.held }
          })
          return { report: asked.id, asked: reached.length }
        },
      },
      writeSpec: {
        description: "Write the settled spec of a report: the title, problem, cause, change, tests and size. Upkeep starts a builder on it at once, as many at a time as the setup's buildersAtOnce allows (six unless set); no one presses Go ahead.",
        input: specInput,
        run: async (tend, input: InferActionInput<typeof specInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only Upkeep's keeper writes a spec.")
          const spec = { problem: input.problem, cause: input.cause, change: input.change, tests: input.tests, size: input.size as "reload" | "install" }
          const queued = await changed(tend, (standing) => {
            keeperOnly(standing, session)
            const written = specWritten(standing, input.report, input.title, spec, now())
            return { next: written.state, value: written.held }
          })
          afterAnswer(tend, "writeSpec", () => startBuilders(tend as UpkeepTend, ctx))
          return { report: queued.id, queued: true }
        },
      },
      notTend: {
        description: "Close a report as not a Tend problem, with the reason. Brian sees it, and the sessions that reported it are told.",
        input: reasonInput,
        run: async (tend, input: InferActionInput<typeof reasonInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only Upkeep's keeper closes a report; Brian presses Not a Tend problem.")
          const closed = await changed(tend, (standing) => {
            keeperOnly(standing, session)
            const made = dismissed(standing, caseNamed(standing, input.report), "keeper", input.reason)
            return { next: made.state, value: made.held }
          })
          afterAnswer(tend, "notTend", async () => {
            await restBuilder(tend as UpkeepTend, closed)
            await tellReporters(tend as UpkeepTend, closed, closedWords(closed, input.reason))
          })
          return { report: closed.id, closed: true }
        },
      },
      hold: {
        description: "Hold the build you were started on, with the reason: the spec is wrong, or a question only Brian or the reporter can answer. The keeper settles it and you hear back.",
        input: holdInput,
        run: async (tend, input: InferActionInput<typeof holdInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only a report's builder holds it.")
          const holding = await changed(tend, (standing) => {
            const made = held(standing, session, input.reason)
            return { next: made.state, value: made.held }
          })
          afterAnswer(tend, "hold", () => tellKeeper(tend as UpkeepTend, ctx, holdWords(holding, input.reason), [holding.id], newRequestId()))
          return { report: holding.id, waiting: "the keeper" }
        },
      },
      dismiss: {
        description: "Not a Tend problem: close the report; the keeper drops it and the sessions that reported it are told.",
        input: dismissInput, access: "user",
        run: async (tend, input: InferActionInput<typeof dismissInput>, ctx: ActionProps) => {
          const closed = await changed(tend, (standing) => {
            const made = dismissed(standing, caseNamed(standing, input.report), "you", input.reason)
            return { next: made.state, value: made.held }
          })
          afterAnswer(tend, "dismiss", async () => {
            if ((await upkeepFile.read()).keeper !== null) await tellKeeper(tend as UpkeepTend, ctx, dismissedWords(closed, input.reason), [], newRequestId())
            await restBuilder(tend as UpkeepTend, closed)
            await tellReporters(tend as UpkeepTend, closed, closedWords(closed, input.reason))
          })
          return { report: closed.id, closed: true }
        },
      },
      landed: {
        description: "Say the fix you built is on tend main: the commit and the size. For a reload, Upkeep first checks ai-sharing holds every station file sync-setup wrote, committed, pushed and matching that commit, and refuses naming the files when not. Station code is done with its reload; app code waits for Brian's install.",
        input: landedInput,
        run: async (tend, input: InferActionInput<typeof landedInput>, ctx: ActionProps) => {
          const session = agentSessionOf(ctx.caller, "Only the report's builder says its fix landed.")
          const size = input.size as "reload" | "install"
          if (size === "reload") {
            const runner = commandsOf(tend as UpkeepTend)
            await setupInStep((argv, cwd) => runner.run(argv, { cwd, timeoutMs: 60_000, source: "upkeep.setup-check" }), settings.setup, settings.tendCheckout, input.commit)
          }
          const { done, again } = await changed(tend, (standing) => {
            const made = landed(standing, session, input.commit, size)
            return { next: made.state, value: { done: made.held, again: made.again } }
          })
          const answer = { report: done.id, waiting: size === "reload" ? "nothing: you can stop" : "the next install: you can stop" }
          if (again) return answer
          afterAnswer(tend, "landed", async () => {
            if (size === "reload") await tellReporters(tend as UpkeepTend, done, fixedWords(done, input.commit, size))
            await tellKeeper(tend as UpkeepTend, ctx, landedKeeperWords(done, input.commit, size), [], `upkeep-landed-${done.id}-${input.commit}`)
            await startBuilders(tend as UpkeepTend, ctx)
          })
          return answer
        },
      },
      uplifters: {
        description: "Choose the model uplifters start on. Only models offered on this Mac; never LiteLLM. When its limit is spent, Settings › Agents' ladder for Upkeep moves them on.",
        input: uplifterInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof uplifterInput>) => {
          const pick = { program: input.pick.program, model: input.pick.model }
          await changed(tend, (standing) => ({ next: uplifterPicked(standing, pick, offered), value: null }))
          return { uplifter: pickId(pick) }
        },
      },
      watcherModel: {
        description: "Choose the log watcher's model. The watcher running now rests; the next one starts on this model. Only models offered on this Mac; never LiteLLM.",
        input: watcherModelInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof watcherModelInput>) => {
          const pick = { program: input.pick.program, model: input.pick.model }
          const resting = (await upkeepFile.read()).watcher.session
          await changed(tend, (standing) => ({ next: watcherPicked(standing, pick, offered), value: null }))
          if (resting !== null) await tend.sessions.rest(resting)
          return { watcher: pickId(pick) }
        },
      },
      fix: {
        description: "Fix a failing station: Upkeep starts a fixer on this Mac in a clone of the setup, briefed with the failure, the station's recent changes and its tests, and opens it. Pressing it again opens the same fixer.",
        input: fixInput, access: "user",
        run: async (tend, input: InferActionInput<typeof fixInput>, ctx: ActionProps) => {
          if (input.stationId === stationId) throw new Error("Upkeep does not fix itself: press Restart, or start a Worker on it.")
          const fix = await openFix(tend as UpkeepTend, input.stationId, input.machine)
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
            const fix = landable(await fixesFile.read(), session)
            const landing = await landFixFrom(io(tend as UpkeepTend), settings.setup, fix, await cloneOf(session), changeOf(fix, input.summary, callsign))
            const landed = await fixesFile.update((standing) => {
              const done = landedFix(standing, session, landing)
              return { next: done.book, value: done.fix }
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
          const fix = await fixesFile.update((standing) => {
            const done = cannotFix(standing, session, input.reason)
            return { next: done.book, value: done.fix }
          })
          await draw(tend)
          return { fix: fix.id, waiting: "Brian" }
        },
      },
      letGo: {
        description: "Let a fix go: Upkeep stops watching it and its fixer stops.",
        input: letGoInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof letGoInput>) => {
          const fixer = fixNamed(await fixesFile.read(), input.fix).fixer
          const fix = await fixesFile.update((standing) => {
            const done = letGo(standing, input.fix)
            return { next: done.book, value: done.fix }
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
            return { next: switched, value: switched }
          })
          if (!input.on && standing.watcher.session !== null) await tend.sessions.rest(standing.watcher.session)
          return { on: input.on }
        },
      },
    })),
  })
}
