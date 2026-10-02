// io.ts — the store's Io from Tend's seams: the file, the ticket source (with a comment on an asked ticket answering the ask on every read), our own spec sessions off this station's roster and the builders off Workers' through the requests, the workers' find-or-create / send / stop / retire, the reports mailbox, the ledger. Imports asks, builders, filters, lanes (Io), memory, settings, sources/contract, lib/*. The only file beside station.ts that knows Tend.

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import type { StationProps, Tend } from "tend"

import { ticketAnswers } from "./asks"
import { conversationsOf } from "./conversation"
import { buildersOf, withTarget } from "./builders"
import type { Filters } from "./filters"
import type { Io } from "./lanes"
import type { Ask } from "./lib/asks"
import { settleAndDeliver } from "./lib/asks-actions"
import type { AsksRecord } from "./lib/asks-record"
import { quietly } from "./lib/errors"
import { findOrCreateSession } from "./lib/find-or-create-session"
import { continueSession, relaySaid, sessionOfProvided } from "./lib/lane-session"
import type { Mailbox } from "./lib/lanes/mailbox"
import { appendLedger, ledgerPath } from "./lib/ledger"
import type { ManagedCommandHost } from "./lib/managed-command"
import { managedDefaultBranch, type ManagedRepositories } from "./lib/managed-workspaces"
import type { WorkerCard, WorkerDelegation, WorkerSummary, WorkerTend } from "./lib/worker-delegation"
import type { Report } from "./memory"
import type { BacklogDrawLike } from "./presentation"
import type { Settings } from "./settings"
import type { Clause, TicketSource } from "./sources/contract"
import { decodeStacks, stacksOf } from "./stacks"
import { loadDurableFileSync, saveDurableFile } from "./lib/durable-file"

const STACKS_FILE = "backlog.proposals.json"

export type BacklogTend = Tend<BacklogDrawLike, WorkerCard> & WorkerTend & ManagedCommandHost

/** The daemon's `tend` and `ctx` as of the last activation: the store is built once, and the Io reads the latest, never the one it was built with. */
export type Activation = { tend: BacklogTend; ctx: StationProps }

/** The open asks of the shared record; a record that cannot be read holds none. */
export const openAsksOf = (record: AsksRecord): Ask[] => {
  try { return record.openAsks() } catch { return [] }
}

const isWorking = (state: WorkerSummary["state"]) => state === "running" || state === "pending"
const isGone = (state: WorkerSummary["state"]) => state === "archived" || state === "departed"

export type IoWorld = {
  settings: Settings
  catalog: ManagedRepositories
  now: () => number
  environment: Readonly<Record<string, string | undefined>>
  stationId: string
  current: () => Activation
  /** The source for an activation's `tend`; made once per `tend`. */
  tickets: (tend: BacklogTend) => TicketSource
  filters: Filters
  asks: AsksRecord
  builders: ReturnType<typeof buildersOf>
  delegation: WorkerDelegation
  reports: Mailbox<Report>
  /** What the read lists beside the saved filter: a refinement prep's projects (DAY-03). */
  alsoListed: () => readonly Clause[]
}

export const backlogIo = (world: IoWorld): Io => {
  const { settings, catalog, now, stationId, current, filters, asks, builders, delegation, reports } = world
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

  const stacksFile = join(dirname(settings.statePath), STACKS_FILE)
  const stored = loadDurableFileSync(stacksFile, { decode: decodeStacks, missing: () => ({}) })
  const stacks = stacksOf(stored.ok ? stored.value : {}, (held) => saveDurableFile(stacksFile, held), now)

  return {
    settings,
    now,
    stacks,
    file: {
      read: async (path) => {
        try { return await readFile(path, "utf8") } catch { return null }
      },
      write: async (path, text) => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, text)
      },
    },
    filter: () => ({ clauses: [...filters.selected().clauses, ...world.alsoListed()] }),
    asks: () => openAsksOf(asks),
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
      facets: () => tickets().facets(),
      comment: (id, text) => tickets().comment(id, text),
      create: (draft) => tickets().create(draft),
      update: (id, patch) => tickets().update(id, patch),
      remove: (id) => tickets().remove(id),
      unblock: (id, blockedBy) => tickets().unblock(id, blockedBy),
      block: (id, blockedBy) => tickets().block(id, blockedBy),
    },
    builders: builders.builders,
    // Our own spec sessions off this station's roster, and the builders off Workers' through the requests.
    roster: async () => {
      const { tend, ctx } = current()
      const projection = await delegation.reconcile(tend, ctx)
      const activeAt = new Map(ctx.sessions.map((session) => [session.id, session.lastActiveAt === undefined ? undefined : Date.parse(session.lastActiveAt)]))
      const own = projection.workers.flatMap((worker) => {
        if (worker.sessionId === null || isGone(worker.state)) return []
        const startedAt = worker.createdAt === undefined ? 0 : Date.parse(worker.createdAt)
        const checkout = worker.workspace !== undefined && "cwd" in worker.workspace ? worker.workspace.cwd : ""
        return [{ id: worker.sessionId, running: isWorking(worker.state), checkout, startedAt, lastActiveAt: activeAt.get(worker.sessionId) ?? startedAt }]
      })
      return [...own, ...(await builders.roster())]
    },
    workers: {
      // The worker is spawned wearing the lane's refs — the ticket, with this desk as its target — so the sidebar nests it under the row and an ask that names no `about` is about the ticket.
      findOrCreate: async (remembered, { goal, refs = [] }) => {
        const { tend, ctx } = current()
        const delegate = async () => {
          const worker = await delegation.delegate(tend, ctx, {
            role: "background",
            goal,
            origin: { kind: "station", stationId, goal: goal.split("\n")[0] ?? goal },
            workspace: { mode: "isolated", repository: settings.workspaceRepo, branch: managedDefaultBranch(settings.workspaceRepo, catalog) },
            refs: refs.map((ref) => withTarget(ref, stationId)),
          })
          return { id: worker.sessionId }
        }
        const provided = await findOrCreateSession(tend.sessions, remembered?.id ?? null, delegate)
        return sessionOfProvided(provided, remembered, now())
      },
      send: (session, body, tags) => continueSession(current().tend.sessions, session, body, tags),
      relay: (session, said) => {
        const { tend, ctx } = current()
        return relaySaid(tend.sessions, { id: session.id, isAlive: ctx.sessions.some((entry) => entry.id === session.id && entry.alive) }, said)
      },
      stop: (session) => current().tend.sessions.archive(session.id),
      retire: async (session) => {
        const { tend, ctx } = current()
        await delegation.archive(tend, ctx, { sessionId: session.id })
      },
    },
    reports: { take: async (session) => (await reports.take(session.id)) ?? builders.take(session) },
    ledger: { append: (record) => appendLedger(ledgerPath(world.environment, "backlog"), record) },
  }
}
