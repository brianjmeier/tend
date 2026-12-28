import {
  type Call,
  type Called,
  type Refused,
  type Waits,
} from "../../../../packages/client/src/index";
import {
  PIECE_BYTES,
  placeWordsOf,
  startingWords,
  type FileFacts,
  type KeptFile,
  type Refusal,
  type TendyId,
  type UploadId,
} from "../../../../packages/protocol/src/index";
import {
  sleep,
  type Clock,
  type Timers,
} from "../../../../packages/world/src/index";
import {
  attachFailed,
  discardFailed,
  type Holdup,
  type Picked,
} from "../composer/attachments";
import { outcomeOf } from "../outcome";
import { NO_ANSWER, patient, retryIn } from "../retry";
import { surelyNotDone } from "./outgoing";

/** What a file's first piece holds, and the most a phone's shell reads at once. */
export const SEND_PIECE_BYTES = 256 * 1024;

/** A piece answered within this lets the next be twice as large, far from the time a call is given up after. */
export const QUICK_PIECE_MS = 2_000;

export const PASSING = "unreachable";

export const WAITS_FOR_CONNECTION = "Waiting for the connection";

type Refusing = { readonly kind: "refused"; readonly refusal: Refusal };

export type Heard<A> =
  | { readonly kind: "answer"; readonly answer: A }
  /** Nothing was wrong with it: it goes again once its machine can be reached. */
  | {
      readonly kind: "passing";
      readonly holdup: Holdup;
      /** Whether Tend keeps the call and makes it itself once the link is back. */
      readonly kept: { readonly call: string; readonly machine: string } | null;
    }
  | {
      readonly kind: "refused";
      readonly why: string;
      readonly gone: boolean;
      /** Whether its machine surely did none of it. */
      readonly sure: boolean;
    };

const waitsFor = (machine: string): string =>
  `${WAITS_FOR_CONNECTION} to ${placeWordsOf(machine)}`;

export const waitsToStart = (machine: string): string =>
  `Waiting for ${placeWordsOf(machine)} to start`;

/** What holds a call up when a linked machine cannot take it yet: its link is cut, or its daemon is starting. */
const linkHoldup = ({ kind, why }: Refusal): Holdup | null => {
  if (kind.kind !== "machine") return null;
  const { id, procedure, reason } = kind.fault;
  if (reason.kind === "signedOut") return { why, words: why };
  if (reason.kind !== "refused") return { why, words: waitsFor(id) };
  return reason.why === startingWords(procedure)
    ? { why, words: waitsToStart(id) }
    : null;
};

const isRefusing = (answer: { readonly kind: string }): answer is Refusing =>
  answer.kind === "refused";

/** Waits for a call's answer, and tells one that failed for good from one that was only held up. */
export const heardOf = async <A extends { readonly kind: string }>(
  timers: Timers,
  calling: Promise<A | Refused | Waits>,
  stopped: AbortSignal | null = null,
): Promise<Heard<Exclude<A, Refusing>>> => {
  const outcome = outcomeOf<A>(
    (await patient(timers, calling, stopped)) as A | Refused | Waits,
  );
  if (outcome.kind === "waits") {
    const { why, machine, call } = outcome;
    const holdup = { why, words: waitsFor(machine) };
    return { kind: "passing", holdup, kept: { call, machine } };
  }
  if (outcome.kind === "refused") {
    const { cause, why } = outcome;
    return cause === PASSING
      ? {
          kind: "passing",
          holdup: { why, words: WAITS_FOR_CONNECTION },
          kept: null,
        }
      : { kind: "refused", why, gone: false, sure: cause === "invalid" };
  }
  const { answer } = outcome;
  if (!isRefusing(answer))
    return { kind: "answer", answer: answer as Exclude<A, Refusing> };
  const holdup = linkHoldup(answer.refusal);
  if (holdup !== null) return { kind: "passing", holdup, kept: null };
  const { kind, why } = answer.refusal;
  return {
    kind: "refused",
    why,
    gone: kind.kind === "gone",
    sure: surelyNotDone(answer.refusal),
  };
};

type Said<N extends Parameters<Call>[0]> = Promise<Called<N>>;

/** How a file's bytes reach the machine: a Tendy's own files, or a share for Home. */
export type Carrier = {
  readonly mostPiece: number;
  readonly begin: (
    upload: UploadId,
    facts: FileFacts,
  ) => Said<"files.begin" | "shares.begin">;
  readonly append: (
    upload: UploadId,
    offset: number,
    data: string,
  ) => Said<"files.append" | "shares.append">;
  readonly complete: (
    upload: UploadId,
  ) => Said<"files.complete" | "shares.complete">;
  readonly stop: (upload: UploadId) => Said<"files.stop" | "shares.stop">;
};

