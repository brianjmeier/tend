// context.ts — the only file that knows Tend. Declares the context: Run (a person's press: one worker spawned with the brief, the ledger's window and the settings — no clock, nothing starts on its own), Discard on a proposed edit, Discuss on a finding (one frontline session per finding, started by the first words from its desk and told every later one until it draws), and `report`, the worker's last word. The runs are kept in one durable file.
//
//   memory ← report · brief · view ← context
//   settings · presentation beside

import { defineContext, type ActionProps, type ContextProps, type InferActionInput, type Tend } from "tend"

import { dayWordOf, discussionBrief, retrospectiveBrief, windowOf, withinWindow, type Window } from "./brief"
import { callerOf } from "./lib/caller"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import { findOrCreateSession, type ProvidedSession } from "./lib/find-or-create-session"
import { NO_URL } from "./lib/lanes/memory"
import { readLedger, type LedgerRecord } from "./lib/ledger"
import type { ManagedCommandHost } from "./lib/managed-command"
import { createProfileWorkers, type ProfileWorkersOptions } from "./lib/profile-workers"
import { promptSessionContinuation, sendSessionContinuation } from "./lib/session-continuation"
import type { WorkerCard, WorkerTend } from "./lib/worker-delegation"
import type { WorkflowProfile } from "./lib/workflow-profile"
import { decodeState, EMPTY_STATE, encodeState, findingKeyOf, runOfSession, STATE, unreportedRun, type Finding, type Run, type State } from "./memory"
import { reportInput, reportOf, type ReportInput } from "./report"
import { settingsOf, type Settings } from "./settings"
import { drawOf, type RetrospectiveDraw, type SessionGlance } from "./view"

export type { RetrospectiveDraw } from "./view"

type RetrospectiveTend = Tend<RetrospectiveDraw, WorkerCard> & WorkerTend & ManagedCommandHost

/** The seams a test stands in for: the ledgers, the worker's workspace, the clock. Production reads both contexts' ledgers under the state root. */
export type RetrospectiveSeams = {
  ledger?: (since: number) => Promise<LedgerRecord[]>
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  now?: () => number
}

const LEDGERS = ["prs", "backlog"] as const
const WORKING: ReadonlySet<string> = new Set(["running", "compacting", "waiting"])

const runIdOf = (at: number): string => `run-${new Date(at).toISOString()}`

/** The url the ledger gave each subject in the window — a subject the source gave none is left out, never made up. */
const subjectsOf = (records: readonly LedgerRecord[]): Record<string, string> => Object.fromEntries(records.filter((record) => record.subject.url !== NO_URL).map((record) => [record.subject.id, record.subject.url]))

