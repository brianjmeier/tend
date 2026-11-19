import type { RoleId, TendyId } from "../../../../packages/protocol/src/index"
import { sameRoute, type ModelRefusal, type Route, type TurnEvent, type TurnEvents } from "../../../../packages/programs/src/index"
import type { World } from "../../../../packages/world/src/index"
import { accountOf, timer, type Decision, type Models, type RoutingEvent, type Why, type Woken } from "../models/index"
import type { RunRecord, Runs } from "../runs/index"
import type { Report } from "../scope/task"
import { routeWords, type Conversations } from "../turns/index"

export type RoutingOptions = {
  readonly world: Pick<World, "clock">
  readonly models: Pick<Models, "decide" | "mark" | "retry" | "moved" | "freeAt" | "refusedOn">
  readonly turns: TurnEvents
  readonly runs: Pick<Runs, "live">
  readonly conversations: Pick<Conversations, "of">
  readonly roleOf: (tendy: TendyId) => RoleId | null
  readonly report: Report
}

export type Routing = {
  follow(signal: AbortSignal): Promise<void>
  repinned(tendy: TendyId): void
  forget(tendy: TendyId): void
}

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

const because = (from: Route, to: Route, why: Why): string => {
  if (why.kind === "left") return `${routeWords(from)} ${REFUSED[why.refusal.kind]}`
  if (why.kind === "freed") return `${routeWords(to)} is free again`
  return "its pin changed"
}

const movedWords = (from: Route, to: Route, why: Why): string => `Tend moved this conversation from ${routeWords(from)} to ${routeWords(to)}: ${because(from, to, why)}.`

export const routing = (options: RoutingOptions): Routing => {
  const { world, models, turns, runs, conversations, roleOf, report } = options
  const pending = new Set<TendyId>()
  const refusedTurn = new Set<TendyId>()
  const streaks = new Map<TendyId, number>()
  let serial: Promise<void> = Promise.resolve()

  const inOrder = (work: () => Promise<void>): void => {
    serial = serial.then(work).catch((error: unknown) => report("routing a Tendy", error))
  }

  const ticking = timer(world.clock, (woken) => {
    for (const one of woken) inOrder(() => rang(one))
  })

  const standingOf = (run: RunRecord) => ({ route: run.plan.route, startedHere: sameRoute(run.plan.route, run.home) })

  const again = async (tendy: TendyId): Promise<void> => {
    pending.delete(tendy)
    const asked = await conversations.of(tendy)?.again()
    if (asked?.kind === "refused") report(`asking ${tendy}'s turn again`, asked.refusal.why)
  }

  const settle = (tendy: TendyId): void => {
    pending.delete(tendy)
    streaks.delete(tendy)
    ticking.clear(tendy, "retry")
  }

  const landed = async (tendy: TendyId, from: Route, to: Route, why: Why): Promise<void> => {
    await models.moved(tendy, from, to, why)
    ticking.clear(tendy, "wake")
    await conversations.of(tendy)?.switched(from, to, [movedWords(from, to, why)])
    const free = why.kind === "left" ? models.freeAt(accountOf(from)) : null
    if (free !== null) ticking.at(tendy, "wake", free)
    if (pending.has(tendy)) await again(tendy)
  }

  const unmoved = async (tendy: TendyId, to: Route, why: Why): Promise<void> => {
    await models.mark(accountOf(to), LAUNCH_REFUSED)
    await route(tendy, why.kind === "left" ? { kind: "refused", refusal: why.refusal } : { kind: "idle" })
  }

  const act = (tendy: TendyId, from: Route, decision: Decision): void => {
    if (decision.kind === "hold") {
      if (decision.until !== null) ticking.at(tendy, "wake", decision.until)
      return
    }
    if (decision.kind === "stay") return
    const { to, why } = decision
    ticking.clear(tendy, "retry")
    void ticking
      .release(accountOf(to), () => turns.switch(tendy, to))
      .then((refusal) => {
        if (refusal === null) inOrder(() => landed(tendy, from, to, why))
        else if (refusal.kind.kind !== "gone") inOrder(() => unmoved(tendy, to, why))
      })
      .catch((error: unknown) => report(`moving ${tendy}`, error))
  }

  const route = async (tendy: TendyId, event: RoutingEvent): Promise<void> => {
    const run = runs.live(tendy)
    const role = roleOf(tendy)
    if (run === null || role === null) return
    const decision = models.decide(tendy, role, standingOf(run), event)
    if (decision.kind === "stay" && event.kind === "wake" && pending.has(tendy)) return again(tendy)
    act(tendy, run.plan.route, decision)
  }

  const refused = async (tendy: TendyId, refusal: ModelRefusal): Promise<void> => {
    const run = runs.live(tendy)
    const role = roleOf(tendy)
    if (run === null || role === null) return
    const from = run.plan.route
    await models.mark(accountOf(from), refusal)
    models.refusedOn(tendy, accountOf(from), refusal)
    const retried = streaks.get(tendy) ?? 0
    const retry = await models.retry(tendy, refusal, retried)
    streaks.set(tendy, retried + 1)
    refusedTurn.add(tendy)
    pending.add(tendy)
    const decision = models.decide(tendy, role, standingOf(run), { kind: "refused", refusal })
    if (decision.kind === "stay" && retry.kind === "at") ticking.at(tendy, "retry", retry.at)
    if (decision.kind === "stay" && retry.kind === "never") pending.delete(tendy)
    act(tendy, from, decision)
  }

  const heard = async (tendy: TendyId, event: TurnEvent): Promise<void> => {
    if (event.kind === "model-refused") return refused(tendy, event.refusal)
    if (event.kind === "person-said" || event.kind === "stopped") return settle(tendy)
    if (event.kind !== "ended") return
    if (refusedTurn.delete(tendy)) return
    settle(tendy)
    await route(tendy, { kind: "idle" })
  }

  const rang = async (woken: Woken): Promise<void> => {
    if (woken.wake === "wake") return route(woken.tendy, { kind: "wake" })
    if (pending.has(woken.tendy)) await again(woken.tendy)
  }

  return {
    follow: async (signal) => {
      signal.addEventListener("abort", () => ticking.stop(), { once: true })
      for await (const { tendy, event } of turns.subscribe(signal)) inOrder(() => heard(tendy, event))
      await serial
    },
    repinned: (tendy) => inOrder(() => route(tendy, { kind: "pinned" })),
    forget: (tendy) => {
      pending.delete(tendy)
      refusedTurn.delete(tendy)
      streaks.delete(tendy)
      ticking.forget(tendy)
    },
  }
}
