import {
  answersOf,
  type Call,
  type CallId,
  type TendyId,
} from "../../protocol/src/index";
import type { Caller } from "./ports";

export type OpenAsk = { readonly key: string; readonly ask: CallId };

export type OpenAsksRead =
  | { readonly kind: "asks"; readonly asks: readonly OpenAsk[] }
  | { readonly kind: "refused"; readonly why: string };

export const OPEN_ASKS_OF_ITS_TENDY =
  "open asks are read by a Tendy, of its own, or by a toolkit's own code, of its garden's Tendy: the person and a supervisor read none";

const readerOf = (caller: Caller): TendyId | null => {
  if (caller.kind === "tendy") return caller.who.tendy;
  if (caller.kind === "toolkit") return caller.garden;
  return null;
};

const isOpenOf =
  (tendy: TendyId) =>
  (ask: Call): ask is Call & { readonly key: string } =>
    ask.from === tendy &&
    ask.askedBy === "tendy" &&
    ask.key !== null &&
    answersOf(ask.wants) !== null;

export const openAsksOf = (
  caller: Caller,
  open: readonly Call[],
): OpenAsksRead => {
  const tendy = readerOf(caller);
  if (tendy === null) return { kind: "refused", why: OPEN_ASKS_OF_ITS_TENDY };
  return {
    kind: "asks",
    asks: open
      .filter(isOpenOf(tendy))
      .map((ask) => ({ key: ask.key, ask: ask.id })),
  };
};

export const ASKS_OPEN_READ_BY_A_TOOLKIT =
  "the open questions a toolkit's trouble raised are read by that toolkit's own code: a Tendy reads its own with openAsks";

export type TroubleOpen = {
  readonly key: string;
  readonly ask: CallId;
  readonly from: TendyId;
};

export type TroublesOpenRead =
  | { readonly kind: "asks"; readonly asks: readonly TroubleOpen[] }
  | { readonly kind: "refused"; readonly why: string };

export const troublesOpen = (open: readonly Call[]): TroublesOpenRead => ({
  kind: "asks",
  asks: open
    .filter((ask): ask is Call & { readonly key: string } => ask.key !== null)
    .map((ask) => ({ key: ask.key, ask: ask.id, from: ask.from })),
});
