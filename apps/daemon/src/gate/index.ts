import {
  canonical,
  decodeWith,
  TEND_HAND,
  CheckId as CheckIdCodec,
  list,
  struct,
  text,
  TendyId as TendyIdCodec,
  ToolkitId as ToolkitIdCodec,
  union,
  type Answer,
  type At,
  type CheckId,
  type Hand,
  type Json,
  type Refusal,
  type SettingId,
  type TendyId,
  type ToolkitId,
} from "../../../../packages/protocol/src/index";
import type { TurnEvents } from "../../../../packages/programs/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  gatedWords,
  judgedAs,
  type Allowed,
  type Checked,
  type Checker,
  type Gated,
  type GatedCall,
  type RefusedBy,
  type RefusedCall,
  type Roster,
  type Stands,
  type TendyLookup,
} from "../../../../packages/tend/src/ports";
import {
  keptId,
  keptVerdicts,
  keptVerdictsCodec,
  type KeptCall,
  type KeptJudged,
  type KeptVerdictsOptions,
} from "../../../../packages/tend/src/kept-command";
import { wordsOf } from "../../../../packages/tend/src/tend";
import { nowAt, type World } from "../../../../packages/world/src/index";
import { serially, type Serial } from "../scope/serial";

export const CHECK_WAIT_MS = 45_000;
export const LATE_PASS_MS = 180_000;
export const WARN_AFTER = 3;
export const STOP_AFTER = 5;

const SAY_WHY = "say in your answer what was refused and why you needed it";
export const JOURNAL_SIZE = 500;
export const REFUSALS_KEPT = 300;

const REPEATED =
  "This exact call was already refused since the person last spoke.";
const ASKED =
  "The person did not refuse this call: they have been asked whether to let it run. Do not make it again, or a variant of it, until you are told their answer; go on with your other work meanwhile.";
const EARLIER =
  "The call was made before the person last spoke, so it does not count toward the refusals since.";
const NO_VERDICT =
  "Tend no longer keeps what Safety said of this command, so it cannot be answered from here: Refuse this ask, and the next call that needs the command asks again.";
export type Safety = "reviewing" | "yolo";

export type GateTurns = Pick<TurnEvents, "subscribe" | "stop">;

export type Judgment =
  | { readonly kind: "allowed"; readonly allowed: readonly Allowed[] }
  | {
      readonly kind: "refused";
      readonly reason: string;
      readonly by: ToolkitId | null;
    }
  | { readonly kind: "pending"; readonly check: CheckId };

export type Decided =
  | { readonly kind: "allowed"; readonly allowed: readonly Allowed[] }
  | {
      readonly kind: "refused";
      readonly reason: string;
      readonly by: ToolkitId | null;
    }
  | { readonly kind: "yolo" }
  | { readonly kind: "once" }
  | { readonly kind: "pending" }
  | {
      readonly kind: "dismissed";
      readonly reason: string;
      readonly by: ToolkitId | null;
    };

type FullCheck = {
  readonly check: CheckId;
  readonly call: GatedCall;
  readonly decided: Decided;
  readonly at: At;
};

type Allow = Extract<Decided, { kind: "allowed" | "yolo" | "once" }>;

const isAllow = (decided: Decided): decided is Allow =>
  decided.kind === "allowed" ||
  decided.kind === "yolo" ||
  decided.kind === "once";

// Only pending checks and refusals (even dismissed ones) need the original input again.
const journalEntry = (check: FullCheck) => {
  const { call, decided } = check;
  if (!isAllow(decided) || call.gated.kind === "command") return check;
  const { input: _, ...gated } = call.gated;
  return { ...check, call: { ...call, gated }, decided } as const;
};

export type Check = ReturnType<typeof journalEntry>;

const hasDecision = <K extends "pending" | "refused" | "dismissed">(
  check: Check,
  kind: K,
): check is FullCheck & { readonly decided: Extract<Decided, { kind: K }> } =>
  check.decided.kind === kind;

export type KeptRefusal = RefusedCall & { readonly check: CheckId };

const refusedBy = union<RefusedBy>({
  tendy: {},
  person: {},
  toolkit: { toolkit: ToolkitIdCodec },
});