export const toTendy = (call: Call, tendy: TendyId): Carrier => ({
  mostPiece: PIECE_BYTES,
  begin: (upload, facts) => call("files.begin", { tendy, upload, ...facts }),
  append: (upload, offset, data) =>
    call("files.append", { tendy, upload, offset, data }),
  complete: (upload) => call("files.complete", { tendy, upload }),
  stop: (upload) => call("files.stop", { tendy, upload }),
});

export const toHome = (call: Call): Carrier => ({
  mostPiece: SEND_PIECE_BYTES,
  begin: (upload, facts) => call("shares.begin", { upload, ...facts }),
  append: (upload, offset, data) =>
    call("shares.append", { upload, offset, data }),
  complete: (upload) => call("shares.complete", { upload }),
  stop: (upload) => call("shares.stop", { upload }),
});

export type Sent = {
  readonly sent: number;
  /** Why nothing is moving right now, or null while it is. */
  readonly stalled: Holdup | null;
};

export type Carried =
  | { readonly kind: "kept"; readonly file: KeptFile }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "stopped" };

type Step =
  | Extract<Carried, { readonly kind: "kept" | "failed" }>
  | { readonly kind: "again"; readonly holdup: Holdup };

const again = (holdup: Holdup): Step => ({ kind: "again", holdup });

const UNMOVED = again({ why: NO_ANSWER, words: WAITS_FOR_CONNECTION });

const unheard = (
  heard: Exclude<Heard<never>, { readonly kind: "answer" }>,
): Step => {
  if (heard.kind === "passing") return again(heard.holdup);
  // Its machine dropped what had arrived, so it starts from what is there now.
  if (heard.gone) return again({ why: heard.why, words: WAITS_FOR_CONNECTION });
  return { kind: "failed", why: heard.why };
};

const pieceOf = async (
  picked: Picked,
  offset: number,
  most: number,
): Promise<string | null> => {
  try {
    return await picked.piece(
      offset,
      Math.min(most, picked.sizeBytes - offset),
    );
  } catch {
    return null;
  }
};

export type UploadClock = Timers & Pick<Clock, "monotonic">;

/** Takes a file to its machine from wherever it last stopped, for as long as it takes. */
export const carry = async (
  carrier: Carrier,
  clock: UploadClock,
  upload: UploadId,
  picked: Picked,
  told: (sent: Sent) => void,
  signal: AbortSignal,
): Promise<Carried> => {
  const { name, mimeType, sizeBytes } = picked;
  let sent = 0;

  const moved = (received: number): void => {
    sent = received;
    told({ sent, stalled: null });
  };

  const through = async (): Promise<Step> => {
    const begun = await heardOf(
      clock,
      carrier.begin(upload, { name, mimeType, sizeBytes }),
    );
    if (begun.kind === "refused") return { kind: "failed", why: begun.why };
    if (begun.kind === "passing") return unheard(begun);
    if (signal.aborted) return UNMOVED;
    moved(begun.answer.received);
    let most = SEND_PIECE_BYTES;
    while (sent < sizeBytes) {
      const data = await pieceOf(picked, sent, most);
      if (data === null) return { kind: "failed", why: attachFailed(name) };
      if (signal.aborted) return UNMOVED;
      const askedAt = clock.monotonic();
      const appended = await heardOf(clock, carrier.append(upload, sent, data));
      if (signal.aborted) return UNMOVED;
      if (appended.kind !== "answer") return unheard(appended);
      if (appended.answer.received <= sent) return UNMOVED;
      if (clock.monotonic() - askedAt <= QUICK_PIECE_MS)
        most = Math.min(most * 2, carrier.mostPiece);
      moved(appended.answer.received);
    }
    const done = await heardOf(clock, carrier.complete(upload));
    return done.kind === "answer"
      ? { kind: "kept", file: done.answer.file }
      : unheard(done);
  };

  for (let tries = 0; ;) {
    const before = sent;
    const step = await through();
    if (signal.aborted) return { kind: "stopped" };
    if (step.kind !== "again") return step;
    tries = sent > before ? 0 : tries;
    told({ sent, stalled: step.holdup });
    await sleep(clock, retryIn(tries), signal).catch(() => undefined);
    if (signal.aborted) return { kind: "stopped" };
    tries += 1;
  }
};

/** Tells the machine to drop what arrived of a file, again until it has heard. */
export const stopped = async (
  carrier: Carrier,
  timers: Timers,
  upload: UploadId,
  signal: AbortSignal,
): Promise<void> => {
  for (let tries = 0; !signal.aborted; tries += 1) {
    const told = await heardOf(timers, carrier.stop(upload));
    if (told.kind !== "passing") return;
    await sleep(timers, retryIn(tries), signal).catch(() => undefined);
  }
};

export const discarded = async (
  call: Call,
  tendy: TendyId,
  file: KeptFile,
): Promise<string | null> => {
  const outcome = outcomeOf(
    await call("files.discard", { tendy, file: file.id }),
  );
  if (outcome.kind === "answer" && outcome.answer.kind === "discarded")
    return null;
  return discardFailed(file.name);
};
