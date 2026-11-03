
import { type ActionProps, type StationProps, type InferActionInput, type Tend } from "tend"

import { dayWordOf, discussionBrief, retrospectiveBrief, windowOf, withinWindow, type Window } from "./brief"
import { callerOf, speakerOf } from "./lib/caller"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import { findOrCreateSession, type ProvidedSession } from "./lib/find-or-create-session"
import { NO_URL } from "./lib/lanes/memory"
import { readLedger, type LedgerRecord } from "./lib/ledger"
import type { ManagedCommandHost } from "./lib/managed-command"
import { continueSession, relaySaid } from "./lib/lane-session"
import { renamedTo, renameSession } from "./lib/session-identity"
import { createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "./lib/profile-workers"
import { countWord } from "./lib/text"
import { goalTitle, laneWorking, type WorkerCard, type WorkerTend } from "./lib/worker-delegation"
import type { WorkflowProfile } from "./lib/workflow-profile"
import { decodeState, discussing, discussionOf, EMPTY_STATE, encodeState, findingNamed, reportedOf, runOfSession, STATE, unreportedRun, withRun, type Finding, type Run, type State } from "./memory"
import { reportInput, reportOf, type ReportInput } from "./report"
import type { Settings } from "./settings"
import { drawOf, type RetrospectiveDraw, type SessionGlance } from "./view"
import type { ActionEffect } from "tend"
import { titled } from "./lib/action-titles"

const RETROSPECTIVE_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  discard: "deletes",
}

const RETROSPECTIVE_TITLES: Readonly<Record<string, string>> = {
  discard: "Discard a proposed edit",
  discuss: "Discuss a finding",
}

export type { RetrospectiveDraw } from "./view"

type RetrospectiveTend = Tend<RetrospectiveDraw, WorkerCard> & WorkerTend & ManagedCommandHost

export type RetrospectiveSeams = {
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  now: () => number
  environment: Readonly<Record<string, string | undefined>>
}

const LEDGERS = ["fixers", "reviewers", "backlog"] as const
const runIdOf = (at: number): string => `run-${new Date(at).toISOString()}`

const subjectsOf = (records: readonly LedgerRecord[]): Record<string, string> => Object.fromEntries(records.filter((record) => record.subject.url !== NO_URL).map((record) => [record.subject.id, record.subject.url]))

export const createRetrospectiveStation = (profile: WorkflowProfile, settings: Settings, seams: RetrospectiveSeams) => {
  const stationId = profile.state.stationId("retrospective")
  const { delegation } = createProfileWorkers(profile, { namespace: "retrospective", environment: seams.environment, now: seams.now, idleClones: "reclaim", finishedPrs: "archive", checksRestedWork: false, ...seams.workers })
  const { now, environment } = seams
  const isWorking = (ctx: StationProps, id: string): boolean => ctx.sessions.some((session) => session.id === id && laneWorking(session))
  const glancesOf = (ctx: StationProps, spawned: readonly string[]): SessionGlance[] => [
    ...ctx.sessions.map((session) => ({ id: session.id, alive: session.alive, isWorking: laneWorking(session) })),
    ...spawned.map((id) => ({ id, alive: true, isWorking: true })),
  ]
  const isAlive = (ctx: StationProps, provided: ProvidedSession): boolean =>
    provided.how === "created" || (provided.how === "found" && ctx.sessions.some((session) => session.id === provided.id && session.alive))
  const tell = (tend: RetrospectiveTend, ctx: StationProps, provided: ProvidedSession, words: string): Promise<void> =>
    continueSession(tend.sessions, { id: provided.id, running: provided.how === "found" && isWorking(ctx, provided.id) }, words, [], `retrospective-${profile.execution.newId()}`)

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
  const draw = async (tend: Tend<RetrospectiveDraw, WorkerCard>, standing: State, ctx: StationProps, spawned: readonly string[] = []) => {
    await tend.draw(drawOf(standing, glancesOf(ctx, spawned), windowOf(now())))
  }
  const answered = async <T extends { spawned: readonly string[] }>(tend: Tend<RetrospectiveDraw, WorkerCard>, ctx: StationProps, { spawned, ...result }: T): Promise<Omit<T, "spawned">> => {
    await draw(tend, await load(), ctx, spawned)
    return result
  }

  const delegateBriefed = async (tend: RetrospectiveTend, ctx: StationProps, role: "background" | "frontline", goal: string, displayName: string) => {
    const worker = await delegation.delegate(tend, ctx, {
      role,
      goal,
      origin: { kind: "station", stationId, goal: goalTitle(goal) },
      workspace: { mode: "isolated", repository: settings.workspaceRepo },
    })
    await renameSession(tend.sessions, worker.sessionId, renamedTo(displayName))
    return { id: worker.sessionId }
  }

  const spawn = (tend: RetrospectiveTend, ctx: StationProps, brief: string, window: Window) => delegateBriefed(tend, ctx, "background", brief, `Retrospective · ${dayWordOf(window.to)}`)

  const spawnDiscussion = (tend: RetrospectiveTend, ctx: StationProps, run: Run, finding: Finding) =>
    delegateBriefed(tend, ctx, "frontline", discussionBrief(finding, run, settings), `Discuss · Q${finding.question} · ${finding.subject}`)

  const discuss = async (tend: RetrospectiveTend, ctx: ActionProps, id: string, words: string) => {
    const message = words.trim()
    if (message === "") throw new Error("Say something: the first message starts the discussion.")
    const standing = await load()
    const named = findingNamed(standing, id)
    if (named === null) throw new Error(`No finding ${id}.`)
    const { run: target, finding, index } = named
    const provided = await findOrCreateSession(tend.sessions, discussionOf(target, index), () => spawnDiscussion(tend, ctx, target, finding))
    if (provided.how === "created") await save(withRun(standing, target, discussing(target, index, provided.id)))
    await relaySaid(tend.sessions, { id: provided.id, isAlive: isAlive(ctx, provided) }, { ...speakerOf(ctx.caller), text: message }, `retrospective-${profile.execution.newId()}`)
    return { session: provided.id, how: provided.how, spawned: provided.how === "found" ? [] : [provided.id] }
  }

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
    const started: Run = { id: runIdOf(at), at, session: provided.id, report: null, discarded: [], discussions: {}, subjects: subjectsOf(records) }
    await save({ runs: [started, ...standing.runs] })
    return { run: started.id, spawned: [provided.id], records: records.length, words: `Retrospective started over ${countWord(records.length, "record")}.` }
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
        await draw(tend, await load(), ctx)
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
    }),
  })
}