export const createRetrospectiveContext = (profile: WorkflowProfile, settings: Settings = settingsOf(), seams: RetrospectiveSeams = {}) => {
  const contextId = profile.state.contextId("retrospective")
  const { delegation } = createProfileWorkers(profile, { namespace: "retrospective", ...seams.workers })
  const now = seams.now ?? (() => Date.now())
  const readRecords = seams.ledger ?? ((since: number) => readLedger(LEDGERS, since))
  const workerContext = (ctx: ContextProps) => ({ sessions: ctx.sessions.map((session) => ({ id: session.id, displayName: session.displayName, alive: session.alive, ...(session.conversation === undefined ? {} : { conversation: session.conversation }) })) })
  /** The worker's turn is under way, in conversation truth: running, compacting or blocked on a dialog. */
  const isWorking = (ctx: ContextProps, id: string): boolean =>
    ctx.sessions.some((session) => session.id === id && session.alive && (session.conversation === undefined || WORKING.has(session.conversation.status)))
  /** The board as the activation saw it — and the session a press spawned since, which the activation's list cannot know yet. */
  const glancesOf = (ctx: ContextProps, spawned: readonly string[]): SessionGlance[] => [
    ...ctx.sessions.map((session) => ({ id: session.id, alive: session.alive, isWorking: isWorking(ctx, session.id) })),
    ...spawned.map((id) => ({ id, alive: true, isWorking: true })),
  ]
  /** Words to a session already standing — the brief again to the run's worker, a message to a discussion: prompted while its turn runs; mailed and revived when it rests or came back from the archive — the same seam prs and the Backlog speak through. */
  const tell = (tend: RetrospectiveTend, ctx: ContextProps, provided: ProvidedSession, words: string): Promise<void> =>
    provided.how === "found" && isWorking(ctx, provided.id)
      ? promptSessionContinuation(tend.sessions, { id: provided.id, message: words, revive: false, mode: "followUp" })
      : sendSessionContinuation(tend.sessions, { id: provided.id, body: words, revive: true })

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
  const draw = (tend: Tend<RetrospectiveDraw, WorkerCard>, standing: State, ctx: ContextProps, spawned: readonly string[] = []) => tend.draw(drawOf(standing, glancesOf(ctx, spawned), windowOf(now())))

  /** The worker is named for its window the moment it starts — no reconcile ever runs here to name it later, so the spawn-time `worker:<slot>` would stand for the session's life. */
  const spawn = async (tend: RetrospectiveTend, ctx: ContextProps, goal: string, window: Window) => {
    const worker = await delegation.delegate(tend, workerContext(ctx), {
      role: "background",
      goal,
      origin: { kind: "context", contextId, goal: goal.split("\n")[0] ?? goal },
      workspace: { mode: "isolated", repository: settings.workspaceRepo },
    })
    await tend.sessions.rename(worker.sessionId, { displayName: `Retrospective · ${dayWordOf(window.to)}` })
    return { id: worker.sessionId }
  }

  /** A person's session on one finding: frontline, at the top of the Workers tree, briefed with the finding, the run's whole report and the person's first words. */
  const spawnDiscussion = async (tend: RetrospectiveTend, ctx: ContextProps, run: Run, finding: Finding, words: string) => {
    const goal = discussionBrief(finding, run, settings, words)
    const worker = await delegation.delegate(tend, workerContext(ctx), {
      role: "frontline",
      goal,
      origin: { kind: "context", contextId, goal: goal.split("\n")[0] ?? goal },
      workspace: { mode: "isolated", repository: settings.workspaceRepo },
    })
    await tend.sessions.rename(worker.sessionId, { displayName: `Discuss · Q${finding.question} · ${finding.subject}` })
    return { id: worker.sessionId }
  }

  /** One session per finding, started by the person's first words: the one remembered for it when it stands or comes back from the archive is told the words — a new one otherwise, briefed with them and remembered on the run. */
  const discuss = async (tend: RetrospectiveTend, ctx: ContextProps, id: string, words: string) => {
    const message = words.trim()
    if (message === "") throw new Error("Say something: the first message starts the discussion.")
    const standing = await load()
    const key = findingKeyOf(id)
    if (key === null) throw new Error(`No finding ${id}.`)
    const target = standing.runs.find((candidate) => candidate.id === key.run)
    const finding = target?.report?.findings[key.index]
    if (target === undefined || finding === undefined) throw new Error(`No finding ${id}.`)
    const index = String(key.index)
    const provided = await findOrCreateSession(tend.sessions, target.discussions[index] ?? null, () => spawnDiscussion(tend, ctx, target, finding, message))
    if (provided.how === "created") {
      const discussions = { ...target.discussions, [index]: provided.id }
      await save({ runs: standing.runs.map((candidate) => (candidate === target ? { ...candidate, discussions } : candidate)) })
    } else {
      await tell(tend, ctx, provided, message)
    }
    return { session: provided.id, how: provided.how, spawned: provided.how === "found" ? [] : [provided.id] }
  }

  /** One press: the window's records, the brief, one worker — the one already on the run when it has not reported, told again; a new one otherwise. */
  const run = async (tend: RetrospectiveTend, ctx: ContextProps) => {
    const standing = await load()
    const window = windowOf(now())
    const records = withinWindow(await readRecords(window.from), window)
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
    return { run: started.id, spawned: [provided.id], records: records.length, words: `Retrospective started over ${records.length} ${records.length === 1 ? "record" : "records"}.` }
  }

  const discardInput = { run: { type: "string", description: "The run's id, as the page names it." }, edit: { type: "number", description: "The edit's index in the run's report, from 0." } } as const
  const discussInput = {
    finding: { type: "string", description: "The finding's id, as the page draws it: the run's id, then `:f<index>`." },
    message: { type: "string", description: "Your words, from the finding's composer: the first message starts the discussion; a later one reaches the session already on it." },
  } as const

  return defineContext<RetrospectiveDraw, WorkerCard>({
    id: contextId,
    title: "Retrospective",
    icon: "clock",
    machine: profile.execution.machine(),
    loop: {
      every: "60s",
      run: async (tend, ctx) => { await draw(tend, await load(), ctx) },
    },
    sessionLifecycle: {
      remove: (tend, event, ctx) => delegation.remove(tend as RetrospectiveTend, event, ctx),
      restore: (tend, session) => delegation.restore(tend as RetrospectiveTend, session),
    },
    actions: {
      run: {
        description: "Run the retrospective now: one worker reads the last seven days of both ledgers — nothing younger than a day — and what happened since on GitHub, Linear and Slack, then files findings, proposed edits and the facts it kept. Nothing runs on its own.",
        input: {}, title: "Run retrospective", access: "user",
        run: async (tend, _input, ctx: ActionProps) => {
          const { spawned, ...result } = await run(tend as RetrospectiveTend, ctx)
          await draw(tend, await load(), ctx, spawned)
          return result
        },
      },
      discard: {
        description: "Discard a proposed edit: the card leaves the page; the run keeps the report as filed.",
        input: discardInput, access: "user",
        run: async (tend, input: InferActionInput<typeof discardInput>, ctx: ActionProps) => {
          const standing = await load()
          const target = standing.runs.find((candidate) => candidate.id === input.run)
          if (target === undefined) throw new Error(`No run ${input.run}.`)
          if (target.report === null || target.report.edits[input.edit] === undefined) throw new Error(`Run ${input.run} proposes no edit ${input.edit}.`)
          const discarded = target.discarded.includes(input.edit) ? target.discarded : [...target.discarded, input.edit]
          await draw(tend, await save({ runs: standing.runs.map((candidate) => (candidate === target ? { ...candidate, discarded } : candidate)) }), ctx)
          return { discarded: true }
        },
      },
      discuss: {
        description: "Discuss one finding with a session of its own, in your words: the first message briefs a frontline session with the finding, the run's whole report and the seven questions — free to open a ticket here or in ai-sharing or to propose a fix, decided in the conversation — and ends with what you said; a later message reaches the session already on the finding.",
        input: discussInput, access: "user",
        run: async (tend, input: InferActionInput<typeof discussInput>, ctx: ActionProps) => {
          const { spawned, ...result } = await discuss(tend as RetrospectiveTend, ctx, input.finding, input.message)
          await draw(tend, await load(), ctx, spawned)
          return result
        },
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
          await draw(tend, await save({ runs: standing.runs.map((candidate) => (candidate === target ? { ...candidate, report, discarded: [] } : candidate)) }), ctx)
          return { accepted: true }
        },
      },
    },
  })
}
