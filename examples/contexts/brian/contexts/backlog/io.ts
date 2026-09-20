// io.ts — the store's Io from Tend's seams: the file, the ticket source (with a comment on an asked ticket answering the ask on every read), our own spec sessions off this context's roster and the builders off Workers' through the requests, the workers' find-or-create / send / stop / retire, the reports mailbox, the ledger. Imports asks, builders, filters, lanes (Io), memory, settings, sources/contract, lib/*. The only file beside context.ts that knows Tend.

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

import type { ContextProps, Tend } from "tend"

import { ticketAnswers } from "./asks"
import { buildersOf, withTarget } from "./builders"
import type { Filters } from "./filters"
import type { Io } from "./lanes"
import type { Ask } from "./lib/asks"
import { settleAndDeliver } from "./lib/asks-actions"
import type { AsksRecord } from "./lib/asks-record"
import { quietly } from "./lib/errors"
import { findOrCreateSession } from "./lib/find-or-create-session"
import { appendLedger, ledgerPath } from "./lib/ledger"
import type { ManagedCommandHost } from "./lib/managed-command"
import { managedDefaultBranch } from "./lib/managed-workspaces"
import { promptSessionContinuation, sendSessionContinuation } from "./lib/session-continuation"
import type { WorkerCard, WorkerDelegation, WorkerSummary, WorkerTend } from "./lib/worker-delegation"
import type { Report } from "./memory"
import type { BacklogDrawLike } from "./presentation"
import type { Settings } from "./settings"
import type { TicketSource } from "./sources/contract"

export type BacklogTend = Tend<BacklogDrawLike, WorkerCard> & WorkerTend & ManagedCommandHost

/** The daemon's `tend` and `ctx` as of the last activation: the store is built once, and the Io reads the latest, never the one it was built with. */
export type Activation = { tend: BacklogTend; ctx: ContextProps }

/** The reports workers filed, waiting for the tick that settles them. */
export type Mailbox = { file: (sessionId: string, report: Report) => void; take: (sessionId: string) => Report | undefined }
export const mailbox = (): Mailbox => {
  const filed = new Map<string, Report[]>()
  return {
    file: (sessionId, report) => { filed.set(sessionId, [...(filed.get(sessionId) ?? []), report]) },
    take: (sessionId) => filed.get(sessionId)?.shift(),
  }
}

/** The open asks of the shared record; a record that cannot be read holds none. */
export const openAsksOf = (record: AsksRecord): Ask[] => {
  try { return record.openAsks() } catch { return [] }
}

const isWorking = (state: WorkerSummary["state"]) => state === "running" || state === "pending"
const isGone = (state: WorkerSummary["state"]) => state === "archived" || state === "departed"

const workerContext = (ctx: ContextProps) => ({ sessions: ctx.sessions.map((session) => ({ id: session.id, displayName: session.displayName, alive: session.alive, ...(session.conversation === undefined ? {} : { conversation: session.conversation }) })) })

export type IoWorld = {
  settings: Settings
  now: () => number
  contextId: string
  current: () => Activation
  /** The source for an activation's `tend`; made once per `tend`. */
  tickets: (tend: BacklogTend) => TicketSource
  filters: Filters
  asks: AsksRecord
  builders: ReturnType<typeof buildersOf>
  delegation: WorkerDelegation
  reports: Mailbox
}

export const backlogIo = (world: IoWorld): Io => {
  const { settings, now, contextId, current, filters, asks, builders, delegation, reports } = world
  const stamp = () => new Date(now()).toISOString()

  const sources = new WeakMap<object, TicketSource>()
  const tickets = (): TicketSource => {
    const { tend } = current()
    const standing = sources.get(tend)
    if (standing !== undefined) return standing
    const made = world.tickets(tend)
    sources.set(tend, made)
    return made
  }
  /** A comment on a ticket a session asked answers the ask: settled on the record and mailed to the asker, on every read. */
  const answerFromTickets = async (listed: Awaited<ReturnType<TicketSource["list"]>>) => {
    for (const { id, answer } of ticketAnswers(openAsksOf(asks), listed)) await quietly(settleAndDeliver(asks, current().tend.sessions, id, answer, stamp))
  }

  return {
    settings,
    now,
    file: {
      read: async (path) => {
        try { return await readFile(path, "utf8") } catch { return null }
      },
      write: async (path, text) => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, text)
      },
    },
    filter: () => filters.selected(),
    asks: () => openAsksOf(asks),
    tickets: {
      get name() { return tickets().name },
      list: async (filter) => {
        const listed = await tickets().list(filter)
        await answerFromTickets(listed)
        return listed
      },
      read: (id) => tickets().read(id),
      search: (words) => tickets().search(words),
      facets: () => tickets().facets(),
      comment: (id, text) => tickets().comment(id, text),
      create: (draft) => tickets().create(draft),
      update: (id, patch) => tickets().update(id, patch),
    },
    builders: builders.builders,
    // Our own spec sessions off this context's roster, and the builders off Workers' through the requests.
    roster: async () => {
      const { tend, ctx } = current()
      const projection = await delegation.reconcile(tend, workerContext(ctx))
      const activeAt = new Map(ctx.sessions.map((session) => [session.id, session.lastActiveAt === undefined ? undefined : Date.parse(session.lastActiveAt)]))
      const own = projection.workers.flatMap((worker) => {
        if (worker.sessionId === null || isGone(worker.state)) return []
        const startedAt = worker.createdAt === undefined ? 0 : Date.parse(worker.createdAt)
        const checkout = worker.workspace === undefined || worker.workspace.mode === "foreign" ? "" : worker.workspace.cwd
        return [{ id: worker.sessionId, running: isWorking(worker.state), checkout, startedAt, lastActiveAt: activeAt.get(worker.sessionId) ?? startedAt }]
      })
      return [...own, ...(await builders.roster())]
    },
    workers: {
      // The worker is spawned wearing the lane's refs — the ticket, with this desk as its target — so the sidebar nests it under the row and an ask that names no `about` is about the ticket.
      findOrCreate: async (remembered, { goal, refs = [] }) => {
        const { tend, ctx } = current()
        const delegate = async () => {
          const worker = await delegation.delegate(tend, workerContext(ctx), {
            role: "background",
            goal,
            origin: { kind: "context", contextId, goal: goal.split("\n")[0] ?? goal },
            workspace: { mode: "isolated", repository: settings.workspaceRepo, branch: managedDefaultBranch(settings.workspaceRepo) },
            refs: refs.map((ref) => withTarget(ref, contextId)),
          })
          return { id: worker.sessionId }
        }
        const provided = await findOrCreateSession(tend.sessions, remembered?.id ?? null, delegate)
        const at = now()
        if (provided.how === "found") return { session: remembered!, isNew: false }
        if (provided.how === "restored") return { session: { ...remembered!, running: false }, isNew: false }
        return { session: { id: provided.id, running: true, checkout: "", startedAt: at, lastActiveAt: at }, isNew: true }
      },
      send: (session, body) =>
        session.running
          ? promptSessionContinuation(current().tend.sessions, { id: session.id, message: body, revive: false, mode: "followUp" })
          : sendSessionContinuation(current().tend.sessions, { id: session.id, body, revive: true }),
      stop: (session) => current().tend.sessions.archive(session.id),
      retire: async (session) => {
        const { tend, ctx } = current()
        await delegation.archive(tend, workerContext(ctx), { sessionId: session.id })
      },
    },
    reports: { take: async (session) => reports.take(session.id) ?? builders.take(session) },
    ledger: { append: (record) => appendLedger(ledgerPath(process.env, "backlog"), record) },
  }
}
