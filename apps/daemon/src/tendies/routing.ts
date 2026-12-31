import {
  SWITCH_SAID,
  type RoleId,
  type SwitchWhy,
  type TendyId,
  type Until,
} from "../../../../packages/protocol/src/index";
import {
  CONVERSATION_HANDED,
  sameRoute,
  type Handover,
  type ModelRefusal,
  type Route,
  type TurnEvent,
  type TurnEvents,
} from "../../../../packages/programs/src/index";
import type { World } from "../../../../packages/world/src/index";
import {
  accountOf,
  accountShown,
  knownEnd,
  RETRIES_PER_TURN,
  timer,
  untilOf,
  type Decision,
  type Free,
  type HeldOn,
  type Models,
  type TurnLimits,
  type Placed,
  type Pinned,
  type RoutingEvent,
  type Unfree,
  type Why,
  type Woken,
} from "../models/index";
import type { AskBudget } from "../models/budget";
import { NO_PROVIDER, type Issue } from "../models/issues";
import type { RunRecord, Runs } from "../runs/index";
import type { Report } from "../scope/task";
import {
  routeWords,
  type Conversations,
  type RouteNames,
} from "../turns/index";
import { serially } from "../scope/serial";
import { RevisedSet } from "../../../../packages/tend/src/revised";

export type RoutingOptions = {
  readonly world: Pick<World, "clock">;
  readonly models: Pick<
    Models,
    | "pinned"
    | "finishTurn"
    | "decide"
    | "recovery"
    | "heldOn"
    | "mark"
    | "retry"
    | "lastRetry"
    | "moved"
    | "freeAt"
    | "refusedOn"
    | "turnLimits"
    | "providerStart"
    | "freeFrom"
  >;
  readonly turns: TurnEvents;
  readonly runs: Pick<Runs, "live">;
  readonly conversations: Pick<Conversations, "of" | "warning">;
  readonly initialIssues?: ReadonlyMap<TendyId, Issue>;
  readonly budget: AskBudget;
  readonly sleeping: (tendy: TendyId) => boolean;
  readonly onIssue?: (
    tendy: TendyId,
    why: string | null,
    budget: boolean,
  ) => void;
  readonly held: (tendy: TendyId, held: boolean) => void;
  readonly roleOf: (tendy: TendyId) => RoleId | null;
  readonly nothingFollows: (tendy: TendyId) => void;
  readonly touched: () => void;
  readonly report: Report;
  readonly names: (tendy: TendyId) => RouteNames;
};

export type Routing = {
  watch(tendy: TendyId): void;
  reconsider(tendy: TendyId): void;
  follow(signal: AbortSignal): Promise<void>;
  repinned(tendy: TendyId): void;
  released(): void;
  held(tendy: TendyId): Until | null;
  issue(tendy: TendyId): string | null;
  owes(tendy: TendyId): boolean;
  forget(tendy: TendyId): void;
};

type Move = Extract<Decision, { readonly kind: "move" }>;

const LAUNCH_REFUSED: ModelRefusal = { kind: "rate-limited", resets: null };

const SIGNED_OUT: ModelRefusal = { kind: "signed-out" };

const switchWhyOf = (why: Why): SwitchWhy =>
  why.kind === "left" ? why.refusal.kind : why.kind;

const stoppedWords = (refused: number): string =>
  `Tend stopped moving this conversation: it was refused ${refused} times this turn. Your next message is asked where it is now.`;

export const STILL_WAITS =
  "An earlier message here was refused and still waits. Tend asks it again as soon as it can.";

export const GIVEN_UP = `Tend gave up on an earlier message here: it was refused more than ${RETRIES_PER_TURN} times.`;

const movedWords = (
  from: Route,
  to: Route,
  why: Why,
  names: RouteNames,
): string =>
  SWITCH_SAID[switchWhyOf(why)]({
    from: routeWords(from, names),
    to: routeWords(to, names),
    back: routeWords(to, names),
    until: "",
  });

