import type { Json } from "../../../protocol/src/index";
import {
  durationWords,
  isBuilding,
  isWaiting,
  MINUTE,
  nextToAsk,
  withLease,
  type Asking,
  type Lease,
  type Leases,
} from "./lease";

export const ASK_AFTER_MS = 10 * MINUTE;

export const ANSWER_WITHIN_MS = 10 * MINUTE;

export const SPARED_MS = 30 * MINUTE;

export const sparedFor = (times: number, idleLimit: number): number =>
  Math.min(idleLimit, SPARED_MS * 2 ** Math.max(0, times - 1));

export type RoomWords = {
  readonly singular: string;
  readonly releaseTool: string;
  readonly usingTool: string;
  readonly releaseForTool: string;
};

export type Step<S extends Json, C extends Json, B extends Json> =
  | { readonly kind: "wait" }
  | {
      readonly kind: "ask-holder";
      readonly holder: Lease<S, C, B>;
      readonly gardener: string | null;
    }
  | {
      readonly kind: "ask-gardener";
      readonly holder: Lease<S, C, B>;
      readonly gardener: string;
    }
  | { readonly kind: "spare"; readonly holder: Lease<S, C, B> }
  | { readonly kind: "stuck" };

const isOpen = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  one: Lease<S, C, B>,
): one is Lease<S, C, B> & { readonly asking: Asking } => {
  if (one.state.kind !== "ready" || one.asking === null) return false;
  const asker = leases[one.asking.for] ?? null;
  return asker !== null && isWaiting(asker);
};

export const stepFor = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  waiter: Lease<S, C, B>,
  now: number,
  gardenerOf: (tendy: string) => string | null,
): Step<S, C, B> => {
  const open = Object.values(leases)
    .filter((one) => isOpen(leases, one))
    .filter((one) => one.asking.who !== "person");
  const unanswered =
    open.find((one) => now - one.asking.at >= ANSWER_WITHIN_MS) ?? null;
  if (unanswered !== null) {
    const gardener =
      unanswered.asking.who === "holder" ? gardenerOf(unanswered.tendy) : null;
    return gardener === null
      ? { kind: "spare", holder: unanswered }
      : { kind: "ask-gardener", holder: unanswered, gardener };
  }
  if (open.length > 0) return { kind: "wait" };
  const others = Object.values(leases).filter(
    (one) => one.tendy !== waiter.tendy,
  );
  const askable = others.filter(
    (one) => one.state.kind === "ready" && !one.kept && one.sparedUntil <= now,
  );
  const holder = nextToAsk(askable);
  if (holder !== null)
    return { kind: "ask-holder", holder, gardener: gardenerOf(holder.tendy) };
  if (others.some(isBuilding)) return { kind: "wait" };
  return waiter.state.kind === "asked" && !waiter.state.toldStuck
    ? { kind: "stuck" }
    : { kind: "wait" };
};

export type Named = (tendy: string) => string;

const quietWords = <S extends Json, C extends Json, B extends Json>(
  words: RoomWords,
  one: Lease<S, C, B>,
  now: number,
): string =>
  `no ${words.singular} activity for ${durationWords(now - one.touchedAt)}`;

export const holderLetter = <S extends Json, C extends Json, B extends Json>(
  words: RoomWords,
  named: Named,
  waiter: Lease<S, C, B>,
  holder: Lease<S, C, B>,
  gardener: string | null,
  now: number,
  spared: number,
): string =>
  [
    `${named(waiter.tendy)} is waiting for a ${words.singular} on this machine, and none is free. Yours has had ${quietWords(words, holder, now)}.`,
    "Only give it back if you are done with it: your work comes first.",
    `If you are done with it, give it back with ${words.releaseTool}. If you still need it, say so with ${words.usingTool} naming yourself, and you are not asked again for ${durationWords(spared)}.`,
    gardener === null
      ? `If you do not answer within ${durationWords(ANSWER_WITHIN_MS)}, it is kept and you are asked again later.`
      : `If you do not answer within ${durationWords(ANSWER_WITHIN_MS)}, ${named(gardener)} is asked instead.`,
  ].join("\n\n");

export const gardenerLetter = <S extends Json, C extends Json, B extends Json>(
  words: RoomWords,
  named: Named,
  waiter: Lease<S, C, B>,
  holder: Lease<S, C, B>,
  now: number,
): string =>
  [
    `${named(waiter.tendy)} is waiting for a ${words.singular} on this machine, and none is free. ${named(holder.tendy)}, in your garden, did not answer within ${durationWords(ANSWER_WITHIN_MS)} whether it still needs its own, which has had ${quietWords(words, holder, now)}.`,
    `If ${named(holder.tendy)} is done with it, give it back for it with ${words.releaseForTool} naming ${holder.tendy}. If it still needs it, say so with ${words.usingTool} naming ${holder.tendy}.`,
    `Nothing is taken without an answer: if you do not answer within ${durationWords(ANSWER_WITHIN_MS)}, it is kept.`,
  ].join("\n\n");

