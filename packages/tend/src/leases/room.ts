import type { Json } from "../../../protocol/src/index";
import {
  decide,
  stepFor as leaseStep,
  type Step as LeaseStep,
} from "leasehold/managed";
import { ANSWER_WITHIN_MS } from "leasehold/policy";
import {
  durationWords,
  isWaiting,
  type Asking,
  type Lease,
  type Leases,
} from "./lease";
export {
  ASK_AFTER_MS,
  ANSWER_WITHIN_MS,
  SPARED_MS,
  sparedFor,
} from "leasehold/policy";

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

const tendStep = <S extends Json, C extends Json, B extends Json>(
  step: LeaseStep<Lease<S, C, B>>,
): Step<S, C, B> => {
  if (step.kind === "ask-supervisor")
    return {
      kind: "ask-gardener",
      holder: step.holder,
      gardener: step.supervisor,
    };
  if (step.kind === "ask-holder")
    return { kind: step.kind, holder: step.holder, gardener: step.supervisor };
  return step;
};

export const stepFor = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  waiter: Lease<S, C, B>,
  now: number,
  gardenerOf: (tendy: string) => string | null,
): Step<S, C, B> => tendStep(leaseStep(leases, waiter.tendy, now, gardenerOf));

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
    const [next, decision] = decide(leases, tendy, now, idle, gardenerOf);
    return [
      next,
      decision === null
        ? null
        : { waiter: decision.waiter, step: tendStep(decision.step) },
    ];
  };
