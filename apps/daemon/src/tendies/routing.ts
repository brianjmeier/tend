import type { RoleId, TendyId, Until } from "../../../../packages/protocol/src/index"
import { CONVERSATION_HANDED, sameRoute, type Handover, type ModelRefusal, type Route, type TurnEvent, type TurnEvents } from "../../../../packages/programs/src/index"
import type { World } from "../../../../packages/world/src/index"
import { accountOf, accountShown, RETRIES_PER_TURN, sameAccount, timer, type Account, type Decision, type Models, type Placed, type RoutingEvent, type Why, type Woken } from "../models/index"
import type { RunRecord, Runs } from "../runs/index"
import type { Report } from "../scope/task"
import { HANDOFF_ASKED, NO_HANDOFF_WRITTEN } from "../turns/hand-off"
import { routeWords, type Conversations, type RouteNames, type Written } from "../turns/index"

export type RoutingOptions = {
  readonly world: Pick<World, "clock">
  readonly models: Pick<Models, "decide" | "mark" | "retry" | "moved" | "freeAt" | "refusedOn" | "answered" | "untried">
  readonly turns: TurnEvents
  readonly runs: Pick<Runs, "live">
  readonly conversations: Pick<Conversations, "of" | "warning">
  readonly roleOf: (tendy: TendyId) => RoleId | null
  readonly touched: () => void
  readonly report: Report
  readonly names: (tendy: TendyId) => RouteNames
}

export type Routing = {
  follow(signal: AbortSignal): Promise<void>
  repinned(tendy: TendyId): void
  signedIn(account: Account): void
  held(tendy: TendyId): Until | null
  owes(tendy: TendyId): boolean
  forget(tendy: TendyId): void
}

type Move = Extract<Decision, { readonly kind: "move" }>

const REFUSED: Readonly<Record<ModelRefusal["kind"], string>> = {
  spent: "is spent",
  "spend-limit": "reached its spend limit",
  "rate-limited": "is rate limited",
  overloaded: "is overloaded",
  "server-error": "answered with a server error",
  "signed-out": "is signed out",
  "content-refused": "refused the request",
}

const LAUNCH_REFUSED: ModelRefusal = { kind: "rate-limited", resets: null }

const because = (from: Route, to: Route, why: Why, names: RouteNames): string => {
  if (why.kind === "left") return `${routeWords(from, names)} ${REFUSED[why.refusal.kind]}`
  if (why.kind === "warned") return `${routeWords(from, names)} nearly reached its usage limit`
  if (why.kind === "returned") return "it goes back after the refusal"
  if (why.kind === "freed") return `${routeWords(to, names)} is free again`
  return "its pin changed"
}

const stoppedWords = (refused: number): string => `Tend stopped moving this conversation: it was refused ${refused} times this turn. Your next message is asked where it is now.`

const movedWords = (from: Route, to: Route, why: Why, names: RouteNames): string => `Tend moved this conversation from ${routeWords(from, names)} to ${routeWords(to, names)}: ${because(from, to, why, names)}.`

const IDLE: RoutingEvent = { kind: "idle" }

const DROPPED = "dropped"

const WARNED: RoutingEvent = { kind: "warned" }