export const keptRefusals = list<KeptRefusal>(
  struct<KeptRefusal>({
    check: CheckIdCodec,
    tendy: TendyIdCodec,
    by: refusedBy,
    call: text,
    reason: text,
    at: text,
  }),
);

export type KeptBefore = {
  readonly before: readonly KeptRefusal[];
  keep(refusals: readonly KeptRefusal[]): void;
};

export type VerdictsBefore = Pick<KeptVerdictsOptions, "before" | "keep">;

const callWords = ({ gated, madeBy }: GatedCall): string =>
  madeBy.kind === "kept"
    ? `${madeBy.label}: ${gatedWords(gated)}`
    : gatedWords(gated);

const refusalOf = (check: FullCheck): KeptRefusal | null => {
  const judged = judgedAs(check.call.caller, check.call.madeBy);
  return check.decided.kind === "refused" && judged !== null
    ? {
        check: check.check,
        tendy: judged.tendy,
        by: judged.by,
        call: callWords(check.call),
        reason: check.decided.reason,
        at: check.at,
      }
    : null;
};

const sameRefusal = (one: KeptRefusal, other: KeptRefusal | null): boolean =>
  other !== null &&
  one.tendy === other.tendy &&
  JSON.stringify(one.by) === JSON.stringify(other.by) &&
  one.call === other.call &&
  one.reason === other.reason &&
  one.at === other.at;

const refusalsAfter = (
  refusals: readonly KeptRefusal[],
  check: FullCheck,
): readonly KeptRefusal[] => {
  const refusal = refusalOf(check);
  const was = refusals.find((one) => one.check === check.check);
  if (was === undefined)
    return refusal === null
      ? refusals
      : [refusal, ...refusals].slice(0, REFUSALS_KEPT);
  if (sameRefusal(was, refusal)) return refusals;
  return refusals.flatMap((one) =>
    one.check === check.check ? (refusal ?? []) : [one],
  );
};

export const refusedSeen = (
  refusals: readonly KeptRefusal[],
  seen: Roster,
): readonly RefusedCall[] => {
  const ids = new Set(seen.entries.map((entry) => entry.id));
  return refusals.flatMap((one) =>
    ids.has(one.tendy)
      ? [
          {
            tendy: one.tendy,
            by: one.by,
            call: one.call,
            reason: one.reason,
            at: one.at,
          },
        ]
      : [],
  );
};

export type Refusing = {
  readonly remember?: false;
  readonly check: CheckId;
  readonly tendy: TendyId;
  readonly call: GatedCall;
  readonly key: string;
  readonly reason: string;
};

export type Asking = "asked" | "unasked";

export type Heard =
  | { readonly kind: "ran"; readonly tendy: TendyId; readonly gated: Gated }
  | { readonly kind: "spoke"; readonly tendy: TendyId }
  | {
      readonly kind: "allowed";
      readonly values: readonly string[];
      readonly tendy: TendyId | null;
    }
  // The value a setting holds now, by its verdict's id, where that verdict may have to end with it.
  | {
      readonly kind: "needed";
      readonly value: string;
      readonly setting: SettingId;
      readonly garden: TendyId;
    };

// The values the person refused before this daemon started, so that each refusal still ends with its value.
export const refusedValues = (kept: Json | null): readonly Heard[] => {
  const read = decodeWith(keptVerdictsCodec, kept ?? []);
  return read.kind !== "decoded"
    ? []
    : read.value.flatMap((one): Heard[] =>
        one.by === "person" && one.verdict === "refused"
          ? [
              {
                kind: "needed",
                value: keptId(one, one.line),
                setting: one.setting,
                garden: one.garden,
              },
            ]
          : [],
      );
};

export type Gate = {
  judge(call: GatedCall, signal: AbortSignal | null): Promise<Judgment>;
  kept(call: KeptCall, signal: AbortSignal): Promise<KeptJudged>;
  // The person's answer about a value. Tend's own hand only ends a refusal of theirs, once the setting holds another value.
  answerKept(value: string, allows: boolean, by: Hand): Answer;
  late(check: CheckId, signal: AbortSignal | null): Promise<Judgment | null>;
  /** A call that was allowed did not run after all, so the pass it used is there for the next one. */
  notRun(tendy: TendyId, gated: Gated): void;
  allowOnce(check: CheckId, by: Hand): Answer;
  dismiss(check: CheckId, by: Hand): Answer;
  journal(): readonly Check[];
  refusals(): readonly KeptRefusal[];
  pressed(tendy: TendyId): void;
};

