// station.ts — the only file that knows Tend. Declares the station: Run (a person's press: one worker spawned with the brief, the ledger's window and the settings — no clock, nothing starts on its own), Discard on a proposed edit, Discuss on a finding (one frontline session per finding, started by the first words from its desk and told every later one until it draws), and `report`, the worker's last word. DAY-06: Day's `retrospect` request — asked only on Brian's Take — starts one worker on a station's friction records, granted Workers' station-replacement verbs so the improvements it proposes to that station's code are staged behind Brian's Allow; `reportFriction` is its last word, and what each such run found is published for Day to place under the station's group in Needs you. Day's `stop-retrospect` — Brian's confirmed undo of that Take — stops the run's worker, revokes its grant and archives the run. The runs are kept in one durable file.
//
//   memory ← report · brief · view ← station
//   settings · presentation beside

import { dirname, join } from "node:path"

import { type ActionProps, type StationRequest, type StationProps, type InferActionInput, type Tend } from "tend"

import { dayWordOf, discussionBrief, frictionBrief, retrospectiveBrief, windowOf, withinWindow, type Window } from "./brief"
import { callerOf } from "./lib/caller"
import { settleAndDeliver } from "./lib/asks-actions"
import { asksPath, asksRecord } from "./lib/asks-record"
import { isOpen, responseOf, type Ask } from "./lib/asks"
import { isReplacementAsk, replacementOperationsOf } from "./lib/replacement-verbs"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import { quietly } from "./lib/errors"
import { findOrCreateSession, type ProvidedSession } from "./lib/find-or-create-session"
import { answerRetrospect, answerStopRetrospect, RETROSPECT, RETROSPECTS_FILE, STOP_RETROSPECT, type Retrospect, type StoppedRun } from "./lib/friction"
import { publishRetrospects } from "./lib/retrospects-file"
import { isStillPending, refuseUnread, requestsOf, settleOnce, type Answer, type RequestPass } from "./lib/request-pass"
import { NO_URL } from "./lib/lanes/memory"
import { readLedger, type LedgerRecord } from "./lib/ledger"
import type { ManagedCommandHost } from "./lib/managed-command"
import { continueSession } from "./lib/lane-session"
import { createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "./lib/profile-workers"
import { countWord } from "./lib/text"
import { goalTitle, laneWorking, type WorkerCard, type WorkerTend } from "./lib/worker-delegation"
import type { WorkflowProfile } from "./lib/workflow-profile"
import { decodeState, discussing, discussionOf, EMPTY_STATE, encodeState, findingNamed, reportedOf, runOfRequest, runOfSession, STATE, unreportedRun, withRun, type Finding, type Run, type State } from "./memory"
import { frictionReportInput, frictionReportOf, reportInput, reportOf, type FrictionReportInput, type ReportInput } from "./report"
import type { Settings } from "./settings"
import { drawOf, retrospectsOf, type RetrospectiveDraw, type SessionGlance } from "./view"
import type { ActionEffect } from "tend"
import { titled } from "./lib/action-titles"

/** What acts outside Tend or deletes something (DAY-05 answer 3), by this station's own word. */
const RETROSPECTIVE_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  discard: "deletes",
}

/** Every agent-callable action's title (DAY-05 answer 5), applied by lib/action-titles. */
const RETROSPECTIVE_TITLES: Readonly<Record<string, string>> = {
  discard: "Discard a proposed edit",
  discuss: "Discuss a finding",
}

export type { RetrospectiveDraw } from "./view"

type RetrospectiveTend = Tend<RetrospectiveDraw, WorkerCard> & WorkerTend & ManagedCommandHost

/** The seams a test stands in for: the worker's workspace and the clock. The ledgers are read as both stations wrote them under the state root. */
export type RetrospectiveSeams = {
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  now: () => number
  /** Where the state roots and the ledgers are read from; the station root binds `process.env`. */
  environment: Readonly<Record<string, string | undefined>>
}

const LEDGERS = ["prs", "backlog"] as const
const runIdOf = (at: number): string => `run-${new Date(at).toISOString()}`
const grantEpochOf = (requestId: string): string => `retrospect-${requestId}`
const isAllowed = (ask: Ask): boolean => ask.answer !== null && ask.answer.confirmed === true

/** The url the ledger gave each subject in the window — a subject the source gave none is left out, never made up. */
const subjectsOf = (records: readonly LedgerRecord[]): Record<string, string> => Object.fromEntries(records.filter((record) => record.subject.url !== NO_URL).map((record) => [record.subject.id, record.subject.url]))

