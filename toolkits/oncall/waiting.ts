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
import { AGENTS_AT_ONCE, AGENTS_UNFINISHED, nameFor } from "./responding";

const HELD = "held";

const NAMED_AT_MOST = 20;

/** An open incident that waits until an Agent stops looking at another. */
export type Held = {
  readonly incident: string;
  readonly name: string;
  readonly since: number;
};

export type Waiting = {
  readonly held: readonly Held[];
  readonly leftOut: number;
};

/** What the person was last shown to wait, on which card. */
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
    `At most ${AGENTS_AT_ONCE} Agents look at once, and at most ${AGENTS_UNFINISHED} have work left, those a spent limit holds or that wait for you included. These wait, the oldest first, and each gets an Agent as another stops, if it is still open:`,
    ...held.slice(0, NAMED_AT_MOST).map((one) => `- ${one.name}`),
    ...(held.length > NAMED_AT_MOST
      ? [`- and ${held.length - NAMED_AT_MOST} more`]
      : []),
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
    // Closed by the person already, it is gone, which is as good.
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

/** Keeps what waits now, and shows it on one card, which goes once nothing waits. */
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