export const askedOfThePerson = <
  S extends Json,
  C extends Json,
  B extends Json,
>(
  leases: Leases<S, C, B>,
  waiter: Lease<S, C, B>,
): readonly Lease<S, C, B>[] => {
  if (waiter.state.kind !== "asked" || !waiter.state.toldStuck) return [];
  return Object.values(leases)
    .filter(
      (one) =>
        isOpen(leases, one) &&
        one.asking.who === "person" &&
        one.asking.for === waiter.tendy,
    )
    .sort((left, right) => left.tendy.localeCompare(right.tendy));
};

const keptSoFarWords = <S extends Json, C extends Json, B extends Json>(
  words: RoomWords,
  named: Named,
  holder: Lease<S, C, B>,
): string => {
  if (holder.kept)
    return `You kept ${named(holder.tendy)}'s ${words.singular}.`;
  if (holder.askedTimes === 0)
    return `${named(holder.tendy)} said it still needs it.`;
  return holder.askedTimes === 1
    ? `${named(holder.tendy)} was asked once and kept it.`
    : `${named(holder.tendy)} was asked ${holder.askedTimes} times and kept it each time.`;
};

export const personQuestion = <S extends Json, C extends Json, B extends Json>(
  words: RoomWords,
  named: Named,
  waiter: Lease<S, C, B>,
  holder: Lease<S, C, B>,
): string =>
  `${named(waiter.tendy)} is waiting for a ${words.singular}, and every one on this machine is in use. Release ${named(holder.tendy)}'s? ${keptSoFarWords(words, named, holder)}`;

export const releasedWords = <S extends Json, C extends Json, B extends Json>(
  words: RoomWords,
  named: Named,
  waiter: Lease<S, C, B>,
  holder: Lease<S, C, B>,
): string =>
  `${named(holder.tendy)}'s ${words.singular} is taken down, and ${named(waiter.tendy)} gets the room`;

export const keptWords = <S extends Json, C extends Json, B extends Json>(
  named: Named,
  holder: Lease<S, C, B>,
  spared: number,
): string =>
  holder.kept
    ? `${named(holder.tendy)} keeps it`
    : `${named(holder.tendy)} keeps it, and is not asked again for ${durationWords(spared)}`;

export type Decided<S extends Json, C extends Json, B extends Json> = {
  readonly step: Step<S, C, B>;
  readonly waiter: Lease<S, C, B>;
};

const withHolder = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  holder: Lease<S, C, B>,
  change: Partial<Lease<S, C, B>>,
): Leases<S, C, B> => withLease(leases, holder.tendy, { ...holder, ...change });

export const decided =
  <S extends Json, C extends Json, B extends Json>(
    tendy: string,
    now: number,
    idle: number,
    gardenerOf: (tendy: string) => string | null,
  ) =>
  (
    leases: Leases<S, C, B>,
  ): readonly [Leases<S, C, B>, Decided<S, C, B> | null] => {
    const waiter = leases[tendy] ?? null;
    if (waiter === null || !isWaiting(waiter)) return [leases, null];
    const step = stepFor(leases, waiter, now, gardenerOf);
    const seen = { step, waiter };
    if (step.kind === "wait") return [leases, seen];
    if (step.kind === "stuck") {
      const asking: Asking = { who: "person", for: tendy, at: now };
      const held = Object.values(leases).filter(
        (one) => one.tendy !== tendy && one.state.kind === "ready",
      );
      const asked = held.reduce(
        (all, holder) => withHolder(all, holder, { asking }),
        leases,
      );
      return [
        withLease(asked, tendy, {
          ...waiter,
          state: { ...waiter.state, toldStuck: true },
        }),
        seen,
      ];
    }
    if (step.kind === "spare")
      return [
        withHolder(leases, step.holder, {
          asking: null,
          sparedUntil: now + sparedFor(step.holder.askedTimes, idle),
        }),
        seen,
      ];
    if (step.kind === "ask-gardener")
      return [
        withHolder(leases, step.holder, {
          asking: { who: "gardener", for: tendy, at: now },
        }),
        seen,
      ];
    const holder: Lease<S, C, B> = {
      ...step.holder,
      asking: { who: "holder", for: tendy, at: now },
      askedTimes: step.holder.askedTimes + 1,
    };
    return [
      withLease(withLease(leases, holder.tendy, holder), tendy, {
        ...waiter,
        state: { ...waiter.state, toldStuck: false },
      }),
      { step: { ...step, holder }, waiter },
    ];
  };
