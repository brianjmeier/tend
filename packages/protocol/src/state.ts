import { variants, type MessageOf } from "./message";
import {
  at,
  isRecord,
  keptSince,
  kindFilledSince,
  nullable,
  text,
  union,
  whole,
  type At,
  type Shaped,
} from "./decode";
import { CallId } from "./ids";
import { until, type Until } from "./landing";

export const COMPACTING = "compacting";

export const COMPACTING_IDLE = "compacting before the cache expires";

export const isCompacting = (state: WorkState): boolean =>
  state.kind === "working" &&
  (state.verb === COMPACTING || state.verb === COMPACTING_IDLE);

export type Revival =
  | { readonly kind: "untried" }
  | { readonly kind: "refused"; readonly why: string };

export const revival = union<Revival>({ untried: {}, refused: { why: text } });

export type WorkState =
  | {
      readonly kind: "working";
      readonly verb: string;
      readonly silentFor: number | null;
    }
  | {
      readonly kind: "missed";
      readonly owes: string;
      readonly owedTo: string | null;
      readonly failure: string;
      readonly at: At;
    }
  | { readonly kind: "waitingOnYou"; readonly ask: CallId; readonly since: At }
  | { readonly kind: "waits"; readonly forStep: string }
  | { readonly kind: "idle" }
  | { readonly kind: "held"; readonly until: Until }
  | { readonly kind: "stoppedByDaemon"; readonly revival: Revival }
  | { readonly kind: "moving"; readonly to: string }
  | { readonly kind: "chooses"; readonly to: string };

/** What a draft waits for: a garden that runs nothing until it is begun. Machines on other versions tell a draft by these words, so they stay as they are. */
export const TO_BEGIN = "someone to begin it";

export const isDraftState = (state: WorkState): boolean =>
  state.kind === "waits" && state.forStep === TO_BEGIN;

const workStateNow = kindFilledSince(
  "working",
  { silentFor: null },
  union<WorkState>({
    working: { verb: text, silentFor: nullable(whole) },
    missed: { owes: text, owedTo: nullable(text), failure: text, at },
    waitingOnYou: { ask: CallId, since: at },
    waits: { forStep: text },
    idle: {},
    held: { until },
    stoppedByDaemon: { revival },
    moving: { to: text },
    chooses: { to: text },
  }),
);

// Before a quiet turn read as working it read stalled: a linked machine, a kept line or an older listener may still say so.
const quietNow = (state: unknown): unknown =>
  isRecord(state) && state.kind === "stalled"
    ? { kind: "working", verb: "working", silentFor: state.silentFor }
    : state;

export const workState: Shaped<WorkState> = keptSince(
  "stalled read as working",
  workStateNow,
  (value, where, refuse) => workStateNow.decode(quietNow(value), where, refuse),
);

// Code that reads states from before a quiet turn read as working, an older phone, machine or listener, reads it stalled, as it did then.
export const beforeQuiet = (state: unknown): unknown => {
  if (!isRecord(state) || state.kind !== "working") return state;
  return typeof state.silentFor === "number"
    ? { kind: "stalled", silentFor: state.silentFor }
    : { kind: "working", verb: state.verb };
};

export const atRest = (state: WorkState): boolean =>
  state.kind === "idle" || state.kind === "missed";

// Code that reads states from before stalls had a word, an older phone or a listener kept then, read a Tendy stalled owing its result as idle.
export const beforeStalls = (state: unknown): unknown =>
  isRecord(state) && state.kind === "missed" ? { kind: "idle" } : state;

export type LinkState = MessageOf<typeof linkState>;
export const linkState = variants({
  connected: {},
  slow: {},
  devboxBusy: {},
  signedOut: {},
  updating: {},
  down: { since: at },
});

export const linkRuns = (link: LinkState): boolean =>
  link.kind === "connected" ||
  link.kind === "slow" ||
  link.kind === "devboxBusy";
