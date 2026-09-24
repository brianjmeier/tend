// context.ts — Day's Tend boundary. The loop carries publisher and Workers requests through tend.requests, reads their answers, and draws the day. A worker on Day's roster may propose a north; Brian approves or dismisses it and may file its suggested ticket. Store writes take turns so a waiting calendar or request cannot lose another act.

import { randomUUID } from "node:crypto"

import { defineStation, type ActionProps, type ContextRequest, type InferActionInput, type ManagedWork, type Tend } from "tend"

import { back, turnAfkOn } from "./afk"
import type { Asked, Opening } from "./asked"
import { arrangeBlock, cutBlock, readName, type Block } from "./block"
import { dropBlock, dropRow, filedState, fileRow, isKeptForRow, parkBlock, parkRow, planRow, toLater, type Moved, type Planned } from "./later"
import { dayDrawOf, railOf } from "./draw"
import { backBurner, bringBack, closedState } from "./focus"
import { callerOf } from "./lib/caller"
import { delegations } from "./lib/delegate-requests"
import { messageOf, quietly } from "./lib/errors"
import { afterCarry, carryAsked, legacyQueue, legacyRequestsRoot } from "./lib/legacy-requests"
import { managedRepositoryOf } from "./lib/managed-repositories"
import { FILE_TICKET, itemsPath, readItems, RESOLVE_NAME, type Item, type Items } from "./lib/published-items"
import { refuseUnread, type RequestPass } from "./lib/request-pass"
import type { WorkflowProfile } from "./lib/workflow-profile"
import { createWorkerRoster, defaultRosterRoot } from "./lib/worker-roster"
import { lineOf, refersToNorth } from "./log"
import { pickedName, textNameOf } from "./names"
import { agreeNorth, SCOPE_KINDS } from "./north"
import { agreedProposalState, dismissedState, proposedState, ticketAskedState, ticketsFiledState, type Seat } from "./proposal"
import type { DayDrawLike } from "./presentation"
import type { State } from "./memory"
import { attachRepository, type DayRepositories } from "./repository"
import { resolvedState } from "./resolving"
import { DAY_SETTINGS, type DaySettings } from "./settings"
import { askStart, delegationOf, heardStarts, refusedAgain, type StartAsk } from "./start"
import { createDayStore } from "./store"
import { isPlanningDay, planningClockOf, type Instant, type PlanningDay } from "./time"
import { outboundOf, refusedStep, stepOf, steppedState, NO_STEP, type Direction, type Outbound } from "./undo"
import { isWrapUpDue, skipTonight, wrapUp } from "./wrap-up"

export type DayDraw = DayDrawLike

const agreeNorthInput = {
  scope: {
    type: "object",
    description: "The scope the north answers for.",
    properties: { kind: { type: "string", enum: SCOPE_KINDS }, id: "string", name: "string" },
  },
  line: { type: "string", description: "The north: one line." },
  steer: { type: "array", items: "string", optional: true, description: "The sessions to tell of the change; usually none." },
} as const

const proposeNorthInput = {
  scope: {
    type: "object",
    description: "The scope the north answers for: your block's project, or — for a block that is a line of text — the scope you ask Brian to agree.",
    properties: { kind: { type: "string", enum: SCOPE_KINDS }, id: "string", name: "string" },
  },
  line: { type: "string", description: "The north you propose: one line saying what the work is for." },
  ticket: { type: "string", optional: true, description: "The title of a ticket you suggest creating for it, one line; Brian files it or not." },
} as const

const proposalInput = {
  id: { type: "string", description: "The proposal pressed on." },
} as const

const agreeProposalInput = {
  ...proposalInput,
  line: { type: "string", optional: true, description: "Brian's words, when he edited the proposed line before agreeing it." },
} as const

const PROPOSED = "Proposed to Brian. He agrees it, edits it or dismisses it on Day; read the north again once he has."

const ITEM_KINDS: readonly Item["kind"][] = ["ticket", "project"]

const cutInput = {
  start: { type: "number", description: "Where the block starts: an instant, milliseconds since the epoch." },
  end: { type: "number", description: "Where it ends: an instant after the start." },
  name: { type: "string", description: "The words typed in the name field, one line." },
  item: {
    type: "object",
    optional: true,
    description: "The item picked from the matches under the name, by its kind and id as it was published; without one, the words are a line of text.",
    properties: { kind: { type: "string", enum: ITEM_KINDS }, id: "string" },
  },
} as const

