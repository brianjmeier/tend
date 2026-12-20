import {
  ANSWER_WITHIN_MS,
  ASK_AFTER_MS,
  askedOfThePerson as askedGeneric,
  decidedRoom,
  gardenerLetter as gardenerLetterGeneric,
  holderLetter as holderLetterGeneric,
  keptWords as keptWordsGeneric,
  personQuestion as personQuestionGeneric,
  releasedWords as releasedWordsGeneric,
  SPARED_MS,
  sparedFor,
  stepFor as stepForGeneric,
  type Lease as GenericLease,
  type Leases as GenericLeases,
  type RoomStep as GenericStep,
  type RoomWords,
} from "tend";

import type { Built, Lease, Leases } from "./lease";
import type { Connect, Needs } from "./supabase";

export { ANSWER_WITHIN_MS, ASK_AFTER_MS, SPARED_MS, sparedFor };

const DATABASE_ROOM: RoomWords = {
  singular: "database",
  releaseTool: "databases.release",
  usingTool: "databases.using",
  releaseForTool: "databases.releaseFor",
};

type DbGeneric = GenericLease<Needs, Connect, Built>;
type DbGenerics = GenericLeases<Needs, Connect, Built>;

const asGeneric = (lease: Lease): DbGeneric => ({
  ...lease,
  spec: lease.needs,
});
const asGenerics = (leases: Leases): DbGenerics =>
  Object.fromEntries(Object.entries(leases).map(([k, v]) => [k, asGeneric(v)]));
const fromGeneric = ({ spec, ...rest }: DbGeneric): Lease => ({
  ...rest,
  needs: spec,
});
const fromGenerics = (leases: DbGenerics): Leases =>
  Object.fromEntries(
    Object.entries(leases).map(([k, v]) => [k, fromGeneric(v)]),
  );

export type Step =
  | { readonly kind: "wait" }
  | {
      readonly kind: "ask-holder";
      readonly holder: Lease;
      readonly gardener: string | null;
    }
  | {
      readonly kind: "ask-gardener";
      readonly holder: Lease;
      readonly gardener: string;
    }
  | { readonly kind: "spare"; readonly holder: Lease }
  | { readonly kind: "stuck" };

const fromStep = (step: GenericStep<Needs, Connect, Built>): Step => {
  if (step.kind === "wait" || step.kind === "stuck") return step;
  return { ...step, holder: fromGeneric(step.holder) } as Step;
};

export const stepFor = (
  leases: Leases,
  waiter: Lease,
  now: number,
  gardenerOf: (tendy: string) => string | null,
): Step =>
  fromStep(
    stepForGeneric(asGenerics(leases), asGeneric(waiter), now, gardenerOf),
  );

export type Named = (tendy: string) => string;

export const holderLetter = (
  named: Named,
  waiter: Lease,
  holder: Lease,
  gardener: string | null,
  now: number,
  spared: number,
): string =>
  holderLetterGeneric(
    DATABASE_ROOM,
    named,
    asGeneric(waiter),
    asGeneric(holder),
    gardener,
    now,
    spared,
  );

export const gardenerLetter = (
  named: Named,
  waiter: Lease,
  holder: Lease,
  now: number,
): string =>
  gardenerLetterGeneric(
    DATABASE_ROOM,
    named,
    asGeneric(waiter),
    asGeneric(holder),
    now,
  ).replace(
    `naming ${holder.tendy}.`,
    `naming ${holder.tendy}: its data goes with it.`,
  );

export const askedOfThePerson = (
  leases: Leases,
  waiter: Lease,
): readonly Lease[] =>
  askedGeneric(asGenerics(leases), asGeneric(waiter)).map(fromGeneric);

export const personQuestion = (
  named: Named,
  waiter: Lease,
  holder: Lease,
): string =>
  personQuestionGeneric(
    DATABASE_ROOM,
    named,
    asGeneric(waiter),
    asGeneric(holder),
  );

export const releasedWords = (
  named: Named,
  waiter: Lease,
  holder: Lease,
): string =>
  releasedWordsGeneric(
    DATABASE_ROOM,
    named,
    asGeneric(waiter),
    asGeneric(holder),
  ).replace(
    "'s database is taken down",
    "'s database and its data are taken down",
  );

export const keptWords = (
  named: Named,
  holder: Lease,
  spared: number,
): string => keptWordsGeneric(named, asGeneric(holder), spared);

export type Decided = { readonly step: Step; readonly waiter: Lease };

export const decided =
  (
    tendy: string,
    now: number,
    idle: number,
    gardenerOf: (tendy: string) => string | null,
  ) =>
  (leases: Leases): readonly [Leases, Decided | null] => {
    const [next, seen] = decidedRoom<Needs, Connect, Built>(
      tendy,
      now,
      idle,
      gardenerOf,
    )(asGenerics(leases));
    return [
      fromGenerics(next),
      seen === null
        ? null
        : { step: fromStep(seen.step), waiter: fromGeneric(seen.waiter) },
    ];
  };
