import {
  decodedOr,
  list,
  nullable,
  struct,
  text,
  valueOf,
  whole,
  type AskId,
  type Got,
  type Json,
  type Refusal,
  type Tend,
} from "tend";

import type { Incident } from "./betterstack";
import { named } from "./data";
import { nameFor, START_LIMITS } from "./responding";

const HELD = "held";

export type Held = {
  readonly incident: string;
  readonly name: string;
  readonly since: number;
};

export type Waiting = {
  readonly held: readonly Held[];
  readonly leftOut: number;
};

type Shown = Waiting & { readonly card: string | null };

const shownCodec = struct<Shown>({
  held: list(struct<Held>({ incident: text, name: text, since: whole })),
  leftOut: whole,
  card: nullable(text),
});

export const NONE_WAITS: Waiting = { held: [], leftOut: 0 };

export const shownWaiting = async (tend: Tend): Promise<Shown> =>
  decodedOr(shownCodec, await tend.store.get(HELD), {
    ...NONE_WAITS,
    card: null,
  });

export const heldFrom = (incident: Incident): Held => ({
  incident: incident.id,
  name: nameFor(incident),
  since: incident.startedAt,
});

export const isSameWaiting = (one: Waiting, other: Waiting): boolean =>
  one.leftOut === other.leftOut &&
  one.held.map((each) => each.incident).join(" ") ===
    other.held.map((each) => each.incident).join(" ");

const wordsOf = ({ held, leftOut }: Waiting): string =>
  [
    START_LIMITS,
    "Those held by a limit or waiting for you still have work left. These incidents wait, the oldest first, and each gets an Agent when there is room, if it is still open:",
    ...named(held.map((one) => one.name)),
    ...(leftOut > 0
      ? [
          `Better Stack lists ${leftOut} more that began earlier, which On-call has not read.`,
        ]
      : []),
  ].join("\n");

const cardFor = async (
  tend: Tend,
  waiting: Waiting,
): Promise<Got<string | null>> => {
  const count = waiting.held.length + waiting.leftOut;
  if (count === 0) {
    const { card } = await shownWaiting(tend);
    if (card !== null) await tend.withdraw(card as AskId, "none waits now");
    return { kind: "value", value: null };
  }
  return valueOf(
    await tend.show({
      key: "oncall waiting",
      what: `${count === 1 ? "1 incident waits" : `${count} incidents wait`} for an Agent`,
      context: wordsOf(waiting),
      at: { kind: "none" },
    }),
    "shown",
    text,
  );
};

export const showWaiting = async (
  tend: Tend,
  waiting: Waiting,
): Promise<Refusal | null> => {
  const card = await cardFor(tend, waiting);
  if (card.kind === "refused") return card.refusal;
  if (card.kind === "value")
    await tend.store.put(HELD, {
      ...waiting,
      card: card.value,
    } as unknown as Json);
  return null;
};