/** What an act left: the day after it, the blocks it cut into the day and the ones it took out. */
type Done = { state: State; cut: Block[]; dropped: Block[] }

const outOfTheDay = (moved: Moved): Done => ({ ...moved, cut: [] })
const intoTheDay = (planned: Planned): Done => ({ ...planned, dropped: [] })
const withinDay = (state: State): Done => ({ state, cut: [], dropped: [] })

const isBlock = (state: State, id: string): boolean => state.blocks.some((block) => block.id === id)
const isRow = (state: State, id: string): boolean => state.later.some((row) => row.id === id)

/** A press that reads the same on a block and on a row of Later: the block's act, else the row's. */
const onEither = (id: string, onBlock: (state: State, at: Instant) => Moved, onRow: (state: State, at: Instant) => State) => (state: State, at: Instant): Done => {
  if (isBlock(state, id)) return outOfTheDay(onBlock(state, at))
  if (isRow(state, id)) return withinDay(onRow(state, at))
  throw new Error(`There is no block or row ${id}.`)
}

const rowInput = {
  id: { type: "string", description: "The block in the day, or the row in Later, pressed on." },
} as const

const attachInput = {
  id: { type: "string", description: "The block that resolves no repository." },
  repository: { type: "string", description: "The repository its worker starts in, by the name Workers manages it under." },
} as const

const arrangeInput = {
  id: { type: "string", description: "The block carried." },
  start: { type: "number", description: "Where it now starts: an instant, milliseconds since the epoch." },
  end: { type: "number", description: "Where it now ends: an instant after the start." },
} as const

const logDayInput = {
  day: { type: "string", description: "The planning day of the log to draw, YYYY-MM-DD in Day's zone; today's, or a later one, draws today." },
} as const

/** Where Day's names come from: the items the publisher last wrote. Words that matched none of them are asked of the publisher through tend.requests. */
export type DayNames = { read: () => Promise<Items> }
/** The calendar Day owns (`Tend · Day`). Until the calendar slice fills it, a cut, a move or a drop is written nowhere else. An undo or a redo goes out through the same three verbs. */
export type DayCalendar = { blockCut: (block: Block) => Promise<void>; blockMoved: (block: Block) => Promise<void>; blockDropped: (block: Block) => Promise<void> }

const NO_CALENDAR: DayCalendar = { blockCut: async () => {}, blockMoved: async () => {}, blockDropped: async () => {} }

/** The evening report Wrap up triggers (B9). Until it is built none is wired, and the band does not promise one. */
export type DayReport = { isWired: boolean; evening: (day: PlanningDay) => Promise<void> }

const NO_REPORT: DayReport = { isWired: false, evening: async () => {} }

const sleepFor = (ms: number): ManagedWork<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const result = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
  })
  return { result, teardown: () => clearTimeout(timer) }
}

/** The seams a test stands in for: time, ids, published names, Workers' roster, the calendar, the evening report and timer. */
export type DaySeams = { now?: () => Instant; newId?: () => string; names?: DayNames; seats?: () => Promise<readonly Seat[]>; calendar?: DayCalendar; report?: DayReport; sleep?: (ms: number) => ManagedWork<void> }

/** The kinds Day asks the publisher; it reads no request of its own. */
const ASKS: readonly string[] = [RESOLVE_NAME, FILE_TICKET]