const unfreeWords = (why: Unfree): string => {
  if (why.kind === "elsewhere") return "does not run here";
  if (why.kind === "unserved") return "serves no model this role may use";
  if (why.kind === "unled")
    return "is free, but its map does not lead there from where this conversation is";
  if (why.until.kind === "at") return `is limited until ${why.until.at}`;
  if (why.until.kind === "signIn") return "is signed out";
  return "is limited, with no reset time given yet";
};

const askedAgainWords = (until: Free | null): string =>
  until === null
    ? "Tend asks again once one of them is signed in or answers a turn."
    : `Tend asks again at ${until.at}.`;

const heldWords = (held: readonly HeldOn[], names: RouteNames): string =>
  `${NO_PROVIDER} ${held.map((one) => `${routeWords(one.route, names)} ${unfreeWords(one.why)}`).join("; ")}.`;

const IDLE: RoutingEvent = { kind: "idle" };

const DROPPED = "dropped";

const WAKE: RoutingEvent = { kind: "wake" };

const PINNED: RoutingEvent = { kind: "pinned" };

export const routing = (options: RoutingOptions): Routing => {
  const {
    world,
    models,
    turns,
    runs,
    conversations,
    roleOf,
    nothingFollows,
    touched,
    report,
    names,
  } = options;
  const issues = new Map(options.initialIssues);
  const budgets = new Map<TendyId, (() => void) | null>();
  const awaitingBudget = (tendy: TendyId) => !!budgets.get(tendy);
  const clearBudget = (tendy: TendyId) => {
    budgets.get(tendy)?.();
    budgets.delete(tendy);
  };
  const problem = (tendy: TendyId, kind: Issue["kind"], why: string) => {
    const was = issues.get(tendy);
    if (was !== undefined && (was.kind === "program" || was.kind === kind))
      return;
    issues.set(tendy, { kind, why });
    options.onIssue?.(tendy, why, kind === "provider" && budgets.has(tendy));
    touched();
  };
  const resolved = (tendy: TendyId) => {
    if (!issues.delete(tendy)) return;
    heldSaid.delete(tendy);
    options.onIssue?.(tendy, null, false);
    touched();
  };
  const recheckProvider = (tendy: TendyId) => {
    const role = roleOf(tendy);
    if (
      role === null ||
      issues.get(tendy)?.kind !== "provider" ||
      pending.has(tendy) ||
      moving.has(tendy) ||
      waiting.has(tendy) ||
      (holds.has(tendy) && runs.live(tendy) !== null)
    )
      return;
    if (models.providerStart(tendy, role).kind === "refused") {
      const free = models.freeFrom(tendy, role);
      if (free !== null) ticking.at(tendy, "wake", free);
      return;
    }
    holding(tendy, null);
    resolved(tendy);
  };
  const limits = new Map<TendyId, TurnLimits>();
  const backups = new Set<TendyId>();
  const pending = new Set<TendyId>();
  const refusedTurn = new RevisedSet<TendyId>(touched);
  const moving = new Set<TendyId>();
  const redecide = new Set<TendyId>();
  const waiting = new Map<TendyId, Move>();
  const streaks = new Map<TendyId, number>();
  const holds = new Map<TendyId, Until>();
  const heldSaid = new Map<TendyId, string>();
  const lastRefusal = new Map<
    TendyId,
    { readonly refusal: ModelRefusal; readonly said: string | null }
  >();
  const serial = serially();

  const inOrder = (work: () => Promise<void>): void => {
    void serial(work).catch((error: unknown) =>
      report("routing a Tendy", error),
    );
  };

  const ticking = timer(world.clock, (woken) => {
    for (const one of woken) inOrder(() => rang(one));
  });

  const standingOf = (run: RunRecord): Placed => ({
    route: run.plan.route,
  });

  const holding = (tendy: TendyId, until: Until | null): void => {
    const was = holds.get(tendy) ?? null;
    if (until === null) heldSaid.delete(tendy);
    if (JSON.stringify(was) === JSON.stringify(until)) return;
    if (until === null) holds.delete(tendy);
    else holds.set(tendy, until);
    touched();
  };

  const toldWhyHeld = (
    tendy: TendyId,
    from: Route,
    until: Free | null,
  ): void => {
    const role = roleOf(tendy);
    const talk = conversations.of(tendy);
    if (role === null || talk === null) return;
    const kind = lastRefusal.get(tendy)?.refusal.kind;
    const declined = kind === "content-refused";
    const context = heldWords(models.heldOn(tendy, role, from), names(tendy));
    const budget = pending.has(tendy) && !declined ? talk.budgetRetry() : null;
    if (budget === "approved") budgets.set(tendy, null);
    if (budget === "ask" && !awaitingBudget(tendy)) {
      const cancel = options.budget(tendy, context, (resume) =>
        serial(async () => {
          if (!cancel || budgets.get(tendy) !== cancel) return false;
          budgets.set(tendy, null);
          resolved(tendy);
          if (resume) {
            await talk.keepRetry(RETRIES_PER_TURN);
            options.held(tendy, true);
            await route(tendy, WAKE);
          } else {
            await dropped(tendy);
            if (await models.finishTurn(tendy)) await route(tendy, PINNED);
            await talk.note("You chose not to retry this turn.", null);
            await talk.carry();
            nothingFollows(tendy);
          }
          return true;
        }),
      );
      budgets.set(tendy, cancel);
    }
    const words = declined
      ? "The model declined this turn and no backup model can continue."
      : context +
        " " +
        (awaitingBudget(tendy)
          ? "Choose whether to resume automatically."
          : askedAgainWords(until));
    if (heldSaid.get(tendy) === words) return;
    heldSaid.set(tendy, words);
    problem(tendy, declined ? "program" : "provider", words);
    const keep =
      budgets.get(tendy) === null
        ? talk.keepRetry(RETRIES_PER_TURN)
        : Promise.resolve();
    void keep
      .then(() => talk.note(words, null))
      .catch((error: unknown) =>
        report(`telling ${tendy} why it is held`, error),
      );
  };

  const owe = (tendy: TendyId): void => {
    if (pending.has(tendy)) return;
    pending.add(tendy);
    touched();
  };

  const paid = (tendy: TendyId): void => {
    if (pending.delete(tendy)) touched();
  };

  const again = async (tendy: TendyId): Promise<void> => {
    holding(tendy, null);
    const talk = conversations.of(tendy);
    if (await talk?.callOff(RETRIES_PER_TURN)) {
      problem(tendy, "program", GIVEN_UP);
      await talk?.note(GIVEN_UP, null);
    }
    const asked = await talk?.again();
    if (asked === null) {
      refusedTurn.delete(tendy);
      settle(tendy);
      resolved(tendy);
      return nothingFollows(tendy);
    }
    paid(tendy);
    if (asked?.kind === "refused")
      report(`asking ${tendy}'s turn again`, asked.refusal.why);
  };

  const dropped = async (tendy: TendyId): Promise<void> => {
    settle(tendy);
    await conversations.of(tendy)?.callOff(0);
  };

  const settle = (tendy: TendyId): void => {
    clearBudget(tendy);
    holding(tendy, null);
    paid(tendy);
    streaks.delete(tendy);
    ticking.clear(tendy, "retry");
  };

  const landed = async (
    tendy: TendyId,
    from: Route,
    move: Move,
    picked: Pinned | null,
  ): Promise<void> => {
    const { to, why } = move;
    if (!(await models.moved(tendy, from, to, why, picked)))
      redecide.add(tendy);
    ticking.clear(tendy, "wake");
    const last = lastRefusal.get(tendy);
    const said = why.kind === "left" ? (last?.said ?? null) : null;
    if (last !== undefined)
      lastRefusal.set(tendy, { refusal: last.refusal, said: null });
    const free =
      why.kind === "left" || why.kind === "freed"
        ? models.freeAt(accountOf(from))
        : null;
    const frees =
      why.kind === "left" &&
      free !== null &&
      Date.parse(free.at) > world.clock.now()
        ? knownEnd(free)
        : null;
    await conversations.of(tendy)?.switched({
      from,
      to,
      why: switchWhyOf(why),
      frees,
      said,
      caveats: [movedWords(from, to, why, names(tendy))],
    });
    if (pending.has(tendy) && !redecide.has(tendy)) await again(tendy);
    else recheckProvider(tendy);
    const live = runs.live(tendy);
    if (!redecide.has(tendy) && live && sameRoute(live.plan.route, to))
      await recover(tendy);
  };

  const unmoved = async (
    tendy: TendyId,
    to: Route,
    why: Why,
  ): Promise<void> => {
    await models.mark(accountOf(to), LAUNCH_REFUSED);
    if (why.kind === "freed") {
      await route(tendy, WAKE);
      await recover(tendy);
    } else
      await route(
        tendy,
        why.kind === "left" ? { kind: "refused", refusal: why.refusal } : IDLE,
      );
  };

  const redecided = async (tendy: TendyId): Promise<void> => {
    if (redecide.delete(tendy)) await route(tendy, PINNED);
  };

  const switchTo = (
    tendy: TendyId,
    from: Route,
    move: Move,
    handover: Handover,
  ): void => {
    const { to, why } = move;
    ticking.clear(tendy, "retry");
    const picked = models.pinned(tendy);
    waiting.set(tendy, move);
    void ticking
      .release(accountOf(to), async () => {
        if (waiting.get(tendy) !== move) return DROPPED;
        waiting.delete(tendy);
        const role = roleOf(tendy);
        if (!role) return DROPPED;
        const event: RoutingEvent =
          why.kind === "left"
            ? { kind: "refused", refusal: why.refusal }
            : why.kind === "pinned"
              ? PINNED
              : IDLE;
        const latest = models.decide(tendy, role, { route: from }, event);
        if (latest.kind !== "move" || !sameRoute(latest.to, to)) {
          inOrder(async () => {
            if (waiting.has(tendy) || moving.has(tendy)) return;
            await route(tendy, event);
            await recover(tendy);
          });
          return DROPPED;
        }
        moving.add(tendy);
        return turns.switch(
          tendy,
          to,
          handover,
          why.kind === "pinned" ? "afterToolCall" : "afterTurn",
        );
      })
      .then((refusal) =>
        inOrder(async () => {
          if (refusal === DROPPED) return;
          if (
            refusal !== null &&
            pending.has(tendy) &&
            runs.live(tendy) === null
          ) {
            moving.delete(tendy);
            redecide.delete(tendy);
            await dropped(tendy);
            problem(
              tendy,
              "program",
              "The program exited and the fallback could not start. " +
                refusal.why,
            );
            return;
          }
          if (refusal !== null && refusal.kind.kind === "invalid")
            return void redecide.add(tendy);
          moving.delete(tendy);
          if (refusal === null) await landed(tendy, from, move, picked);
          else if (refusal.kind.kind === "unreachable")
            await unmoved(tendy, to, why);
          await redecided(tendy);
        }),
      )
      .catch((error: unknown) => {
        moving.delete(tendy);
        redecide.delete(tendy);
        report(`moving ${tendy}`, error);
      });
  };

  const act = (tendy: TendyId, from: Route, decision: Decision): void => {
    waiting.delete(tendy);
    if (decision.kind === "hold") {
      holding(
        tendy,
        untilOf(
          decision.until,
          lastRefusal.get(tendy)?.refusal.kind === "signed-out",
          accountShown(accountOf(from), names(tendy).program),
        ),
      );
      toldWhyHeld(tendy, from, decision.until);
      if (needsChoice(tendy)) return;
      options.held(tendy, true);
      if (decision.until !== null) ticking.at(tendy, "wake", decision.until.at);
      return;
    }
    holding(tendy, null);
    options.held(tendy, false);
    if (decision.kind === "stay") return recheckProvider(tendy);
    switchTo(
      tendy,
      from,
      decision,
      decision.freshSession ? { kind: "provider" } : CONVERSATION_HANDED,
    );
  };

  const route = async (
    tendy: TendyId,
    event: RoutingEvent,
  ): Promise<Decision | null> => {
    if (
      awaitingBudget(tendy) ||
      (budgets.has(tendy) && options.sleeping(tendy))
    )
      return null;
    const run = runs.live(tendy);
    const role = roleOf(tendy);
    if (run === null || role === null) return null;
    if (moving.has(tendy)) {
      if (event.kind === "pinned") redecide.add(tendy);
      return null;
    }
    const decision = models.decide(tendy, role, standingOf(run), event);
    if (decision.kind === "stay" && pending.has(tendy)) {
      options.held(tendy, false);
      const retry =
        event.kind === "refused" && backups.has(tendy)
          ? models.lastRetry(tendy)?.decision
          : null;
      if (retry?.kind === "at" && Date.parse(retry.at) > world.clock.now()) {
        ticking.at(tendy, "retry", retry.at);
        await recover(tendy);
      } else await again(tendy);
      return decision;
    }
    act(tendy, run.plan.route, decision);
    return decision;
  };

  const recover = async (tendy: TendyId): Promise<void> => {
    if (moving.has(tendy) || waiting.has(tendy)) return;
    ticking.clear(tendy, "return");
    const run = runs.live(tendy);
    const role = roleOf(tendy);
    const recovery =
      run && role ? models.recovery(tendy, role, run.plan.route) : null;
    if (!recovery) {
      backups.delete(tendy);
      return;
    }
    backups.add(tendy);
    if (!recovery.at || holds.has(tendy)) return;
    if (Date.parse(recovery.at) > world.clock.now()) {
      ticking.at(tendy, "return", recovery.at);
    } else if (conversations.of(tendy)?.state().kind === "idle") {
      const refusal = lastRefusal.get(tendy)?.refusal;
      if (!pending.has(tendy)) await route(tendy, IDLE);
      else if (
        refusal?.kind === "overloaded" ||
        refusal?.kind === "server-error"
      )
        await route(tendy, { kind: "refused", refusal });
    }
  };
  const checkBackups = async () => {
    for (const tendy of [...backups]) await recover(tendy);
  };

  const refused = async (
    tendy: TendyId,
    refusal: ModelRefusal,
    said: string | null,
    on: Route,
  ): Promise<void> => {
    const run = runs.live(tendy);
    const role = roleOf(tendy);
    const ignored = (why: string): void =>
      report(`dropping a refusal for ${tendy}`, new Error(why));
    if (run === null || role === null) {
      await dropped(tendy);
      return ignored(run === null ? "it has no live run" : "it has no role");
    }
    const from = run.plan.route;
    await models.mark(accountOf(on), refusal);
    refusedTurn.add(tendy);
    if (moving.has(tendy) && refusal.kind === "content-refused") {
      await dropped(tendy);
      problem(
        tendy,
        "program",
        "The model declined this turn. Tend did not repeat it.",
      );
      return;
    }
    owe(tendy);
    if (moving.has(tendy))
      return ignored("a move to another provider is underway");
    models.refusedOn(tendy, accountOf(on), refusal);
    lastRefusal.set(tendy, { refusal, said });
    const retried = streaks.get(tendy) ?? 0;
    const retry = await models.retry(tendy, refusal, retried);
    streaks.set(tendy, retried + 1);
    const decision = models.decide(tendy, role, standingOf(run), {
      kind: "refused",
      refusal,
    });
    if (decision.kind === "move" && retried >= RETRIES_PER_TURN) {
      await dropped(tendy);
      act(tendy, from, { kind: "stay" });
      problem(tendy, "program", stoppedWords(retried + 1));
      await conversations.of(tendy)?.note(stoppedWords(retried + 1), null);
      return;
    }
    if (decision.kind === "stay" && retry.kind === "at")
      ticking.at(tendy, "retry", retry.at);
    if (decision.kind === "stay" && retry.kind === "never") {
      await dropped(tendy);
      problem(
        tendy,
        "program",
        "The turn could not continue (" + refusal.kind + "). " + retry.why,
      );
    }
    act(tendy, from, decision);
  };

  const heldForSignIn = async (tendy: TendyId): Promise<void> => {
    lastRefusal.set(tendy, { refusal: SIGNED_OUT, said: null });
    await route(tendy, { kind: "refused", refusal: SIGNED_OUT });
  };

  const heard = async (tendy: TendyId, event: TurnEvent): Promise<void> => {
    if (event.kind === "started") {
      limits.set(tendy, models.turnLimits());
      return;
    }
    if (event.kind === "limit-allowed") {
      if (await limits.get(tendy)?.allowed(accountOf(event.on), event)) {
        await wakeHeld();
        await checkBackups();
      }
      return;
    }
    if (event.kind === "model-refused" && event.workStarted) {
      refusedTurn.add(tendy);
      await models.mark(accountOf(event.on), event.refusal);
      if (!pending.has(tendy)) settle(tendy);
      const why =
        "The provider stopped after work began. Review the last turn before continuing. Tend did not repeat it.";
      problem(tendy, "program", why);
      await conversations.of(tendy)?.note(why, null);
      return;
    }
    if (event.kind === "model-refused")
      return refused(tendy, event.refusal, event.said, event.on);
    if (event.kind === "words-held") return heldForSignIn(tendy);
    if (event.kind === "program-exited") {
      if (!runs.live(tendy)) {
        backups.delete(tendy);
        ticking.clear(tendy, "return");
      }
      if (!pending.has(tendy) || moving.has(tendy) || waiting.has(tendy))
        return;
      if (holds.has(tendy)) resolved(tendy);
      ticking.clear(tendy, "wake");
      await dropped(tendy);
      problem(
        tendy,
        "program",
        "The program exited before the refused message could be retried.",
      );
      return;
    }
    if (event.kind === "stopped") {
      settle(tendy);
      resolved(tendy);
      if (await models.finishTurn(tendy)) await route(tendy, PINNED);
      else if (backups.has(tendy)) await recover(tendy);
      return;
    }
    if (event.kind === "person-said") {
      resolved(tendy);
      if (needsChoice(tendy)) await dropped(tendy);
      if (!pending.has(tendy)) return settle(tendy);
      holding(tendy, null);
      clearBudget(tendy);
      streaks.delete(tendy);
      return conversations.of(tendy)?.note(STILL_WAITS, null);
    }
    if (event.kind !== "ended") return;
    const turn = limits.get(tendy);
    limits.delete(tendy);
    const refusedHere = refusedTurn.delete(tendy);
    if (
      refusedHere &&
      !pending.has(tendy) &&
      !moving.has(tendy) &&
      !waiting.has(tendy) &&
      !holds.has(tendy)
    ) {
      if (
        event.of === "work" &&
        !event.goesOn &&
        (await models.finishTurn(tendy))
      )
        await route(tendy, PINNED);
      else if (backups.has(tendy)) await recover(tendy);
      return;
    }
    if (
      refusedHere &&
      (!event.programIssue ||
        moving.has(tendy) ||
        waiting.has(tendy) ||
        holds.has(tendy) ||
        !pending.has(tendy))
    )
      return;
    if (event.programIssue) problem(tendy, "program", event.programIssue);
    if (event.of === "compaction" && (pending.has(tendy) || holds.has(tendy)))
      return;
    const owed = pending.has(tendy);
    const declined = needsChoice(tendy);
    settle(tendy);
    const expired =
      event.of === "work" &&
      !event.goesOn &&
      !moving.has(tendy) &&
      !waiting.has(tendy) &&
      (await models.finishTurn(tendy));
    if (event.of === "work" && event.how === "itself") {
      resolved(tendy);
      if (await turn?.answered(accountOf(event.on))) await checkBackups();
      await wakeHeld();
      if (declined) await dropped(tendy);
      else if (owed) await again(tendy);
    } else if (owed) await dropped(tendy);
    if (expired) {
      await route(tendy, PINNED);
      return;
    }
    await route(tendy, IDLE);
  };

  const needsChoice = (tendy: TendyId) =>
    awaitingBudget(tendy) ||
    (holds.has(tendy) &&
      lastRefusal.get(tendy)?.refusal.kind === "content-refused");
  const wakeHeld = async (): Promise<void> => {
    for (const tendy of [...holds.keys()]) {
      if (needsChoice(tendy)) continue;
      await route(tendy, WAKE);
      if (!holds.has(tendy)) await conversations.of(tendy)?.carry();
    }
  };

  const rang = async (woken: Woken): Promise<void> => {
    if (needsChoice(woken.tendy)) return;
    if (woken.wake === "return") {
      await recover(woken.tendy);
      return;
    }
    if (woken.wake === "wake") {
      await route(woken.tendy, holds.has(woken.tendy) ? WAKE : IDLE);
      recheckProvider(woken.tendy);
      await conversations.of(woken.tendy)?.carry();
      return;
    }
    if (
      pending.has(woken.tendy) &&
      !moving.has(woken.tendy) &&
      !waiting.has(woken.tendy)
    )
      await again(woken.tendy);
  };

  return {
    watch: (tendy) => inOrder(() => recover(tendy)),
    reconsider: (tendy) =>
      inOrder(async () => {
        if (moving.has(tendy)) {
          redecide.add(tendy);
          return;
        }
        if (
          waiting.has(tendy) ||
          needsChoice(tendy) ||
          conversations.of(tendy)?.state().kind === "working"
        )
          return;
        const decision = await route(tendy, WAKE);
        if (decision?.kind === "stay" && !pending.has(tendy))
          await conversations.of(tendy)?.carry();
      }),
    follow: async (signal) => {
      signal.addEventListener("abort", () => ticking.stop(), { once: true });
      for await (const { tendy, event } of turns.subscribe(signal))
        inOrder(() => heard(tendy, event));
      await serial.drain();
    },
    repinned: (tendy) =>
      inOrder(async () => {
        if (awaitingBudget(tendy)) return;
        resolved(tendy);
        lastRefusal.delete(tendy);
        const decision = await route(tendy, PINNED);
        if (decision?.kind === "stay") await recover(tendy);
      }),
    released: () =>
      inOrder(async () => {
        await wakeHeld();
        await checkBackups();
        for (const tendy of [...issues.keys()]) recheckProvider(tendy);
      }),
    held: (tendy) => holds.get(tendy) ?? null,
    issue: (tendy) => issues.get(tendy)?.why ?? null,
    owes: (tendy) => pending.has(tendy) || refusedTurn.has(tendy),
    forget: (tendy) => {
      clearBudget(tendy);
      limits.delete(tendy);
      backups.delete(tendy);
      issues.delete(tendy);
      pending.delete(tendy);
      refusedTurn.delete(tendy);
      moving.delete(tendy);
      redecide.delete(tendy);
      waiting.delete(tendy);
      holds.delete(tendy);
      heldSaid.delete(tendy);
      lastRefusal.delete(tendy);
      streaks.delete(tendy);
      ticking.forget(tendy);
    },
  };
};
