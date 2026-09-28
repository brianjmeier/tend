// context.ts — the one that declares the context to Tend: Brian's presses, the agents' verbs (every one `access: "all"` — a builder is a Workers session, and the daemon reaches an agent of another context only at `all`), `report`, and `ask`/`answer` from lib/asks, over one store built once from the Io (`io.ts`) and drawn by `draw.ts`.
//
//   sources/contract ← memory ← rules ← briefs ← lanes ← view ← store ← actions ← context
//   builders · filters · report · asks · io · draw · action-inputs beside (each imports only to its left)

import { dirname, join } from "node:path"

import { type ActionProps, type ActionSection, type StationProps, type InferActionInput, type Tend } from "tend"

import { commentInput, createInput, filtersInput, idInput, modeInput, patchInput, searchInput, splitInput, wordsInput } from "./action-inputs"
import * as verbs from "./actions"
import { ticketAdapter } from "./asks"
import { buildersOf } from "./builders"
import { backlogDrawOf } from "./draw"
import { filterChosen, filtersFile, type Filters } from "./filters"
import { backlogIo, openAsksOf, type Activation, type BacklogTend } from "./io"
import { answerIn, askActions } from "./lib/asks-actions"
import { asksRecord, type AsksRecord } from "./lib/asks-record"
import { callerOf } from "./lib/caller"
import { isRecord, isString } from "./lib/decode"
import { messageOf, quietly } from "./lib/errors"
import { activationOf } from "./lib/lane-session"
import { mailboxOf } from "./lib/lanes/mailbox"
import { DELEGATE } from "./lib/delegate-requests"
import { answerCarried, carriedEachPass, legacyQueue, legacyRequestsRoot } from "./lib/legacy-requests"
import { createManagedCommandRunner } from "./lib/managed-command"
import { FILE_TICKET, ITEMS_FILE, publishItems, RESOLVE_NAME } from "./lib/published-items"
import { APPLY_REPORT, applyReport, decodeApplyReport } from "./report-apply"
import { isStillPending, refuseUnread, settleOnce, type Answer, type RequestPass } from "./lib/request-pass"
import { createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "./lib/profile-workers"
import type { WorkerCard } from "./lib/worker-delegation"
import { createWorkerRoster, defaultRosterRoot, type RosterEntry } from "./lib/worker-roster"
import type { WorkflowProfile } from "./lib/workflow-profile"
import type { Mode, Report, SwitchName } from "./memory"
import type { BacklogDrawLike, FilterClause } from "./presentation"
import { fileTicket, itemsOf, resolveName } from "./published"
import { reportInput, reportOf, type ReportInput } from "./report"
import { settingsOf, type Settings } from "./settings"
import type { Facets, TicketSource } from "./sources/contract"
import { linearSource } from "./sources/linear"
import { makeStore, type Store } from "./store"

export type { Row } from "./view"
export type BacklogDraw = BacklogDrawLike

/** The seams a test stands in for: the source, Workers' roster, the asks record, the filters file, the spec sessions' workspaces. Production takes the profile's. */
export type BacklogSeams = {
  tickets?: (tend: BacklogTend) => TicketSource
  entries?: () => Promise<readonly RosterEntry[]>
  asks?: AsksRecord
  filters?: Filters
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  now?: () => number
}

const FILTERS_FILE = "backlog.filters.json"
const REPORT_APPLIES_FILE = "backlog.report-applies.json"
const RESOLVES_PER_TICK = 10

const wordsOf = (input: unknown): string | null => (isRecord(input) && isString(input.words) ? input.words : null)
const titleOf = (input: unknown): string => (isRecord(input) && isString(input.title) ? input.title : "")

export const createBacklogContext = (profile: WorkflowProfile, settings: Settings = settingsOf(process.env, profile.repositories.catalog), seams: BacklogSeams = {}) => {
  const contextId = profile.state.contextId("backlog")
  const workersId = profile.state.contextId("workers")
  const { delegation } = createProfileWorkers(profile, { namespace: "backlog", ...seams.workers })
  const now = seams.now ?? (() => Date.now())
  const stamp = () => new Date(now()).toISOString()
  const asks = seams.asks ?? asksRecord({ now: stamp })
  const filters = seams.filters ?? filtersFile(join(dirname(settings.statePath), FILTERS_FILE))
  const workersRoster = createWorkerRoster({ root: defaultRosterRoot(process.env, profile.state.namespace("workers")), catalog: profile.repositories.catalog })
  const builders = buildersOf({
    /* The request verbs and props of the pass the store's Io is in. */
    pass: () => current(),
    workers: workersId,
    me: contextId,
    entries: seams.entries ?? (() => workersRoster.entries()),
    repository: settings.workspaceRepo,
    catalog: profile.repositories.catalog,
    now,
  })

  /* The store is built once, but every activation brings a fresh `ctx` (the daemon's sessions as of now): the Io reads the latest, never the one it was built with. */
  const { current, set } = activationOf<Activation>("Backlog")

  /** The reports workers filed, waiting for the tick that settles them; a refused or failed builder's report comes from the request. */
  const reports = mailboxOf<Report>(join(dirname(settings.statePath), "backlog.reports.json"))
  const ticketsOf = (tend: BacklogTend): TicketSource => (seams.tickets === undefined ? linearSource({ runner: createManagedCommandRunner(tend), team: settings.team }) : seams.tickets(tend))

  // One store, one Io: every write to a ticket goes through the store's, which stamps it — the verbs and the asks' adapter never hold an Io of their own.
  const store: Store = makeStore(backlogIo({ settings, catalog: profile.repositories.catalog, now, contextId, current, tickets: ticketsOf, filters, asks, builders, delegation, reports }))
  let loaded: Promise<void> | null = null
  const storeOf = async (tend: BacklogTend, ctx: StationProps): Promise<Store> => {
    set({ tend, ctx })
    loaded ??= store.load()
    await loaded
    return store
  }
  const worldOf = (standing: Store): verbs.World => ({ store: standing, io: standing.io })

  /* The old queue's carry-over: the builders read on the same pass stand on their rows. */
  const carryOld = carriedEachPass(contextId, () => legacyQueue(workersId, legacyRequestsRoot()), [DELEGATE])

  let facets: Facets | null = null
  const refreshFacets = async () => { facets = (await quietly(store.io.tickets.facets())) ?? facets }

  const projects = () => facets?.projects ?? []
  const listedTicketsOf = (standing: Store) => standing.listed().map((subject) => subject.ticket)
  const itemsFile = join(dirname(settings.statePath), ITEMS_FILE)
  /** What Backlog holds, published for another station to name things by — once the source has been read, stamped with when. */
  const publish = async (standing: Store) => {
    const { refreshedAt } = standing.read()
    if (refreshedAt === 0) return
    await publishItems(itemsFile, itemsOf(listedTicketsOf(standing), projects(), standing.io.tickets.name, refreshedAt, settings.workspaceRepo))
  }
  /** The requests of `kind` waiting for Backlog on this pass, at most a tick's worth, less the ones the old queue's carry-over answered. */
  const waiting = (pass: RequestPass, kind: string, carried: ReadonlySet<string>) =>
    pass.ctx.requests.filter((request) => request.kind === kind && !carried.has(request.id)).slice(0, RESOLVES_PER_TICK)
  /* A request the person refused by hand, or another pass answered, while Backlog worked on it keeps that answer: this one is dropped and the pass goes on. */
  const settle = (pass: RequestPass, id: string, answer: Answer<unknown>) => settleOnce(pass.tend.requests, id, answer)

  /** Whether some words name one of Backlog's items, asked by another station and answered from Backlog's own source. */
  const settleResolves = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    for (const request of waiting(pass, RESOLVE_NAME, carried)) {
      const words = wordsOf(request.input)
      if (words === null) await settle(pass, request.id, { refusal: "A resolve-name request carries the words to resolve." })
      else await settle(pass, request.id, { result: await resolveName(words, { listed: listedTicketsOf(standing), projects: projects(), source: standing.io.tickets, label: standing.io.tickets.name, repository: settings.workspaceRepo }) })
    }
  }

  /** A ticket another station asked Backlog to file on Brian's press there, filed with Backlog's own source. */
  const settleFiles = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    for (const request of waiting(pass, FILE_TICKET, carried)) {
      /* Refused by hand since this pass's props were read: nothing is filed. */
      if (!(await isStillPending(pass.tend.requests, request.id))) continue
      let answer: Answer<unknown>
      try {
        answer = { result: await fileTicket(titleOf(request.input), { create: standing.actions.create, label: standing.io.tickets.name, repository: settings.workspaceRepo }) }
      } catch (error) {
        answer = { refusal: messageOf(error) }
      }
      const stands = await settle(pass, request.id, answer)
      /* Refused while the ticket was being filed: the ticket stands in the source, and the log says where. */
      if (!stands && "result" in answer) console.error(`[${contextId}] ${request.id} was answered while its ticket was filed; the ticket stands in ${standing.io.tickets.name}: ${JSON.stringify(answer.result)}`)
    }
  }

  /** A Day report's explicit Apply press, checked against Backlog's current published tickets and source. */
  const settleReportApplies = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    for (const request of waiting(pass, APPLY_REPORT, carried)) {
      if (!(await isStillPending(pass.tend.requests, request.id))) continue
      const input = decodeApplyReport(request.input)
      if (input === null || input.applyId !== request.id) {
        await settle(pass, request.id, { refusal: "An apply-report request needs its stable request id as applyId and a valid report, source and change list." })
        continue
      }
      try {
        const items = itemsOf(listedTicketsOf(standing), projects(), standing.io.tickets.name, standing.read().refreshedAt, settings.workspaceRepo)
        const applied = await applyReport({
          path: join(dirname(settings.statePath), REPORT_APPLIES_FILE),
          readTicket: (id) => standing.io.tickets.read(id),
          comment: (id, text) => standing.io.tickets.comment(id, text),
          update: (id, patch) => standing.actions.update(id, patch),
        }, input, items.items, items.source, items.publishedAt)
        await settle(pass, request.id, { result: applied })
      } catch {
        await settle(pass, request.id, { refusal: "Backlog could not safely apply this report. No further ticket changes were attempted." })
      }
    }
  }

  const drawOf = (standing: Store): BacklogDraw => backlogDrawOf(standing, { filters, refsOf: builders.refsOf, facets, asks: openAsksOf(asks), now })

  const askVerbs = askActions<BacklogDraw, WorkerCard>({
    record: asks,
    // A question for the reporter goes onto the ticket at once, whatever the lane's mode: the answer is read as the next comment after it.
    adapters: { ticket: ticketAdapter((id, text) => store.io.tickets.comment(id, text)) },
    otherwise: async (tend, input) => {
      await tend.sessions.respond({ id: input.sessionId, requestId: input.requestId, answer: answerIn(input) })
      return {}
    },
    now: stamp,
  })

  type Act = (standing: Store) => Promise<unknown>
  const acting = async (tend: Tend<BacklogDraw, WorkerCard>, ctx: ActionProps, act: Act) => {
    const standing = await storeOf(tend as BacklogTend, ctx)
    const result = await act(standing)
    await tend.draw(drawOf(standing))
    return result
  }
  /** Brian's press over the store. */
  const press = <I>(run: (standing: Store, input: I) => Promise<unknown>) =>
    (tend: Tend<BacklogDraw, WorkerCard>, input: I, ctx: ActionProps) => acting(tend, ctx, (standing) => run(standing, input))
  /** An agent's verb over the store, the Io and who called. */
  const verb = <I>(run: (world: verbs.World, caller: verbs.Caller, input: I) => Promise<unknown>) =>
    (tend: Tend<BacklogDraw, WorkerCard>, input: I, ctx: ActionProps) => acting(tend, ctx, (standing) => run(worldOf(standing), callerOf(ctx.caller), input))

  /** An ask or an answer redraws the moment it lands, so the row never waits for the loop. */
  const redrawn = (section: ActionSection<BacklogDraw, WorkerCard>): ActionSection<BacklogDraw, WorkerCard> => ({
    ...section,
    run: async (tend, input, ctx) => {
      const result = await section.run(tend, input, ctx)
      await acting(tend, ctx, async () => {})
      return result
    },
  })

  return defineWorkerStation<BacklogDraw, WorkerCard>(delegation, {
    id: contextId,
    title: "Backlog",
    icon: "list",
    machine: profile.execution.machine(),
    loop: {
      every: "30s",
      run: async (tend, props) => {
        /* The delegations the old on-disk queue still holds are re-opened
           through the verb, answered ones included (SDK-08 carry-over); the
           rest of the pass reads them among what Backlog asked. */
        const ctx = await carryOld(tend, props)
        const standing = await storeOf(tend as BacklogTend, ctx)
        await refreshFacets()
        await standing.tick()
        await publish(standing)
        /* What another station asked on the old on-disk queue and the old
           queue already answered is answered through the verb as the file
           says, never filed again (SDK-08 carry-over). */
        const pass: RequestPass = { tend, ctx }
        const carried = (await quietly(answerCarried(pass, legacyQueue(contextId, legacyRequestsRoot()), [RESOLVE_NAME, FILE_TICKET]))) ?? new Set<string>()
        await settleResolves(standing, pass, carried)
        await settleFiles(standing, pass, carried)
        await settleReportApplies(standing, pass, carried)
        /* Backlog reads no other request: one of any other kind is refused, saying so. */
        await quietly(refuseUnread({ tend, ctx: { ...ctx, requests: ctx.requests.filter((request) => !carried.has(request.id)) } }, [RESOLVE_NAME, FILE_TICKET, APPLY_REPORT], "Backlog"))
        await tend.draw(drawOf(standing))
      },
    },
    sessionLifecycle: {
      remove: (tend, event, ctx) => delegation.remove(tend as BacklogTend, event, ctx),
      restore: (tend, session) => delegation.restore(tend as BacklogTend, session),
    },
    actions: {
      spec: {
        description: "Spec this ticket: a spec worker starts on the next tick, or the words reach the one already on it. A specced ticket is specced afresh.",
        input: wordsInput, access: "user",
        run: press<InferActionInput<typeof wordsInput>>((standing, input) => standing.actions.spec(input.id, input.instruction ?? null)),
      },
      start: {
        description: "Start this ticket: Workers is asked for a builder on the next tick. A ticket in Next or Later moves to In progress first.",
        input: wordsInput, access: "user",
        run: press<InferActionInput<typeof wordsInput>>((standing, input) => standing.actions.start(input.id, input.instruction ?? null)),
      },
      open: {
        description: "Open the pull request the builder holds: it is told to open it, and files done.",
        input: idInput, access: "user",
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.open(input.id)),
      },
      post: {
        description: "Post what waits on this ticket — a held spec, a held comment, ticket or update — to the source.",
        input: idInput, access: "user",
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.post(input.id)),
      },
      keep: {
        description: "Keep the spec as it stands: the ticket is specced at today's text, no worker starts.",
        input: idInput, access: "user",
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.keep(input.id)),
      },
      discard: {
        description: "Discard what waits on this ticket.",
        input: idInput, access: "user",
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.discard(input.id)),
      },
      stop: {
        description: "Stop the spec worker on this ticket. A builder is Workers' and stays.",
        input: idInput, access: "user",
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.stop(input.id)),
      },
      notNow: {
        description: "Not now: the ticket leaves the page until Unmute; the source keeps it.",
        input: idInput, access: "user",
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.notNow(input.id)),
      },
      unmute: {
        description: "Back onto the page.",
        input: idInput, access: "user",
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.unmute(input.id)),
      },
      setSwitch: {
        description: "Whether a lane starts on its own: off, or on — its worker decides whether the work lands or holds for your eyes, saying why.",
        input: modeInput, access: "user",
        run: press<InferActionInput<typeof modeInput>>((standing, input) => standing.actions.setSwitch(input.name as SwitchName, input.mode as Mode)),
      },
      filters: {
        description: "Select what the page lists: clauses OR-ed, each an AND of assignee · cycle · status · project. The selection drives the source's read.",
        input: filtersInput, access: "user",
        run: press<InferActionInput<typeof filtersInput>>(async (standing, input) => { filters.select(filterChosen(input.clauses as FilterClause[])); standing.quicken(); await standing.tick() }),
      },
      saveFilters: {
        description: "Save the selection as the default.",
        input: {}, access: "user",
        run: press(async () => { filters.save() }),
      },
      resetFilters: {
        description: "Back to the saved default.",
        input: {}, access: "user",
        run: press(async (standing) => { filters.reset(); standing.quicken(); await standing.tick() }),
      },
      refresh: {
        description: "Read the source again now.",
        input: {}, title: "Refresh backlog", access: "user",
        run: press(async (standing) => { standing.quicken(); await refreshFacets(); await standing.tick() }),
      },
      update: {
        description: "Change a ticket on the source: status, priority, assignee, parent, title, body — one write for a drag between plates, the priority menu, and a merged pull request's `{status: \"done\"}`. With `hold`, a spec or build session's update waits for a person as a proposal.",
        input: patchInput, access: "all",
        run: verb<InferActionInput<typeof patchInput>>((world, caller, input) => verbs.update(world, caller, input.id, input.patch, input.hold)),
      },
      read: {
        description: "Read a ticket: title, body, comments, status, priority, project, parent, children, blockers, assignee — and what Tend remembers: specced, a waiting proposal, the last word on landing, the sessions on it.",
        input: idInput, access: "all",
        run: verb<InferActionInput<typeof idInput>>((world, _caller, input) => verbs.read(world, input.id)),
      },
      search: {
        description: "Search the source over every state, for duplicates before a spec — a duplicate is usually Done.",
        input: searchInput, access: "all",
        run: verb<InferActionInput<typeof searchInput>>((world, _caller, input) => verbs.search(world, input.words)),
      },
      comment: {
        description: "Comment on a ticket. With `hold`, it waits for a person as a proposal.",
        input: commentInput, access: "all",
        run: verb<InferActionInput<typeof commentInput>>((world, caller, input) => verbs.comment(world, caller, input.id, input.text, input.hold)),
      },
      create: {
        description: "Create a ticket, assigned to the Backlog's owner; a status is a follow-up update. With `hold`, it waits for a person as a proposal.",
        input: createInput, access: "all",
        run: verb<InferActionInput<typeof createInput>>((world, caller, input) => verbs.create(world, caller, input, input.hold)),
      },
      split: {
        description: "Split a ticket into sub-issues, one per pull request, each under it. With `hold`, it waits for a person as a proposal.",
        input: splitInput, access: "all",
        run: verb<InferActionInput<typeof splitInput>>((world, caller, input) => verbs.split(world, caller, input.id, input.children, input.hold)),
      },
      report: {
        description: "File the outcome of your work on the ticket: spec, done, ready, nothing, failed or unclear. The context acts on it on its next tick.",
        input: reportInput, access: "all",
        run: async (_tend, input: ReportInput, ctx: ActionProps) => {
          const caller = callerOf(ctx.caller)
          if (caller.kind !== "agent") throw new Error("Only a worker files a report.")
          await reports.file(caller.sessionId, reportOf(input))
          return { accepted: true }
        },
      },
      ask: redrawn(askVerbs.ask),
      answer: redrawn(askVerbs.answer),
    },
  })
}
