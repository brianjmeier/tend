
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import type { StationProps, Tend } from "tend"

import { ticketAnswers } from "./asks"
import { conversationsOf } from "./conversation"
import { buildersOf } from "./builders"
import type { TicketScope } from "./filters"
import type { RosterRead, StationIo } from "./lanes"
import type { Ask } from "./lib/asks"
import { agentConfigurationOf } from "./lib/agent-configuration"
import { settleAndDeliver } from "./lib/asks-actions"
import type { AsksRecord } from "./lib/asks-record"
import { quietly } from "./lib/errors"
import { findOrCreateSession } from "./lib/find-or-create-session"
import { continueSession, relaySaid, sessionOfProvided } from "./lib/lane-session"
import type { Mailbox } from "./lib/lanes/mailbox"
import { isLeaseAnswered, mergeWatch } from "./lib/lanes/parking"
import { readBothPrs } from "./lib/published-prs"
import { appendLedger, ledgerPath } from "./lib/ledger"
import type { ManagedCommandHost } from "./lib/managed-command"
import { managedDefaultBranch, type ManagedRepositories } from "./lib/managed-workspaces"
import type { WorkerCard, WorkerDelegation, WorkerSummary, WorkerTend } from "./lib/worker-delegation"
import { heldByChildren } from "./lib/worker-projection"
import type { Report } from "./memory"
import type { BacklogDrawLike } from "./presentation"
import type { Settings } from "./settings"
import type { TicketSource } from "./sources/contract"
import { decodeStacks, stacksOf } from "./stacks"
import { buildsOf, decodeBuilds } from "./builds"
import { decodeOwedSpecs, owedSpecsOf } from "./owed-specs"
import { decodeFiledTickets, filedAsTicketsOf } from "./filed-as"
import { loadDurableFileSync, saveDurableFile, writeDurableText } from "./lib/durable-file"

const STACKS_FILE = "backlog.proposals.json"
const BUILDS_FILE = "backlog.builds-once-specced.json"
const OWED_SPECS_FILE = "backlog.specs-owed.json"
const FILED_AS_FILE = "backlog.filed-as.json"

export type BacklogTend = Tend<BacklogDrawLike, WorkerCard> & WorkerTend & ManagedCommandHost

export type Activation = { tend: BacklogTend; ctx: StationProps }

export const openAsksOf = (record: AsksRecord): Ask[] => {
  try { return record.openAsks() } catch { return [] }
}

const isMoved = (conversation: object | undefined): boolean => conversation !== undefined && "movedFor" in conversation && conversation.movedFor !== undefined

const isWorking = (state: WorkerSummary["state"]) => state === "running" || state === "pending"
const isGone = (state: WorkerSummary["state"]) => state === "archived" || state === "departed"

export type IoWorld = {
  settings: Settings
  newId: () => string
  catalog: ManagedRepositories
  now: () => number
  environment: Readonly<Record<string, string | undefined>>
  stationId: string
  current: () => Activation
  tickets: (tend: BacklogTend) => TicketSource
  filters: TicketScope
  asks: AsksRecord
  builders: ReturnType<typeof buildersOf>
  delegation: WorkerDelegation
  reports: Mailbox<Report>
  leadMail: (activation: Activation, body: string, requestId: string) => Promise<void>
  checkoutExists: (path: string) => Promise<boolean>
}

/** The tickets whose spec worker is leaving but could not be archived, with
 *  the reason the archive gave. */
export const unarchivedOf = (workers: readonly WorkerSummary[]): ReadonlyMap<string, string> =>
  new Map(workers.flatMap((worker) => (worker.state === "leaving" && worker.leavingFailure !== undefined && worker.launchTicket !== undefined ? [[worker.launchTicket, worker.leavingFailure.message] as const] : [])))