export const createDayContext = (profile: WorkflowProfile, settings: DaySettings, seams: DaySeams = {}) => {
  const clock = planningClockOf(settings)
  const store = createDayStore(settings.statePath)
  const now = seams.now ?? Date.now
  const newId = seams.newId ?? (() => `b-${randomUUID()}`)
  const dayId = profile.state.contextId("day")
  const backlogId = profile.state.contextId("backlog")
  const names = seams.names ?? { read: () => readItems(itemsPath(process.env, backlogId)) }
  const calendar = seams.calendar ?? NO_CALENDAR
  const report = seams.report ?? NO_REPORT
  const sleep = seams.sleep ?? sleepFor
  const evening = { time: settings.wrapUp, isReportWired: report.isWired }
  const delegated = delegations(profile.state.contextId("workers"))
  const catalog = profile.repositories.catalog
  const seats = seams.seats ?? (() => createWorkerRoster({ root: defaultRosterRoot(process.env, profile.state.namespace("workers")), catalog }).entries())
  const repositories: DayRepositories = { catalog, fallback: settings.repository === "" ? "" : managedRepositoryOf(settings.repository, "Day's repository setting", catalog) }
  let logDay: PlanningDay | "" = ""
  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = turn.then(run, run)
    turn = quietly(next)
    return next
  }
  const drawn = async (tend: Tend<DayDraw>): Promise<void> => {
    await tend.draw(dayDrawOf(await store.load(), clock, settings.hours, now(), await names.read(), repositories, evening, logDay))
  }
  /** Wrap up in its turn: the day after it saved, what it took out of the day told to the calendar, the evening report triggered, the day drawn again. */
  const wrappingUp = async (tend: Tend<DayDraw>, at: Instant): Promise<void> => {
    const wrapped = wrapUp(await store.load(), clock, await names.read(), at)
    await store.save(wrapped.state)
    for (const block of wrapped.dropped) await calendar.blockDropped(block)
    await quietly(report.evening(clock.dayOf(at)))
    await drawn(tend)
  }
  const wrapUpIfDue = (tend: Tend<DayDraw>): Promise<void> => inTurn(async () => {
    const at = now()
    if (isWrapUpDue(await store.load(), clock, settings.wrapUp, at)) await wrappingUp(tend, at)
  })
  let armedFor: Instant = 0
  /** Today's Wrap up time as an instant, waited on as managed work so the activation's end lets it go; armed once, and none once the time has passed. */
  const armWrapUp = (tend: Tend<DayDraw>): void => {
    const at = now()
    const due = clock.timerAt(clock.dayOf(at), settings.wrapUp)
    if (due <= at || due === armedFor) return
    armedFor = due
    void tend.manage(() => sleep(due - at)).then(() => quietly(wrapUpIfDue(tend)), () => undefined)
  }
  /** What Day asked the publisher, as this pass's props carry it. */
  const askedOf = (pass: RequestPass): ContextRequest[] => pass.ctx.asked.filter((request) => request.to === backlogId && ASKS.includes(request.kind))
  /* The old queue's carry-over never fails the loop: a file the daemon
     refuses stays on disk, and the refusal is said once, as it changes. */
  let carryRefusal: string | null = null
  /* Answers the pass with what it re-opened among what Day asked, so the same
     pass never asks again for a block the old queue already asked about. */
  const carryOld = async (pass: RequestPass): Promise<RequestPass> => {
    let refusal: string | null
    let carried = pass
    try {
      const done = await carryAsked(pass, legacyQueue(backlogId, legacyRequestsRoot()), ASKS, { answered: true })
      refusal = done.refusal
      carried = { ...pass, ctx: afterCarry(pass.ctx, done) }
    } catch (error) { refusal = messageOf(error) }
    if (refusal !== null && refusal !== carryRefusal) console.error(`[${dayId}] ${refusal}`)
    carryRefusal = refusal
    return carried
  }
  /** One tick's hearing: the publisher's answers make the state they made, saved, and each answered request is forgotten — but a file-ticket answer its row has not read yet, which the next press on that row reads back. Answers the requests still to open: every resolving block not asked yet. */
  const heard = (pass: RequestPass): Promise<Opening[]> => inTurn(async () => {
    const mine = askedOf(pass)
    const asked: Asked = new Map(mine.map((request) => [request.id, request.outcome]))
    const answered = mine.filter((request) => request.outcome.state !== "pending")
    const resolved = resolvedState(await store.load(), asked)
    if (answered.length === 0) return resolved.open
    const filed = filedState(resolved.state, asked, now())
    const tickets = ticketsFiledState(filed.state, asked, now())
    await store.save(tickets)
    const kept = (request: ContextRequest) => request.kind === FILE_TICKET && (
      (!filed.heard.includes(request.id) && isKeptForRow(resolved.state, request.id)) ||
      tickets.proposals.some((proposal) => request.id === `file-${proposal.id}` && proposal.ticket.filing === "suggested")
    )
    for (const request of answered) if (!kept(request)) await pass.tend.requests.forget({ id: request.id })
    return resolved.open
  })
  const ask = async (pass: RequestPass, open: readonly Opening[]): Promise<void> => {
    for (const request of open) await pass.tend.requests.open({ to: backlogId, ...request })
  }
  /** One tick's reading of Workers' answers for each block's worker: the state they made saved, each answered request forgotten, then each request Workers never got asked again — one Workers cannot take refuses its stamp. */
  const hearStarts = (pass: RequestPass) => inTurn(async () => {
    const state = await store.load()
    const items = await names.read()
    const heard = heardStarts(state, delegated.standing(pass, []), (block) => delegationOf(block, items, state.norths, repositories), now())
    if (heard.state !== state) await store.save(heard.state)
    for (const id of heard.answered) await delegated.forget(pass, id)
    for (const request of heard.again) {
      try {
        await delegated.open(pass, request.id, request.delegation)
      } catch (error) {
        await store.save(refusedAgain(await store.load(), request.id, messageOf(error), now()))
      }
    }
  })
  /** One tick's closure list: the back-burner blocks past a day, saved when the list changed. */
  const listClosures = () => inTurn(async () => {
    const state = await store.load()
    const closed = closedState(state, now())
    if (closed !== state) await store.save(closed)
  })
  /** The stamp saved first, what the press cut into the day told to the calendar, then each request opened: a request that never reaches Workers is asked again on the tick. */
  const askWorkers = async (tend: Tend<DayDraw>, ctx: ActionProps, ask: StartAsk, cut: readonly Block[] = []): Promise<Record<string, never>> => {
    await store.save(ask.state)
    for (const block of cut) await calendar.blockCut(block)
    for (const request of ask.requests) await delegated.open({ tend, ctx }, request.id, request.delegation)
    await drawn(tend)
    return {}
  }
  const startWorker = (tend: Tend<DayDraw>, ctx: ActionProps, id: string): Promise<Record<string, never>> => inTurn(async () => askWorkers(tend, ctx, askStart(await store.load(), id, await names.read(), repositories, now())))
  /** An act of Brian's over the store: the day after it saved, what it cut or took out of the day told to the calendar, the day drawn again. */
  const acting = (tend: Tend<DayDraw>, act: (state: State, at: Instant) => Done): Promise<Record<string, never>> => inTurn(async () => {
    const done = act(await store.load(), now())
    await store.save(done.state)
    for (const block of done.cut) await calendar.blockCut(block)
    for (const block of done.dropped) await calendar.blockDropped(block)
    await drawn(tend)
    return {}
  })
  const refusalOf = async (calls: readonly Outbound[]): Promise<string> => {
    try {
      for (const call of calls) await calendar[call.kind](call.block)
      return ""
    } catch (error) {
      return messageOf(error)
    }
  }
  const step = (tend: Tend<DayDraw>, direction: Direction): Promise<Record<string, never>> => inTurn(async () => {
    const state = await store.load()
    const walked = stepOf(state.undo, direction)
    if (walked === NO_STEP) return {}
    const refusal = await refusalOf(outboundOf(state.blocks, walked))
    const at = now()
    await store.save(refusal === "" ? steppedState(state, walked, at) : refusedStep(state, walked, refusal, at))
    await drawn(tend)
    return {}
  })
  return defineStation<DayDraw>({
    id: dayId,
    title: "Day",
    icon: "clock",
    settings: DAY_SETTINGS,
    machine: profile.execution.machine(false),
    loop: {
      every: "30s",
      run: async (tend, ctx) => {
        /* What Day asked on the old on-disk queue is re-opened through the
           verb, answered ones included (SDK-08 carry-over); the rest of the
           pass reads it among what Day asked. */
        const pass = await carryOld({ tend, ctx })
        const open = await heard(pass)
        await quietly(hearStarts(pass))
        await listClosures()
        await wrapUpIfDue(tend)
        armWrapUp(tend)
        await drawn(tend)
        /* Day reads no request: one addressed to it is refused, saying so. */
        await quietly(refuseUnread(pass, [], "Day"))
        await ask(pass, open)
      },
    },
    actions: {
      refresh: {
        description: "Draw the day again now.",
        input: {}, title: "Refresh day", access: "user",
        run: async (tend) => {
          await drawn(tend)
          return {}
        },
      },
      agreeNorth: {
        description: "Agree a scope's north: its one line, a new revision when it changed.",
        input: agreeNorthInput, title: "Agree the north", access: "user",
        run: (tend, input: InferActionInput<typeof agreeNorthInput>, ctx) => inTurn(async () => {
          const at = now()
          const state = await store.load()
          const agreed = agreeNorth(state.norths, { scope: input.scope, line: input.line, steer: input.steer ?? [], approver: callerOf(ctx.caller), at })
          if (agreed.approval === null) return {}
          await store.save({
            ...state,
            norths: agreed.norths,
            approvals: [...state.approvals, agreed.approval],
            log: [...state.log, lineOf(at, `north agreed · ${input.scope.name} · ${input.line}`, refersToNorth(input.scope))],
          })
          await drawn(tend)
          return { revision: agreed.approval.revision }
        }),
      },
      proposeNorth: {
        description: "Propose the north for your block's scope: one line saying what the work is for, and the ticket you suggest creating for it. Brian agrees it, edits it or dismisses it; the north is his to write.",
        input: proposeNorthInput, title: "Propose a north", access: "all",
        run: (tend, input: InferActionInput<typeof proposeNorthInput>, ctx) => inTurn(async () => {
          const state = await store.load()
          await store.save(proposedState(state, callerOf(ctx.caller), input, await seats(), await names.read(), now()))
          await drawn(tend)
          return { proposed: PROPOSED }
        }),
      },
      agreeProposal: {
        description: "Agree a north a worker proposed — its line, or Brian's edit of it — as the scope's next revision, keeping who proposed it.",
        input: agreeProposalInput, title: "Agree the proposed north", access: "user",
        run: (tend, input: InferActionInput<typeof agreeProposalInput>) => inTurn(async () => {
          const state = await store.load()
          const agreed = agreedProposalState(state, input.id, input.line ?? "", now())
          await store.save(agreed)
          await drawn(tend)
          return agreed.approvals.length === state.approvals.length ? {} : { revision: agreed.approvals.at(-1)!.revision }
        }),
      },
      dismissProposal: {
        description: "Dismiss a north a worker proposed; the scope's north stands as it was.",
        input: proposalInput, title: "Dismiss the proposed north", access: "user",
        run: (tend, input: InferActionInput<typeof proposalInput>) => acting(tend, (state, at) => withinDay(dismissedState(state, input.id, at))),
      },
      fileProposalTicket: {
        description: "File the ticket a proposal suggests: a request to the station that publishes Day's items, which files it with its own source.",
        input: proposalInput, title: "File the suggested ticket", access: "user",
        run: (tend, input: InferActionInput<typeof proposalInput>) => inTurn(async () => {
          const filed = ticketAskedState(await store.load(), input.id, now())
          await tend.requests.open({ to: backlogId, ...filed.request })
          await store.save(filed.state)
          await drawn(tend)
          return {}
        }),
      },
      cut: {
        description: "Cut a block in Brian's lane where he dropped it, named by an item he picked from what was published, or by his own words as a line of text.",
        input: cutInput, title: "Cut a block", access: "user",
        run: (tend, input: InferActionInput<typeof cutInput>) => inTurn(async () => {
          const words = readName(input.name)
          const items = await names.read()
          const name = input.item === undefined ? textNameOf(words, items.items) : pickedName(items, input.item)
          const state = await store.load()
          const block: Block = { id: newId(), name, start: input.start, end: input.end, reason: "", repository: "" }
          await store.save(cutBlock(state, block, clock, now()))
          await calendar.blockCut(block)
          await drawn(tend)
          return { id: block.id }
        }),
      },
      arrange: {
        description: "Move a block Brian carried, or one of its edges, to its two new instants.",
        input: arrangeInput, title: "Move a block", access: "user",
        run: (tend, input: InferActionInput<typeof arrangeInput>) => inTurn(async () => {
          const at = now()
          const rail = railOf(clock, clock.dayOf(at), settings.hours)
          const arranged = arrangeBlock(await store.load(), input.id, { start: input.start, end: input.end }, rail, clock, at)
          if (arranged.moved.length === 0) return {}
          await store.save(arranged.state)
          for (const block of arranged.moved) await calendar.blockMoved(block)
          await drawn(tend)
          return {}
        }),
      },
      later: {
        description: "Move a block out of today into Later: on the radar, not today.",
        input: rowInput, title: "Move a block to Later", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, (state, at) => outOfTheDay(toLater(state, input.id, at))),
      },
      park: {
        description: "Set aside the block in progress into Later, stamped with the time; on a row already in Later, stamp it parked now.",
        input: rowInput, title: "Park", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, onEither(input.id, (state, at) => parkBlock(state, input.id, clock, at), (state, at) => parkRow(state, input.id, at))),
      },
      plan: {
        description: "Plan a row of Later into today: a block with an end at the first empty time from now.",
        input: rowInput, title: "Plan into today", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, (state, at) => intoTheDay(planRow(state, input.id, railOf(clock, clock.dayOf(at), settings.hours), clock, at))),
      },
      drop: {
        description: "Drop a block from the day, or a row from Later.",
        input: rowInput, title: "Drop", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, onEither(input.id, (state, at) => dropBlock(state, input.id, at), (state, at) => dropRow(state, input.id, at))),
      },
      file: {
        description: "File an idea in Later as a ticket: a request to the station that publishes Day's items, which files it with its own source.",
        input: rowInput, title: "File as a ticket", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>) => inTurn(async () => {
          const filed = fileRow(await store.load(), input.id, now())
          await tend.requests.open({ to: backlogId, ...filed.request })
          await store.save(filed.state)
          await drawn(tend)
          return {}
        }),
      },
      attach: {
        description: "Attach a repository to a block that resolves none, so Start has one to ask Workers for; opens nothing.",
        input: attachInput, title: "Attach a repository", access: "user",
        run: (tend, input: InferActionInput<typeof attachInput>) => acting(tend, (state, at) => withinDay(attachRepository(state, input.id, input.repository, catalog, at))),
      },
      start: {
        description: "Ask Workers for a worker on a block: a durable delegate request whose goal is the block's brief. The block reads Starting… until Workers answers with the slot the worker stands in.",
        input: rowInput, title: "Start a worker", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>, ctx) => startWorker(tend, ctx, input.id),
      },
      delegate: {
        description: "Hand a block to a worker: the same ask as Start, from the block's ⋯.",
        input: rowInput, title: "Delegate to a worker", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>, ctx) => startWorker(tend, ctx, input.id),
      },
      planWithWorker: {
        description: "Plan a row of Later into today, as Plan does, and ask Workers for its worker in the same press; refused before anything is planned when the row places no worker.",
        input: rowInput, title: "Plan with a worker", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>, ctx) => inTurn(async () => {
          const at = now()
          const planned = planRow(await store.load(), input.id, railOf(clock, clock.dayOf(at), settings.hours), clock, at)
          return askWorkers(tend, ctx, askStart(planned.state, input.id, await names.read(), repositories, at), planned.cut)
        }),
      },
      backBurner: {
        description: "Set a block whose worker runs beside the plan: it leaves today's focus, keeps its worker, and stands at the foot of the workers' lane wearing back-burner.",
        input: rowInput, title: "Back-burner", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, (state, at) => withinDay(backBurner(state, input.id, at))),
      },
      bringBack: {
        description: "Bring a back-burner block back into today's plan, where it stood.",
        input: rowInput, title: "Bring back", access: "user",
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, (state, at) => withinDay(bringBack(state, input.id, at))),
      },
      wrapUp: {
        description: "Wrap up the day: what is left over — not done, not running — moves to Later, what finished is filed to the log, the evening report is triggered. Once per planning day.",
        input: {}, title: "Wrap up", access: "user",
        run: (tend) => inTurn(async () => {
          await wrappingUp(tend, now())
          return {}
        }),
      },
      skipTonight: {
        description: "Skip tonight's Wrap up run; the press still wraps up.",
        input: {}, title: "Skip tonight", access: "user",
        run: (tend) => acting(tend, (state, at) => withinDay(skipTonight(state, clock, at))),
      },
      afk: {
        description: "Flip the AFK rail on: a window opens from now, started by the press, and the log says doubled. Only Back ends it. Routes nothing and tells no worker.",
        input: {}, title: "AFK on", access: "user",
        run: (tend) => acting(tend, (state, at) => withinDay(turnAfkOn(state, clock, at))),
      },
      back: {
        description: "Back: the one way AFK turns off — the open window ends now and the log says back.",
        input: {}, title: "Back", access: "user",
        run: (tend) => acting(tend, (state, at) => withinDay(back(state, at))),
      },
      undo: {
        description: "Walk the edit history back one act: every block it touched as it stood before, told to the calendar first and landing here only once the calendar has it.",
        input: {}, title: "Undo", access: "user",
        run: (tend) => step(tend, "undo"),
      },
      showLogDay: {
        description: "Draw one planning day of the log — a day behind today, or today again. What the page shows, not an act on the day: nothing is written.",
        input: logDayInput, title: "Show a day of the log", access: "user",
        run: async (tend, input: InferActionInput<typeof logDayInput>) => {
          if (!isPlanningDay(input.day)) throw new Error(`A day of the log is a planning day, YYYY-MM-DD — got ${JSON.stringify(input.day)}.`)
          logDay = input.day
          await drawn(tend)
          return {}
        },
      },
      redo: {
        description: "Walk the edit history forward one act again, told to the calendar first like any other change.",
        input: {}, title: "Redo", access: "user",
        run: (tend) => step(tend, "redo"),
      },
    },
  })
}
