import {
  decodeWith,
  flag,
  list,
  nullable,
  struct,
  text,
  whole,
  words,
  type Tend,
} from "tend";

import type { PrFacts } from "../github/facts";
import { WHO_HAS } from "./agreement";
import { gates } from "./gates";
import type { PrRef } from "./reads";
import { keyOf } from "./record";
import type { Rulings } from "./rulings";
import { WAIT_TONES, WHOS, type WaitTone } from "./wait-tones";
import { CHECKING, READY, type Wait } from "./waits";

export type Stage = "draft" | "checks" | "reviews" | "queue";

export const STAGES: readonly Stage[] = ["draft", "checks", "reviews", "queue"];

export type Stand = {
  readonly by: string;
  readonly head: string;
  readonly branch: string;
  readonly title: string;
  readonly at: number;
  readonly stage: Stage;
  readonly short: string;
  readonly tone: WaitTone;
  readonly yours: boolean;
  readonly waits: readonly Wait[];
};

const standKey = (ref: PrRef): string => `stand:${keyOf(ref)}`;

const waitKept = struct<Wait>({
  who: words(WHOS),
  tone: words(WAIT_TONES),
  short: text,
  line: text,
  then: nullable(text),
});

const kept = nullable(
  struct<Stand>({
    by: text,
    head: text,
    branch: text,
    title: text,
    at: whole,
    stage: words(STAGES),
    short: text,
    tone: words(WAIT_TONES),
    yours: flag,
    waits: list(waitKept),
  }),
);

export const readStand = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
): Promise<Stand | null> => {
  const read = decodeWith(kept, await tend.store.get(standKey(ref)));
  return read.kind === "decoded" ? read.value : null;
};

export const markStand = async (
  tend: Tend,
  ref: PrRef,
  stand: Stand | null,
): Promise<void> => {
  if (JSON.stringify(await readStand(tend, ref)) === JSON.stringify(stand))
    return;
  await (stand === null
    ? tend.store.remove(standKey(ref))
    : tend.store.put(standKey(ref), stand));
};

// Tend's words to a tender say "you", too: those are the person's only where they wait on a press.
const isYours = (one: Wait): boolean =>
  one.who === "person" || (one.who === "you" && one.tone === "waits");

/** Who has a pull request now, as its first wait says. */
export const hasNow = ({ waits: [first] }: Stand): string => {
  if (first === undefined) return WHO_HAS.tend;
  if (isYours(first)) return WHO_HAS.person;
  return first.who === "you" || first.who === "draft"
    ? WHO_HAS.tender
    : WHO_HAS[first.who];
};

const stageOf = (
  facts: PrFacts,
  rulings: Rulings,
  waits: readonly Wait[],
  at: number,
): Stage => {
  if (facts.draft) return "draft";
  if (facts.queuePosition !== null || waits.includes(READY)) return "queue";
  return gates(facts, rulings, at).gates.some(
    (one) => !one.passes && CHECKING.has(one.gate),
  )
    ? "checks"
    : "reviews";
};

export const standOf = (
  by: string,
  at: number,
  facts: PrFacts,
  rulings: Rulings,
  waits: readonly Wait[],
): Stand | null => {
  const first = waits[0];
  if (facts.state !== "open" || first === undefined) return null;
  return {
    by,
    head: facts.head,
    branch: facts.headRef,
    title: facts.title,
    at,
    stage: stageOf(facts, rulings, waits, at),
    short: first.short,
    tone: first.tone,
    waits,
    yours: waits.some(isYours),
  };
};