type Outcome = Checked | { readonly kind: "failed"; readonly reason: string };

type Pass = {
  readonly key: string;
  readonly decided: Decided;
  readonly allowed: readonly Allowed[];
  readonly until: number | null;
  readonly from: readonly CheckId[];
};

type Deciding = {
  readonly check: CheckId;
  readonly call: GatedCall;
  readonly key: string;
  readonly stretch: number;
  readonly tendy: TendyId;
  readonly outcome: Promise<Outcome>;
  readonly entries: CheckId[];
  waiting: boolean;
  wentLate: boolean;
  lateWaiter: ((judgment: Judgment | null) => void) | null;
};

type Held = {
  stretch: number;
  refused: { readonly key: string; readonly label: string }[];
  readonly heldUntilSpoken: Set<string>;
  stopped: boolean;
  passes: Pass[];
  readonly spent: Map<string, Pass>;
  readonly standing: Map<string, readonly Allowed[]>;
  deciding: Deciding[];
  readonly serial: Serial;
};

type Waited<T> =
  { readonly kind: "got"; readonly value: T } | { readonly kind: "late" };

type Journal = {
  put(check: FullCheck): void;
  get(id: CheckId): Check | null;
  all(): readonly Check[];
};

const memJournal = (): Journal => {
  const kept: Check[] = [];
  return {
    put: (full) => {
      const check = journalEntry(full);
      const at = kept.findIndex((one) => one.check === check.check);
      if (at >= 0) {
        kept[at] = check;
        return;
      }
      kept.unshift(check);
      if (kept.length <= JOURNAL_SIZE) return;
      const oldestAllow = kept.reduce(
        (found, one, index) => (isAllow(one.decided) ? index : found),
        -1,
      );
      kept.splice(oldestAllow >= 0 ? oldestAllow : kept.length - 1, 1);
    },
    get: (id) => kept.find((one) => one.check === id) ?? null,
    all: () => [...kept],
  };
};

const keeping = (
  journal: Journal,
  kept: KeptBefore,
): Journal & { refusals(): readonly KeptRefusal[] } => {
  let refusals = kept.before;
  return {
    ...journal,
    put: (check) => {
      journal.put(check);
      const after = refusalsAfter(refusals, check);
      if (after === refusals) return;
      refusals = after;
      kept.keep(refusals);
    },
    refusals: () => refusals,
  };
};

export const keyOf = (gated: Gated): string => JSON.stringify(canonical(gated));

const onlyReads = (gated: Gated): boolean =>
  gated.kind === "tool" && gated.onlyReads;

const decidedOf = (outcome: Outcome): Decided => {
  if (outcome.kind === "allowed")
    return { kind: "allowed", allowed: outcome.allowed };
  if (outcome.kind === "refused")
    return { kind: "refused", reason: outcome.reason, by: outcome.by };
  return { kind: "refused", reason: outcome.reason, by: null };
};

const judgmentOf = (check: CheckId, decided: Decided): Judgment => {
  if (decided.kind === "allowed")
    return { kind: "allowed", allowed: decided.allowed };
  if (decided.kind === "pending") return { kind: "pending", check };
  if (decided.kind === "refused" || decided.kind === "dismissed")
    return { kind: "refused", reason: decided.reason, by: decided.by };
  return { kind: "allowed", allowed: [] };
};

