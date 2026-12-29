import { placeWordsOf } from "./machines";
import type { WorkState } from "./state";
import { cutStanding } from "./tendies";

const MINUTE_MS = 60_000;

const span = (ms: number): string => {
  const minutes = Math.floor(ms / MINUTE_MS);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
};

const WAITING_FOR_AN_AGENT = "waiting for an agent";

export const NEEDS_YOU = "needs you";

export const STALLED = "Stalled";

/** What a Tendy owes that stopped before it left a result. */
export const ITS_RESULT = "its result";

const missedWords = (
  state: Extract<WorkState, { readonly kind: "missed" }>,
): string =>
  `${STALLED} · owes ${state.owes}${state.owedTo === null ? "" : ` to ${state.owedTo}`} · ${state.failure}`;

export const wholeWorkWords = (state: WorkState): string => {
  switch (state.kind) {
    case "working":
      return state.silentFor === null
        ? "working"
        : `working · quiet ${span(state.silentFor)}`;
    case "missed":
      return missedWords(state);
    case "waits":
      return `waits for ${state.forStep}`;
    case "idle":
      return "idle";
    case "waitingOnYou":
    case "chooses":
      return NEEDS_YOU;
    case "held":
      return WAITING_FOR_AN_AGENT;
    case "stoppedByDaemon":
      return state.revival.kind === "refused"
        ? "not revived after a restart"
        : "interrupted by a restart";
    case "moving":
      return `moving to ${placeWordsOf(state.to)}`;
  }
};

export const workWords = (state: WorkState): string =>
  state.kind === "waits"
    ? cutStanding(wholeWorkWords(state))
    : wholeWorkWords(state);