export const backlogIo = (world: IoWorld): StationIo => {
  const { settings, catalog, now, stationId, current, filters, asks, builders, delegation, reports } = world
  const stamp = () => new Date(now()).toISOString()

  const rosterRead = async (): Promise<RosterRead> => {
    const { tend, ctx } = current()
    const projection = await delegation.reconcile(tend, ctx)
    const activeAt = new Map(ctx.sessions.map((session) => [session.id, session.lastActiveAt === undefined ? undefined : Date.parse(session.lastActiveAt)]))
    const waitingForMemory = new Set(ctx.sessions.filter((session) => session.conversation?.waitingForMemory !== undefined).map((session) => session.id))
    const waitingForAgent = new Set(ctx.sessions.filter((session) => session.conversation?.waitingForAgent !== undefined).map((session) => session.id))
    const limited = new Set(ctx.sessions.filter((session) => session.conversation?.waitingForAgent !== undefined || isMoved(session.conversation)).map((session) => session.id))
    const turnEnds = new Map(ctx.sessions.flatMap((session) => (session.conversation?.turnEnd === undefined ? [] : [[session.id, session.conversation.turnEnd] as const])))
    const withTurnEnd = <T extends { id: string }>(session: T) => {
      const turnEnd = turnEnds.get(session.id)
      return turnEnd === undefined ? session : { ...session, turnEnd }
    }
    const held = heldByChildren(projection.workers, (id) => activeAt.get(id))
    const own = projection.workers.flatMap((worker) => {
      if (worker.sessionId === null || isGone(worker.state)) return []
      const startedAt = worker.createdAt === undefined ? 0 : Date.parse(worker.createdAt)
      const checkout = worker.workspace !== undefined && "cwd" in worker.workspace ? worker.workspace.cwd : ""
      const heldBy = held.get(worker.sessionId)
      return [withTurnEnd({ id: worker.sessionId, running: isWorking(worker.state) || heldBy !== undefined, heldBy: heldBy ?? null, checkout, startedAt, lastActiveAt: activeAt.get(worker.sessionId) ?? startedAt, ...(waitingForMemory.has(worker.sessionId) ? { waitingForMemory: true } : {}), ...(waitingForAgent.has(worker.sessionId) ? { waitingForAgent: true } : {}), ...(limited.has(worker.sessionId) ? { limited: true } : {}) })]
    })
    return { sessions: [...own, ...(await builders.roster()).map(withTurnEnd)], unarchived: unarchivedOf(projection.workers) }
  }

  const sources = new WeakMap<object, TicketSource>()
  const tickets = (): TicketSource => {
    const { tend } = current()
    const standing = sources.get(tend)
    if (standing !== undefined) return standing
    const made = world.tickets(tend)
    sources.set(tend, made)
    return made
  }
  const answerFromTickets = async (listed: Awaited<ReturnType<TicketSource["list"]>>) => {
    for (const { id, answer } of ticketAnswers(openAsksOf(asks), listed)) await quietly(settleAndDeliver(asks, current().tend.sessions, id, answer, stamp))
  }

  const stacksFile = join(dirname(settings.statePath), STACKS_FILE)
  const stored = loadDurableFileSync(stacksFile, { decode: decodeStacks, missing: () => ({}) })
  const stacks = stacksOf(stored.ok ? stored.value : {}, (held) => saveDurableFile(stacksFile, held), now)
  const buildsFile = join(dirname(settings.statePath), BUILDS_FILE)
  const storedBuilds = loadDurableFileSync(buildsFile, { decode: decodeBuilds, missing: () => [] })
  const builds = buildsOf(storedBuilds.ok ? storedBuilds.value : [], (held) => saveDurableFile(buildsFile, held), now)
  const owedFile = join(dirname(settings.statePath), OWED_SPECS_FILE)
  const storedOwed = loadDurableFileSync(owedFile, { decode: decodeOwedSpecs, missing: () => [] })
  const owedSpecs = owedSpecsOf(storedOwed.ok ? storedOwed.value : [], (held) => saveDurableFile(owedFile, held), now)
  const filedAsFile = join(dirname(settings.statePath), FILED_AS_FILE)
  const storedFiledAs = loadDurableFileSync(filedAsFile, { decode: decodeFiledTickets, missing: () => [] })
  const filedAs = filedAsTicketsOf(storedFiledAs.ok ? storedFiledAs.value : [], (held) => saveDurableFile(filedAsFile, held))
  const merges = mergeWatch()
  const hasMerged = async (pr: number): Promise<boolean> => {
    const read = await readBothPrs(world.environment)
    return read.kind === "published" && merges.hasLeft(read.published.prs.map((published) => published.number), pr)
  }

  return {
    settings,
    station: stationId,
    now,
    stacks,
    builds,
    owedSpecs,
    filedAs,
    file: {
      read: async (path) => {
        try { return await readFile(path, "utf8") } catch { return null }
      },
      write: writeDurableText,
      exists: world.checkoutExists,
    },
    conditions: {
      isMet: async (waitsOn) => {
        if (waitsOn.kind === "pr-merged") return hasMerged(waitsOn.pr)
        if (waitsOn.kind === "checker-back") return now() >= waitsOn.at
        if (waitsOn.kind === "decision-saved") return false
        return isLeaseAnswered(current().tend.requests, waitsOn.requestId)
      },
    },
    filter: () => filters.scope(),
    asks: () => openAsksOf(asks),
    sessionAsks: () => new Map(current().ctx.sessions.map((session) => [session.id, session.asks] as const)),
    conversations: () => conversationsOf(current().ctx.sessions),
    tickets: {
      get name() { return tickets().name },
      list: async (filter) => {
        const listed = await tickets().list(filter)
        await answerFromTickets(listed)
        return listed
      },
      read: (id) => tickets().read(id),
      search: (words) => tickets().search(words),
      projectTickets: (project, standing) => tickets().projectTickets(project, standing),
      dueDates: () => tickets().dueDates(),
      facets: () => tickets().facets(),
      index: () => tickets().index(),
      comment: (id, text) => tickets().comment(id, text),
      create: (draft) => tickets().create(draft),
      update: (id, patch) => tickets().update(id, patch),
    },
    builders: builders.builders,
    roster: async () => (await rosterRead()).sessions,
    rosterRead,
    workers: {
      findOrCreate: async (remembered, { goal, refs = [] }) => {
        const { tend, ctx } = current()
        const delegate = async () => {
          const worker = await delegation.delegate(tend, ctx, {
            role: "background",
            goal,
            origin: { kind: "station", stationId, goal: goal.split("\n")[0] ?? goal },
            workspace: { mode: "isolated", repository: settings.workspaceRepo, branch: managedDefaultBranch(settings.workspaceRepo, catalog) },
            refs,
          })
          return { id: worker.sessionId }
        }
        const provided = await findOrCreateSession(tend.sessions, remembered?.id ?? null, delegate)
        return sessionOfProvided(provided, remembered, now())
      },
      send: (session, body, tags, requestId) => continueSession(current().tend.sessions, session, body, tags, `backlog-${requestId}`),
      relay: (session, said) => {
        const { tend, ctx } = current()
        return relaySaid(tend.sessions, { id: session.id, isAlive: ctx.sessions.some((entry) => entry.id === session.id && entry.alive) }, said, `backlog-${world.newId()}`)
      },
      stop: (session) => current().tend.sessions.archive(session.id),
      retire: async (session) => {
        const { tend, ctx } = current()
        const { refused } = await delegation.archiveMany(tend, ctx, { workers: [{ by: "sessionId", id: session.id, reach: "worker", skipRunning: false }] }, { kind: "user" })
        if (refused.length > 0) throw new Error(refused.map((refusal) => refusal.reason).join("; "))
      },
    },
    rest: (session) => current().tend.sessions.rest(session.id),
    reports: {
      take: async (session) => (await reports.take(session.id)) ?? builders.take(session),
      peek: async (session) => (await reports.peek(session.id)) ?? builders.peek(session),
      ack: (id) => id.startsWith("builder:") ? builders.ack(id) : reports.ack(id),
    },
    ledger: { append: (record) => appendLedger(ledgerPath(world.environment, "backlog"), record) },
    configuration: () => agentConfigurationOf(current().ctx),
    lead: { mail: (body, requestId) => world.leadMail(current(), body, requestId) },
    warn: (line) => console.warn(`[backlog] ${line}`),
  }
}