export const createRetrospectiveStation = (profile: WorkflowProfile, settings: Settings, seams: RetrospectiveSeams) => {
  const stationId = profile.state.stationId("retrospective")
  const { delegation } = createProfileWorkers(profile, { namespace: "retrospective", environment: seams.environment, now: seams.now, ...seams.workers })
  const { now, environment } = seams
  const stamp = (): string => new Date(now()).toISOString()
  const isWorking = (ctx: StationProps, id: string): boolean => ctx.sessions.some((session) => session.id === id && laneWorking(session))
  /** The board as the activation saw it — and the session a press spawned since, which the activation's list cannot know yet. */
  const glancesOf = (ctx: StationProps, spawned: readonly string[]): SessionGlance[] => [
    ...ctx.sessions.map((session) => ({ id: session.id, alive: session.alive, isWorking: laneWorking(session) })),
    ...spawned.map((id) => ({ id, alive: true, isWorking: true })),
  ]
  /** Words to a session already standing — the brief again to the run's worker, a message to a discussion: prompted while its turn runs; mailed and revived when it rests or came back from the archive — the same seam prs and the Backlog speak through. */
  const tell = (tend: RetrospectiveTend, ctx: StationProps, provided: ProvidedSession, words: string): Promise<void> =>
    continueSession(tend.sessions, { id: provided.id, running: provided.how === "found" && isWorking(ctx, provided.id) }, words, [])

  let state: State | null = null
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
  const retrospectsFile = join(dirname(settings.statePath), RETROSPECTS_FILE)
  /** The page drawn, and what the friction runs stand at published beside it for the station that asked. */
  const draw = async (tend: Tend<RetrospectiveDraw, WorkerCard>, standing: State, ctx: StationProps, spawned: readonly string[] = []) => {
    const glances = glancesOf(ctx, spawned)
    await tend.draw(drawOf(standing, glances, windowOf(now())))
    await publishRetrospects(retrospectsFile, retrospectsOf(standing, glances, now()))
  }
  /** A press is answered after the draw that already shows what it spawned. */
  const answered = async <T extends { spawned: readonly string[] }>(tend: Tend<RetrospectiveDraw, WorkerCard>, ctx: StationProps, { spawned, ...result }: T): Promise<Omit<T, "spawned">> => {
    await draw(tend, await load(), ctx, spawned)
    return result
  }

  /** One session in an isolated clone of the workspace repository, briefed and named the moment it starts — no reconcile ever runs here to name it later, so the spawn-time `worker:<slot>` would stand for the session's life. */
  const delegateBriefed = async (tend: RetrospectiveTend, ctx: StationProps, role: "background" | "frontline", goal: string, displayName: string) => {
    const worker = await delegation.delegate(tend, ctx, {
      role,
      goal,
      origin: { kind: "station", stationId, goal: goalTitle(goal) },
      workspace: { mode: "isolated", repository: settings.workspaceRepo },
    })
    await tend.sessions.rename(worker.sessionId, { displayName })
    return { id: worker.sessionId }
  }

  /** The run's worker: background, named for its window. */
  const spawn = (tend: RetrospectiveTend, ctx: StationProps, brief: string, window: Window) => delegateBriefed(tend, ctx, "background", brief, `Retrospective · ${dayWordOf(window.to)}`)

  /** A person's session on one finding: frontline, at the top of the Workers tree, briefed with the finding, the run's whole report and the person's first words. */
  const spawnDiscussion = (tend: RetrospectiveTend, ctx: StationProps, run: Run, finding: Finding, words: string) =>
    delegateBriefed(tend, ctx, "frontline", discussionBrief(finding, run, settings, words), `Discuss · Q${finding.question} · ${finding.subject}`)

  /** One session per finding, started by the person's first words: the one remembered for it when it stands or comes back from the archive is told the words — a new one otherwise, briefed with them and remembered on the run. */
  const discuss = async (tend: RetrospectiveTend, ctx: StationProps, id: string, words: string) => {
    const message = words.trim()
    if (message === "") throw new Error("Say something: the first message starts the discussion.")
    const standing = await load()
    const named = findingNamed(standing, id)
    if (named === null) throw new Error(`No finding ${id}.`)
    const { run: target, finding, index } = named
    const provided = await findOrCreateSession(tend.sessions, discussionOf(target, index), () => spawnDiscussion(tend, ctx, target, finding, message))
    if (provided.how === "created") {
      await save(withRun(standing, target, discussing(target, index, provided.id)))
    } else {
      await tell(tend, ctx, provided, message)
    }
    return { session: provided.id, how: provided.how, spawned: provided.how === "found" ? [] : [provided.id] }
  }

  /** One press: the window's records, the brief, one worker — the one already on the run when it has not reported, told again; a new one otherwise. */
  const run = async (tend: RetrospectiveTend, ctx: StationProps) => {
    const standing = await load()
    const window = windowOf(now())
    const records = withinWindow(await readLedger(LEDGERS, window.from, environment), window)
    const brief = retrospectiveBrief(records, window, settings)
    const pending = unreportedRun(standing)
    const provided = await findOrCreateSession(tend.sessions, pending?.session ?? null, () => spawn(tend, ctx, brief, window))
    if (pending !== null && provided.how !== "created") {
      await tell(tend, ctx, provided, brief)
      return { run: pending.id, spawned: [], records: records.length, words: "The retrospective already on the run was told to run again." }
    }
    const at = now()
    const started: Run = { id: runIdOf(at), at, session: provided.id, report: null, discarded: [], discussions: {}, subjects: subjectsOf(records), scope: null, improvements: [], isArchived: false }
    await save({ runs: [started, ...standing.runs] })
    return { run: started.id, spawned: [provided.id], records: records.length, words: `Retrospective started over ${countWord(records.length, "record")}.` }
  }

  const workersId = profile.state.stationId("workers")
  /** Workers' station-replacement verbs: a friction run's worker drafts the station's source and stages a change behind the person's Allow (ADR 2026-09-16). */
  const replacementOperations = replacementOperationsOf(workersId)

  /** DAY-06: a station's request on its friction — the run it already started for that request, or one worker on those records, granted the replacement verbs, the run filed above the others. */
  const retrospect = async (tend: RetrospectiveTend, ctx: StationProps, requestId: string, asked: Retrospect): Promise<string> => {
    const standing = await load()
    const started = runOfRequest(standing, requestId)
    if (started !== null) return started.id
    const scope = { requestId, station: asked.station, title: asked.title, why: asked.why, records: asked.records }
    const worker = await delegateBriefed(tend, ctx, "background", frictionBrief(scope, workersId), `Retrospective · ${asked.title} friction`)
    const id = `friction-${requestId}`
    await tend.grants.mint({ sessionId: worker.id, for: "user", resources: ["@action"], operations: replacementOperations, epoch: grantEpochOf(requestId) })
    const at = now()
    await save({ runs: [{ id, at, session: worker.id, report: null, discarded: [], discussions: {}, subjects: {}, scope, improvements: [], isArchived: false }, ...(await load()).runs] })
    return id
  }

  /** Brian's ruling 2026-10-01: the changes a stopped run's worker staged and that still wait on his Allow are withdrawn as his own refusal, through the asks record Workers' answer settles; one he already allowed stays. */
  const withdrawStaged = async (tend: RetrospectiveTend, session: string): Promise<{ withdrawn: string[]; allowed: string[] }> => {
    const asks = asksRecord({ path: asksPath(environment), now: stamp })
    const staged = asks.asksOn(session).filter(isReplacementAsk)
    const waiting = staged.filter(isOpen)
    for (const ask of waiting) await quietly(settleAndDeliver(asks, tend.sessions, ask.id, { by: { kind: "you" }, ...responseOf(ask, { confirmed: false }) }, stamp))
    return { withdrawn: waiting.map((ask) => ask.id), allowed: staged.filter(isAllowed).map((ask) => ask.id) }
  }

  /** Brian's undo of the Take that asked a run (2026-10-01): its staged changes withdrawn, its worker stopped and its grant revoked, the run archived — the same run again for a run already archived. */
  const stop = async (tend: RetrospectiveTend, requestId: string): Promise<StoppedRun> => {
    const standing = await load()
    const target = runOfRequest(standing, requestId)
    if (target === null) throw new Error(`No retrospective was started for ${requestId}.`)
    const staged = await withdrawStaged(tend, target.session)
    if (target.isArchived) return { run: target.id, ...staged }
    await quietly(tend.sessions.archive(target.session))
    await quietly(tend.grants.revoke({ sessionId: target.session, epoch: grantEpochOf(requestId) }))
    await save(withRun(standing, target, { isArchived: true }))
    return { run: target.id, ...staged }
  }

  /** Each retrospect request waiting here is run and answered with its run, each stop-retrospect stops one, or either is refused saying why — only Day asks, on Brian's Take and his undo of it; any other kind is refused. Answers the sessions it spawned, which this pass's props cannot know yet. */
  const hearRequests = async (tend: RetrospectiveTend, ctx: StationProps): Promise<string[]> => {
    const pass: RequestPass = { tend, ctx }
    const dayId = profile.state.stationId("day")
    const before = new Set((await load()).runs.map((each) => each.session))
    const answerEach = async (kind: string, answer: (request: StationRequest) => Promise<Answer<unknown>>): Promise<void> => {
      for (const request of requestsOf(pass, stationId, kind).filter((each) => each.outcome.state === "pending")) {
        if (await isStillPending(tend.requests, request.id)) await settleOnce(tend.requests, request.id, await answer(request))
      }
    }
    await answerEach(RETROSPECT, (request) => answerRetrospect(request, { asker: dayId }, (id, asked) => retrospect(tend, ctx, id, asked)))
    await answerEach(STOP_RETROSPECT, (request) => answerStopRetrospect(request, { asker: dayId }, (requestId) => stop(tend, requestId)))
    await quietly(refuseUnread(pass, [RETROSPECT, STOP_RETROSPECT], "Retrospective"))
    return (await load()).runs.map((each) => each.session).filter((session) => !before.has(session))
  }

  const discardInput = { run: { type: "string", description: "The run's id, as the page names it." }, edit: { type: "number", description: "The edit's index in the run's report, from 0." } } as const
  const discussInput = {
    finding: { type: "string", description: "The finding's id, as the page draws it: the run's id, then `:f<index>`." },
    message: { type: "string", description: "Your words, from the finding's composer: the first message starts the discussion; a later one reaches the session already on it." },
  } as const

  return defineWorkerStation<RetrospectiveDraw, WorkerCard>(delegation, {
    id: stationId,
    title: "Retrospective",
    icon: "clock",
    machine: profile.execution.machine(),
    loop: {
      every: "60s",
      run: async (tend, ctx) => {
        const spawned = await hearRequests(tend as RetrospectiveTend, ctx)
        await draw(tend, await load(), ctx, spawned)
      },
    },
    sessionLifecycle: {
      remove: (tend, event, ctx) => delegation.remove(tend as RetrospectiveTend, event, ctx),
      restore: (tend, session) => delegation.restore(tend as RetrospectiveTend, session),
    },
    actions: titled(RETROSPECTIVE_TITLES, RETROSPECTIVE_EFFECTS, {
      run: {
        description: "Run the retrospective now: one worker reads the last seven days of both ledgers — nothing younger than a day — and what happened since on GitHub, Linear and Slack, then files findings, proposed edits and the facts it kept. Nothing runs on its own.",
        input: {}, title: "Run retrospective", access: "user", delegable: true,
        run: async (tend, _input, ctx: ActionProps) => answered(tend, ctx, await run(tend as RetrospectiveTend, ctx)),
      },
      discard: {
        description: "Discard a proposed edit: the card leaves the page; the run keeps the report as filed.",
        input: discardInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof discardInput>, ctx: ActionProps) => {
          const standing = await load()
          const target = standing.runs.find((candidate) => candidate.id === input.run)
          if (target === undefined) throw new Error(`No run ${input.run}.`)
          if (reportedOf(target).edits[input.edit] === undefined) throw new Error(`Run ${input.run} proposes no edit ${input.edit}.`)
          const discarded = target.discarded.includes(input.edit) ? target.discarded : [...target.discarded, input.edit]
          await draw(tend, await save(withRun(standing, target, { discarded })), ctx)
          return { discarded: true }
        },
      },
      discuss: {
        description: "Discuss one finding with a session of its own, in your words: the first message briefs a frontline session with the finding, the run's whole report and the seven questions — free to open a ticket here or in ai-sharing or to propose a fix, decided in the conversation — and ends with what you said; a later message reaches the session already on the finding.",
        input: discussInput, access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof discussInput>, ctx: ActionProps) => answered(tend, ctx, await discuss(tend as RetrospectiveTend, ctx, input.finding, input.message)),
      },
      report: {
        description: "File the retrospective: findings against the seven questions, the edits you propose to the criteria, the facts you kept in shared memory — every list present, empty when there were none. Your last word.",
        input: reportInput,
        run: async (tend, input: ReportInput, ctx: ActionProps) => {
          const caller = callerOf(ctx.caller)
          if (caller.kind !== "agent") throw new Error("Only the retrospective worker files a report.")
          const standing = await load()
          const target = runOfSession(standing, caller.sessionId)
          if (target === null) throw new Error("No retrospective run belongs to this session.")
          const report = reportOf(input)
          await draw(tend, await save(withRun(standing, target, { report, discarded: [] })), ctx)
          return { accepted: true }
        },
      },
      reportFriction: {
        description: "File the retrospective on a station's friction: one finding per flow that was awkward or went wrong, the improvements you staged with replaceStation, the facts you kept in shared memory — every list present, empty when there were none. Your last word, unless a staged change's answer reaches you as mail.",
        input: frictionReportInput,
        run: async (tend, input: FrictionReportInput, ctx: ActionProps) => {
          const caller = callerOf(ctx.caller)
          if (caller.kind !== "agent") throw new Error("Only a friction retrospective's worker files its report.")
          const standing = await load()
          const target = runOfSession(standing, caller.sessionId)
          if (target === null || target.scope === null) throw new Error("No friction retrospective belongs to this session.")
          const filed = frictionReportOf(input)
          await draw(tend, await save(withRun(standing, target, { report: filed.report, improvements: filed.improvements, discarded: [] })), ctx)
          return { accepted: true }
        },
      },
    }),
  })
}