export const gate = (
  checker: Checker,
  safety: (garden: TendyId) => Safety,
  tendies: TendyLookup,
  turns: GateTurns,
  world: Pick<World, "clock">,
  life: AbortSignal,
  refusing: (refused: Refusing) => Asking,
  heard: (heard: Heard) => void,
  kept: KeptBefore,
  verdicts: VerdictsBefore,
): Gate => {
  const { clock } = world;
  const held = new Map<TendyId, Held>();
  const journal = keeping(memJournal(), kept);
  const allowedOnce = new Set<CheckId>();
  let heardFailure: string | null = null;

  const heldOf = (tendy: TendyId): Held => {
    const found = held.get(tendy);
    if (found !== undefined) return found;
    const made: Held = {
      stretch: 0,
      refused: [],
      heldUntilSpoken: new Set(),
      stopped: false,
      passes: [],
      spent: new Map(),
      standing: new Map(),
      deciding: [],
      serial: serially(),
    };
    held.set(tendy, made);
    return made;
  };

  const record = (check: FullCheck): void => {
    journal.put(check);
    const who = check.call.caller.who;
    if (
      isAllow(check.decided) &&
      who.kind === "tendy" &&
      check.call.madeBy.kind !== "kept"
    )
      heard({ kind: "ran", tendy: who.tendy, gated: check.call.gated });
  };

  const put = (call: GatedCall, decided: Decided): void =>
    record({ check: call.check, call, decided, at: nowAt(clock) });

  const redecide = (ids: readonly CheckId[], decided: Decided): void =>
    ids.forEach((id) => {
      const was = journal.get(id);
      if (was !== null && hasDecision(was, "pending"))
        record({ ...was, decided });
    });

  const spoke = (tendy: TendyId): void => {
    const h = held.get(tendy);
    if (h === undefined) return;
    h.stretch += 1;
    h.refused = [];
    h.heldUntilSpoken.clear();
    h.stopped = false;
    h.passes = [];
    h.spent.clear();
    h.standing.clear();
  };

  const turnEnded = (tendy: TendyId): void => {
    const h = held.get(tendy);
    if (h !== undefined) h.stopped = false;
  };

  const hearing = async (): Promise<void> => {
    for await (const { tendy, event } of turns.subscribe(life)) {
      if (event.kind === "person-said") {
        spoke(tendy);
        if (event.how === "typed") heard({ kind: "spoke", tendy });
      }
      if (event.kind === "ended") turnEnded(tendy);
    }
  };
  void hearing().catch((error: unknown) => {
    heardFailure = wordsOf(error);
  });
  tendies.watch(({ entries }) => {
    if (held.size <= 1) {
      for (const id of held.keys())
        if (!entries.some((entry) => entry.id === id)) held.delete(id);
      return;
    }
    // Track only held Tendies and stop as soon as all are accounted for.
    const missing = new Set(held.keys());
    for (const entry of entries)
      if (missing.delete(entry.id) && missing.size === 0) return;
    for (const id of missing) held.delete(id);
  }, life);

  const until = <T>(
    work: Promise<T>,
    deadline: number,
    signal: AbortSignal | null,
  ): Promise<Waited<T>> =>
    new Promise((resolve, reject) => {
      if (signal !== null && signal.aborted) {
        reject(signal.reason);
        return;
      }
      const finish = (then: () => void): void => {
        clock.clearTimeout(timer);
        signal?.removeEventListener("abort", aborted);
        then();
      };
      const aborted = (): void => finish(() => reject(signal?.reason));
      const timer = clock.setTimeout(
        () => finish(() => resolve({ kind: "late" })),
        deadline - clock.now(),
      );
      signal?.addEventListener("abort", aborted, { once: true });
      void work.then(
        (value) => finish(() => resolve({ kind: "got", value })),
        (error: unknown) => finish(() => reject(error)),
      );
    });

  const asked = (call: GatedCall): Promise<Outcome> =>
    Promise.resolve()
      .then(() => checker.check(call))
      .catch((error: unknown): Outcome => ({
        kind: "failed",
        reason: `Nobody could judge this call, so it did not run: ${wordsOf(error)}`,
      }));

  const counted = async (
    tendy: TendyId,
    gated: Gated,
    stretch: number,
    said: string,
    stands: Stands,
    asking: Asking,
  ): Promise<string> => {
    const reason = asking === "asked" ? `${said}\n\n${ASKED}` : said;
    const h = held.get(tendy);
    if (h === undefined || h.stretch !== stretch)
      return `${reason}\n\n${EARLIER}`;
    const key = keyOf(gated);
    h.refused.push({ key, label: gatedWords(gated) });
    if (stands === "until the person speaks") h.heldUntilSpoken.add(key);
    const count = h.refused.length;
    const deaf =
      heardFailure === null
        ? ""
        : `\n\nTend stopped hearing the person's messages (${heardFailure}), so these refusals are not reset when the person speaks.`;
    return `${await footed(tendy, h, count, reason, asking)}${deaf}`;
  };

  const footed = async (
    tendy: TendyId,
    h: Held,
    count: number,
    reason: string,
    asking: Asking,
  ): Promise<string> => {
    if (count < WARN_AFTER && asking === "asked")
      return `${reason}\n\nNote: refusal ${count} since the person last spoke.`;
    if (count < WARN_AFTER)
      return `${reason}\n\nNote: refusal ${count} since the person last spoke. Do not retry this call or variants to route around the decision; other unrelated calls are still fine.`;
    if (count < STOP_AFTER)
      return `${reason}\n\nWARNING: ${count} refusals since the person last spoke. Stop attempting refused calls, and ${SAY_WHY}; ${STOP_AFTER - count} more will stop this turn.`;
    const first = !h.stopped;
    h.stopped = true;
    const failed = first
      ? await turns.stop(tendy, TEND_HAND).catch((error: unknown): Refusal => ({
          kind: { kind: "unreachable" },
          why: wordsOf(error),
        }))
      : null;
    if (failed !== null) h.stopped = false;
    const calls = h.refused.map(({ label }) => `- ${label}`).join("\n");
    const after =
      failed === null
        ? "This turn is stopped."
        : `Tend could not stop this turn (${failed.why}): stop now, and ${SAY_WHY}.`;
    return `${reason}\n\n${count} refusals since the person last spoke (limit ${STOP_AFTER}). Refused calls:\n${calls}\n\n${after}`;
  };

  const told = (call: GatedCall, tendy: TendyId, outcome: Outcome): Asking =>
    outcome.kind !== "allowed"
      ? refusing({
          check: call.check,
          tendy,
          call,
          key: keyOf(call.gated),
          reason: outcome.reason,
          ...(outcome.kind === "refused" && outcome.remember === false
            ? { remember: false as const }
            : {}),
        })
      : "unasked";

  const settle = async (
    call: GatedCall,
    tendy: TendyId,
    stretch: number,
    outcome: Outcome,
  ): Promise<Judgment> => {
    const decided = decidedOf(outcome);
    put(call, decided);
    const asking = told(call, tendy, outcome);
    const h = held.get(tendy);
    if (
      decided.kind === "allowed" &&
      onlyReads(call.gated) &&
      h !== undefined &&
      h.stretch === stretch
    )
      h.standing.set(keyOf(call.gated), decided.allowed);
    if (outcome.kind !== "refused") return judgmentOf(call.check, decided);
    return {
      kind: "refused",
      reason: await counted(
        tendy,
        call.gated,
        stretch,
        outcome.reason,
        outcome.stands,
        asking,
      ),
      by: outcome.by,
    };
  };

  const settleLate = async (d: Deciding, outcome: Outcome): Promise<void> => {
    const decided = decidedOf(outcome);
    redecide(d.entries, decided);
    const waiter = d.lateWaiter;
    d.lateWaiter = null;
    const answer = (judgment: Judgment | null): void => {
      if (waiter !== null) waiter(judgment);
    };
    if (!d.wentLate) {
      answer(null);
      return;
    }
    const h = held.get(d.tendy);
    const current = h !== undefined && h.stretch === d.stretch;
    const asking = told(d.call, d.tendy, outcome);
    if (outcome.kind === "allowed") {
      if (waiter === null && h !== undefined && current)
        h.passes.push({
          key: d.key,
          decided,
          allowed: outcome.allowed,
          until: clock.now() + LATE_PASS_MS,
          from: [d.check, ...d.entries],
        });
      answer(current ? { kind: "allowed", allowed: outcome.allowed } : null);
      return;
    }
    if (outcome.kind === "refused") {
      answer({
        kind: "refused",
        reason: await counted(
          d.tendy,
          d.call.gated,
          d.stretch,
          outcome.reason,
          outcome.stands,
          asking,
        ),
        by: outcome.by,
      });
      return;
    }
    answer(judgmentOf(d.check, decided));
  };

  const begin = (
    call: GatedCall,
    tendy: TendyId,
    key: string,
    h: Held,
  ): Deciding => {
    const d: Deciding = {
      check: call.check,
      call,
      key,
      stretch: h.stretch,
      tendy,
      outcome: asked(call),
      entries: [],
      waiting: false,
      wentLate: false,
      lateWaiter: null,
    };
    h.deciding.push(d);
    void d.outcome
      .then((outcome) => {
        const still = held.get(tendy);
        if (still !== undefined)
          still.deciding = still.deciding.filter((one) => one !== d);
        if (!d.waiting) return settleLate(d, outcome);
        return undefined;
      })
      .catch(() => undefined);
    return d;
  };

  const passed = (
    call: GatedCall,
    h: Held,
    key: string,
    taking: "every pass" | "the person's",
  ): Judgment | null => {
    const now = clock.now();
    h.passes = h.passes.filter(
      (pass) => pass.until === null || now < pass.until,
    );
    const pass = h.passes.find(
      (one) =>
        one.key === key && (taking === "every pass" || one.until === null),
    );
    h.spent.delete(key);
    if (pass === undefined) return null;
    h.passes = h.passes.filter((one) => one !== pass);
    h.spent.set(key, pass);
    put(call, pass.decided);
    return { kind: "allowed", allowed: pass.allowed };
  };

  const inTurn = async (
    call: GatedCall,
    tendy: TendyId,
    deadline: number,
    signal: AbortSignal | null,
  ): Promise<Judgment> => {
    const h = heldOf(tendy);
    const key = keyOf(call.gated);
    const pass = passed(call, h, key, "every pass");
    if (pass !== null) return pass;
    if (h.heldUntilSpoken.has(key)) {
      put(call, { kind: "refused", reason: REPEATED, by: null });
      return {
        kind: "refused",
        reason: await counted(
          tendy,
          call.gated,
          h.stretch,
          REPEATED,
          "until the person speaks",
          "unasked",
        ),
        by: null,
      };
    }
    const d =
      h.deciding.find((one) => one.key === key && one.stretch === h.stretch) ??
      begin(call, tendy, key, h);
    const pendingOn = (): void => {
      d.waiting = false;
      d.entries.push(call.check);
      put(call, { kind: "pending" });
    };
    d.waiting = true;
    const waited = await until(d.outcome, deadline, signal).catch(
      (error: unknown) => {
        pendingOn();
        throw error;
      },
    );
    if (waited.kind === "got") {
      d.waiting = false;
      redecide(d.entries, decidedOf(waited.value));
      d.lateWaiter?.(null);
      d.lateWaiter = null;
      return settle(call, tendy, d.stretch, waited.value);
    }
    pendingOn();
    d.wentLate = true;
    return { kind: "pending", check: call.check };
  };

  const direct = async (
    call: GatedCall,
    h: Held | null,
    deadline: number,
    signal: AbortSignal | null,
  ): Promise<Judgment> => {
    const key = keyOf(call.gated);
    const pass = h === null ? null : passed(call, h, key, "the person's");
    if (pass !== null) return pass;
    if (h !== null && h.heldUntilSpoken.has(key)) {
      put(call, { kind: "refused", reason: REPEATED, by: null });
      return { kind: "refused", reason: REPEATED, by: null };
    }
    const standing = h === null ? undefined : h.standing.get(key);
    if (standing !== undefined) {
      put(call, { kind: "allowed", allowed: standing });
      return { kind: "allowed", allowed: standing };
    }
    const stretch = h === null ? 0 : h.stretch;
    const outcome = asked(call);
    const leftPending = (): void => {
      put(call, { kind: "pending" });
      void outcome
        .then((late) => redecide([call.check], decidedOf(late)))
        .catch(() => undefined);
    };
    const waited = await until(outcome, deadline, signal).catch(
      (error: unknown) => {
        leftPending();
        throw error;
      },
    );
    if (waited.kind === "late") {
      leftPending();
      return { kind: "pending", check: call.check };
    }
    const decided = decidedOf(waited.value);
    put(call, decided);
    if (
      decided.kind === "allowed" &&
      onlyReads(call.gated) &&
      h !== null &&
      h.stretch === stretch
    )
      h.standing.set(key, decided.allowed);
    if (
      waited.value.kind === "refused" &&
      waited.value.stands === "until the person speaks" &&
      h !== null &&
      h.stretch === stretch
    )
      h.heldUntilSpoken.add(key);
    return judgmentOf(call.check, decided);
  };

  const queued = async (
    call: GatedCall,
    tendy: TendyId,
    deadline: number,
    signal: AbortSignal | null,
  ): Promise<Judgment> => {
    const h = heldOf(tendy);
    const before = h.serial.drain();
    const turn = Promise.withResolvers<void>();
    h.serial(() => turn.promise);
    try {
      const ready = await until(before, deadline, signal);
      if (ready.kind === "late") return { kind: "pending", check: call.check };
      return await inTurn(call, tendy, deadline, signal);
    } finally {
      turn.resolve();
    }
  };

  // A review takes its Tendy's turn at the gate, since a reviewer is handed one check at a time, and gives the turn up as late as any other call does.
  const askedInTurn = (call: GatedCall, tendy: TendyId): Promise<Outcome> =>
    new Promise((resolve, reject) => {
      heldOf(tendy)
        .serial(() => {
          const outcome = asked(call);
          resolve(outcome);
          return until(outcome, clock.now() + CHECK_WAIT_MS, null);
        })
        .catch(reject);
    });

  const commands = keptVerdicts({
    ...verdicts,
    at: () => nowAt(clock),
    review: async (call) => {
      const { who } = call.caller;
      if (
        who.kind !== "tendy" ||
        (call.madeBy.kind === "kept" && call.madeBy.rulesOnly)
      )
        return asked(call);
      const outcome = await askedInTurn(call, who.tendy);
      put(call, decidedOf(outcome));
      return outcome;
    },
    ask: (call, tendy, value, reason) =>
      !life.aborted &&
      refusing({ check: call.check, tendy, call, key: value, reason }) ===
        "asked",
    allowed: (values, tendy) => heard({ kind: "allowed", values, tendy }),
  });

  const pressedKept = async (
    call: KeptCall,
    deadline: number,
    signal: AbortSignal,
  ): Promise<KeptJudged> => {
    const judgment = await direct(call, null, deadline, signal);
    if (judgment.kind !== "refused")
      return { kind: judgment.kind === "pending" ? "pending" : "allowed" };
    const { reason } = judgment;
    return { kind: "refused", by: "safety", reason, asked: false };
  };

  const judgeKept = async (
    call: KeptCall,
    signal: AbortSignal,
  ): Promise<KeptJudged> => {
    const who = call.caller.who;
    if (
      safety(who.kind === "tendy" ? who.tendy : call.caller.garden) === "yolo"
    ) {
      if (who.kind === "tendy") put(call, { kind: "yolo" });
      return { kind: "allowed" };
    }
    const deadline = clock.now() + CHECK_WAIT_MS;
    if (who.kind === "person") return pressedKept(call, deadline, signal);
    if (who.kind === "tendy") {
      const { setting, garden } = call.madeBy;
      const value = keptId(call.madeBy, call.gated.line);
      heard({ kind: "needed", value, setting, garden });
    }
    const waited = await until(commands.judge(call), deadline, signal);
    if (waited.kind === "late") return { kind: "pending" };
    const judged = waited.value;
    if (
      who.kind === "tendy" &&
      judged.kind === "refused" &&
      judged.by === "safety"
    )
      put(call, { kind: "refused", reason: judged.reason, by: null });
    return judged;
  };

  const deciding = (check: CheckId): Deciding | null =>
    [...held.values()]
      .flatMap((h) => h.deciding)
      .find((d) => d.check === check || d.entries.includes(check)) ?? null;

  return {
    judge: async (call, signal) => {
      if (signal !== null && signal.aborted) throw signal.reason;
      const who = call.caller.who;
      if (
        safety(who.kind === "tendy" ? who.tendy : call.caller.garden) === "yolo"
      ) {
        put(call, { kind: "yolo" });
        if (who.kind === "tendy")
          held.get(who.tendy)?.spent.delete(keyOf(call.gated));
        return { kind: "allowed", allowed: [] };
      }
      const deadline = clock.now() + CHECK_WAIT_MS;
      if (who.kind !== "tendy") return direct(call, null, deadline, signal);
      if (call.madeBy.kind !== "caller")
        return direct(call, heldOf(who.tendy), deadline, signal);
      return queued(call, who.tendy, deadline, signal);
    },
    kept: (call, signal) =>
      judgeKept(call, signal).catch((error: unknown) => {
        if (signal.aborted) return { kind: "cancelled" };
        throw error;
      }),
    answerKept: (value, allows, by) => {
      if (by.kind === "tend" && !allows) {
        commands.moved(value);
        return done("moved", value);
      }
      if (by.kind !== "person")
        return refused(
          "denied",
          "Only the person allows a command a setting keeps once Safety refused it.",
        );
      return commands.answer(value, allows)
        ? done(allows ? "allowed" : "refused", value)
        : refused("gone", NO_VERDICT);
    },
    notRun: (tendy, gated) => {
      const h = held.get(tendy);
      const pass = h?.spent.get(keyOf(gated));
      if (h === undefined || pass === undefined) return;
      h.spent.delete(pass.key);
      h.passes.push(pass);
    },
    late: (check, signal) => {
      if (signal !== null && signal.aborted)
        return Promise.reject(signal.reason);
      const d = deciding(check);
      if (d === null) {
        const h = [...held.values()].find((one) =>
          one.passes.some((pass) => pass.from.includes(check)),
        );
        const pass = h?.passes.find((one) => one.from.includes(check));
        if (h === undefined || pass === undefined) return Promise.resolve(null);
        h.passes = h.passes.filter((one) => one !== pass);
        return Promise.resolve({ kind: "allowed", allowed: pass.allowed });
      }
      return new Promise((resolve, reject) => {
        const onAbort = (): void => {
          if (d.lateWaiter === finish) d.lateWaiter = null;
          reject(signal?.reason);
        };
        const finish = (value: Judgment | null): void => {
          signal?.removeEventListener("abort", onAbort);
          resolve(value);
        };
        d.lateWaiter = finish;
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    },
    allowOnce: (check, by) => {
      if (by.kind !== "person")
        return refused(
          "denied",
          "Only the person lets a refused call run once.",
        );
      const entry = journal.get(check);
      if (entry === null)
        return refused(
          { kind: "unknown", closest: [] },
          `No check ${check} is in the journal.`,
        );
      if (!hasDecision(entry, "refused") && !hasDecision(entry, "dismissed"))
        return refused("invalid", `Check ${check} was not refused.`);
      const who = entry.call.caller.who;
      if (who.kind !== "tendy")
        return refused("invalid", `Check ${check} is not a Tendy's call.`);
      if (allowedOnce.has(check))
        return refused("gone", `Check ${check} was already allowed once.`);
      allowedOnce.add(check);
      const h = heldOf(who.tendy);
      const key = keyOf(entry.call.gated);
      h.refused = h.refused.filter((one) => one.key !== key);
      h.heldUntilSpoken.delete(key);
      h.passes.push({
        key,
        decided: { kind: "once" },
        allowed: [],
        until: null,
        from: [check],
      });
      return done("allowedOnce", check);
    },
    dismiss: (check, by) => {
      if (by.kind !== "person")
        return refused("denied", "Only the person dismisses a refused call.");
      const entry = journal.get(check);
      if (entry === null)
        return refused(
          { kind: "unknown", closest: [] },
          `No check ${check} is in the journal.`,
        );
      if (!hasDecision(entry, "refused"))
        return refused("invalid", `Check ${check} is not a refused call.`);
      journal.put({
        ...entry,
        decided: {
          kind: "dismissed",
          reason: entry.decided.reason,
          by: entry.decided.by,
        },
      });
      return done("dismissed", check);
    },
    journal: () => journal.all(),
    refusals: () => journal.refusals(),
    pressed: (tendy) => spoke(tendy),
  };
};