export const routing = (options: RoutingOptions): Routing => {
  const { world, models, turns, runs, conversations, roleOf, touched, report, names } = options
  const pending = new Set<TendyId>()
  const refusedTurn = new Set<TendyId>()
  const handingOff = new Set<TendyId>()
  const moving = new Set<TendyId>()
  const waiting = new Map<TendyId, Move>()
  const spoke = new Set<TendyId>()
  const streaks = new Map<TendyId, number>()
  const holds = new Map<TendyId, Until>()
  const lastRefusal = new Map<TendyId, ModelRefusal>()
  let serial: Promise<void> = Promise.resolve()

  const inOrder = (work: () => Promise<void>): void => {
    serial = serial.then(work).catch((error: unknown) => report("routing a Tendy", error))
  }

  const ticking = timer(world.clock, (woken) => {
    for (const one of woken) inOrder(() => rang(one))
  })

  const standingOf = (tendy: TendyId, run: RunRecord): Placed => ({ route: run.plan.route, startedHere: sameRoute(run.plan.route, run.built.home), held: holds.has(tendy) })

  const holding = (tendy: TendyId, until: Until | null): void => {
    const was = holds.get(tendy) ?? null
    if (JSON.stringify(was) === JSON.stringify(until)) return
    if (until === null) holds.delete(tendy)
    else holds.set(tendy, until)
    touched()
  }

  const untilOf = (tendy: TendyId, on: Route, at: string | null): Until => {
    if (at !== null) return { kind: "at", at }
    return lastRefusal.get(tendy)?.kind === "signed-out" ? { kind: "signIn", account: accountShown(accountOf(on), names(tendy).program) } : { kind: "checking" }
  }

  const heldOn = (tendy: TendyId, account: Account): boolean => {
    const run = runs.live(tendy)
    return run !== null && sameAccount(accountOf(run.plan.route), account)
  }

  const owe = (tendy: TendyId): void => {
    if (pending.has(tendy)) return
    pending.add(tendy)
    touched()
  }

  const paid = (tendy: TendyId): void => {
    if (pending.delete(tendy)) touched()
  }

  const again = async (tendy: TendyId): Promise<void> => {
    holding(tendy, null)
    const asked = await conversations.of(tendy)?.again()
    paid(tendy)
    if (asked?.kind === "refused") report(`asking ${tendy}'s turn again`, asked.refusal.why)
  }

  const settle = (tendy: TendyId): void => {
    holding(tendy, null)
    paid(tendy)
    streaks.delete(tendy)
    ticking.clear(tendy, "retry")
  }

  const landed = async (tendy: TendyId, from: Route, move: Move): Promise<void> => {
    const { to, why } = move
    await models.moved(tendy, from, to, why, move.wanted)
    ticking.clear(tendy, "wake")
    await conversations.of(tendy)?.switched(from, to, [movedWords(from, to, why, names(tendy))])
    const free = why.kind === "left" ? models.freeAt(accountOf(from)) : null
    if (free !== null) ticking.at(tendy, "wake", free)
    if (pending.has(tendy)) await again(tendy)
  }

  const unmoved = async (tendy: TendyId, to: Route, why: Why): Promise<void> => {
    await models.mark(accountOf(to), LAUNCH_REFUSED)
    await route(tendy, why.kind === "left" ? { kind: "refused", refusal: why.refusal } : IDLE)
  }

  const switchTo = (tendy: TendyId, from: Route, move: Move, handover: Handover): void => {
    const { to, why } = move
    ticking.clear(tendy, "retry")
    waiting.set(tendy, move)
    void ticking
      .release(accountOf(to), async () => {
        if (waiting.get(tendy) !== move) return DROPPED
        waiting.delete(tendy)
        moving.add(tendy)
        return turns.switch(tendy, to, handover)
      })
      .then((refusal) =>
        inOrder(async () => {
          if (refusal === DROPPED) return
          moving.delete(tendy)
          if (refusal === null) await landed(tendy, from, move)
          else if (refusal.kind.kind !== "gone") await unmoved(tendy, to, why)
        }),
      )
      .catch((error: unknown) => {
        moving.delete(tendy)
        report(`moving ${tendy}`, error)
      })
  }

  const handedOver = async (tendy: TendyId, from: Route, move: Move, written: Written): Promise<void> => {
    handingOff.delete(tendy)
    if (written.kind !== "wrote") return
    if (written.words === "") await conversations.of(tendy)?.note(NO_HANDOFF_WRITTEN, null)
    switchTo(tendy, from, move, written.words === "" ? CONVERSATION_HANDED : { kind: "written", words: written.words })
  }

  const handOff = (tendy: TendyId, from: Route, move: Move): void => {
    const conversation = conversations.of(tendy)
    if (conversation === null) return
    handingOff.add(tendy)
    void conversation
      .handOffTurn(HANDOFF_ASKED)
      .then((written) => inOrder(() => handedOver(tendy, from, move, written)))
      .catch((error: unknown) => {
        handingOff.delete(tendy)
        report(`asking ${tendy} for a handoff`, error)
      })
  }

  const act = (tendy: TendyId, from: Route, decision: Decision): void => {
    waiting.delete(tendy)
    if (decision.kind === "hold") {
      holding(tendy, untilOf(tendy, from, decision.until))
      if (decision.until !== null) ticking.at(tendy, "wake", decision.until)
      return
    }
    holding(tendy, null)
    if (decision.kind === "stay") return
    if (decision.why.kind === "warned") return handOff(tendy, from, decision)
    switchTo(tendy, from, decision, CONVERSATION_HANDED)
  }

  const route = async (tendy: TendyId, event: RoutingEvent): Promise<Decision | null> => {
    const run = runs.live(tendy)
    const role = roleOf(tendy)
    if (run === null || role === null) return null
    const decision = models.decide(tendy, role, standingOf(tendy, run), event)
    if (decision.kind === "stay" && (event.kind === "wake" || event.kind === "pinned") && pending.has(tendy)) {
      await again(tendy)
      return decision
    }
    act(tendy, run.plan.route, decision)
    return decision
  }

  const refused = async (tendy: TendyId, refusal: ModelRefusal, on: Route): Promise<void> => {
    const run = runs.live(tendy)
    const role = roleOf(tendy)
    if (run === null || role === null) return
    const from = run.plan.route
    await models.mark(accountOf(on), refusal)
    refusedTurn.add(tendy)
    if (!spoke.has(tendy)) owe(tendy)
    if (moving.has(tendy)) return
    models.refusedOn(tendy, accountOf(on), refusal)
    lastRefusal.set(tendy, refusal)
    const retried = streaks.get(tendy) ?? 0
    const retry = await models.retry(tendy, refusal, retried)
    streaks.set(tendy, retried + 1)
    const decision = models.decide(tendy, role, standingOf(tendy, run), { kind: "refused", refusal })
    if (decision.kind === "move" && retried >= RETRIES_PER_TURN) {
      paid(tendy)
      act(tendy, from, { kind: "stay" })
      await conversations.of(tendy)?.note(stoppedWords(retried + 1), null)
      return
    }
    if (decision.kind === "stay" && retry.kind === "at") ticking.at(tendy, "retry", retry.at)
    if (decision.kind === "stay" && retry.kind === "never") paid(tendy)
    act(tendy, from, decision)
  }

  const said = async (tendy: TendyId): Promise<void> => {
    settle(tendy)
    spoke.add(tendy)
    const run = runs.live(tendy)
    const standing = run === null ? null : models.untried(tendy, accountOf(run.plan.route))
    if (standing === null) return
    lastRefusal.set(tendy, standing)
    await route(tendy, { kind: "refused", refusal: standing })
  }

  const heard = async (tendy: TendyId, event: TurnEvent): Promise<void> => {
    if (event.kind === "model-refused") return refused(tendy, event.refusal, event.on)
    if (event.kind === "person-said") return said(tendy)
    if (event.kind === "started") return void spoke.delete(tendy)
    if (event.kind === "stopped") return settle(tendy)
    if (event.kind !== "ended") return
    if (refusedTurn.delete(tendy) || handingOff.has(tendy)) return
    settle(tendy)
    if (event.of === "work" && event.how === "itself") await models.answered(accountOf(event.on))
    const warned = event.of === "work" && conversations.warning(tendy) !== null ? await route(tendy, WARNED) : null
    if (warned === null || warned.kind === "stay") await route(tendy, IDLE)
  }

  const rang = async (woken: Woken): Promise<void> => {
    if (woken.wake === "wake") {
      await route(woken.tendy, { kind: "wake" })
      await conversations.of(woken.tendy)?.carry()
      return
    }
    if (pending.has(woken.tendy)) await again(woken.tendy)
  }

  return {
    follow: async (signal) => {
      signal.addEventListener("abort", () => ticking.stop(), { once: true })
      for await (const { tendy, event } of turns.subscribe(signal)) inOrder(() => heard(tendy, event))
      await serial
    },
    repinned: (tendy) => inOrder(async () => void (await route(tendy, { kind: "pinned" }))),
    signedIn: (account) =>
      inOrder(async () => {
        const waiting = [...holds.keys()].filter((tendy) => heldOn(tendy, account))
        for (const tendy of waiting) {
          await route(tendy, { kind: "wake" })
          await conversations.of(tendy)?.carry()
        }
      }),
    held: (tendy) => holds.get(tendy) ?? null,
    owes: (tendy) => pending.has(tendy) || handingOff.has(tendy) || refusedTurn.has(tendy),
    forget: (tendy) => {
      pending.delete(tendy)
      refusedTurn.delete(tendy)
      handingOff.delete(tendy)
      moving.delete(tendy)
      waiting.delete(tendy)
      spoke.delete(tendy)
      holds.delete(tendy)
      lastRefusal.delete(tendy)
      streaks.delete(tendy)
      ticking.forget(tendy)
    },
  }
}
