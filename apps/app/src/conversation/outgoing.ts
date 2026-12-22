import {
  refusal,
  type Call,
  type Refused,
} from "../../../../packages/client/src/index";
import {
  decodedOr,
  goes as goesWord,
  keptFile,
  list,
  SayId,
  struct,
  text,
  type Goes,
  type KeptFile,
  type Pointed,
  type QueuedSay,
  type Row,
  type Seen,
  type TendyId,
  type WaitingCall,
} from "../../../../packages/protocol/src/index";
import { sleep, type Timers } from "../../../../packages/world/src/index";
import {
  attachedFiles,
  keptSlots,
  readyFiles,
  slotsLanded,
  slotsRetried,
  withoutFailed,
  type Slot,
  type Uploaded,
} from "../composer/attachments";
import { readKept, writeKept } from "../composer/stash";
import { sayBeside } from "../composer/talk";
import type { Place } from "../shell/tabs";
import { outcomeOf } from "../outcome";

export const RETRY_LADDER_MS: readonly number[] = [
  1_000, 2_000, 4_000, 8_000, 15_000,
];

export const PASSING = "unreachable";

export const SAY_PATIENCE_MS = 30_000;

export const NO_ANSWER = "Tend did not answer.";

export type Travel =
  | { readonly kind: "attaching" }
  | { readonly kind: "sending" }
  | { readonly kind: "retrying"; readonly tries: number; readonly why: string }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "accepted" }
  | {
      readonly kind: "waits";
      readonly call: string;
      readonly machine: string;
      readonly seen: boolean;
    };

export type Send = {
  readonly id: SayId;
  readonly words: string;
  readonly goes: Goes;
  readonly pointed: readonly Pointed[];
  readonly seen: Seen | null;
  readonly slots: readonly Slot[];
  readonly travel: Travel;
};

export type Sends = readonly Send[];

export type Change = (sends: Sends) => Sends;

const travelling =
  (id: SayId, travel: Travel): Change =>
  (sends) =>
    sends.map((send) => (send.id === id ? { ...send, travel } : send));

export const sent =
  (
    id: SayId,
    words: string,
    goes: Goes,
    pointed: readonly Pointed[],
    seen: Seen | null,
    slots: readonly Slot[],
  ): Change =>
  (sends) => [
    ...sends.filter((send) => send.id !== id),
    {
      id,
      words,
      goes,
      pointed,
      seen,
      slots,
      travel:
        readyFiles(slots) === null
          ? { kind: "attaching" }
          : { kind: "sending" },
    },
  ];

const slotted =
  (change: (slots: readonly Slot[]) => readonly Slot[]): Change =>
  (sends) =>
    sends.map((send) =>
      send.travel.kind === "attaching"
        ? { ...send, slots: change(send.slots) }
        : send,
    );

export const landedIn = (key: string, uploaded: Uploaded): Change =>
  slotted((slots) => slotsLanded(slots, key, uploaded));

export const attachingAgain = (key: string, again: string): Change =>
  slotted((slots) => slotsRetried(slots, key, again));

export const sentWithout =
  (id: SayId): Change =>
  (sends) =>
    sends.map((send) =>
      send.id === id ? { ...send, slots: withoutFailed(send.slots) } : send,
    );

export const released = (id: SayId): Change =>
  travelling(id, { kind: "sending" });

export const ready = (
  sends: Sends,
): readonly { readonly send: Send; readonly files: readonly KeptFile[] }[] =>
  sends.flatMap((send) => {
    const files =
      send.travel.kind === "attaching" ? readyFiles(send.slots) : null;
    return files === null ? [] : [{ send, files }];
  });

export const dropped =
  (id: SayId): Change =>
  (sends) =>
    sends.filter((send) => send.id !== id);

export const holdsKey = (sends: Sends, key: string): boolean =>
  sends.some((send) => send.slots.some((slot) => slot.key === key));

export const retried =
  (id: SayId): Change =>
  (sends) =>
    sends.map((send) =>
      send.id === id && send.travel.kind === "failed"
        ? { ...send, travel: { kind: "sending" } }
        : send,
    );

export const deleted =
  (id: SayId): Change =>
  (sends) =>
    sends.filter((send) => send.id !== id || send.travel.kind !== "failed");

const linked = (send: Send, waiting: readonly WaitingCall[]): Send => {
  const travel = send.travel;
  if (travel.kind !== "waits") return send;
  const found = waiting.find((one) => one.id === travel.call);
  if (found !== undefined && found.refused !== null)
    return { ...send, travel: { kind: "failed", why: found.refused.why } };
  if (found !== undefined)
    return travel.seen ? send : { ...send, travel: { ...travel, seen: true } };
  return travel.seen ? { ...send, travel: { kind: "accepted" } } : send;
};

export const standing = (
  sends: Sends,
  rows: readonly Row[],
  queued: readonly QueuedSay[],
  waiting: readonly WaitingCall[],
): Sends => {
  const landed = new Set<SayId>([
    ...queued.map((one) => one.id),
    ...rows.flatMap((one) =>
      one.row.kind === "person" && one.row.id !== null ? [one.row.id] : [],
    ),
  ]);
  return sends.flatMap((send) =>
    landed.has(send.id) ? [] : [linked(send, waiting)],
  );
};

export const sameSends = (left: Sends, right: Sends): boolean =>
  left.length === right.length && left.every((send, at) => send === right[at]);

export type Carry = {
  readonly call: Call;
  readonly timers: Timers;
  readonly tendy: TendyId;
  readonly change: (change: Change) => void;
};

const patient = async <T>(
  timers: Timers,
  calling: Promise<T>,
): Promise<T | Refused> => {
  const patience = new AbortController();
  const late = (): Refused => refusal(PASSING, NO_ANSWER);
  const called = await Promise.race([
    calling,
    sleep(timers, SAY_PATIENCE_MS, patience.signal).then(late, late),
  ]);
  patience.abort();
  return called;
};

export const deliver = async (
  { call, timers, tendy, change }: Carry,
  {
    id,
    words,
    goes,
    pointed,
    seen,
  }: Pick<Send, "id" | "words" | "goes" | "pointed" | "seen">,
  files: readonly KeptFile[],
): Promise<void> => {
  for (let tries = 0; ; tries += 1) {
    const outcome = outcomeOf(
      await patient(
        timers,
        sayBeside(
          call,
          {
            tendy,
            words,
            id,
            goes,
            files: files.map((file) => file.id),
            pointed,
          },
          seen,
        ),
      ),
    );
    if (outcome.kind === "waits")
      return change(
        travelling(id, {
          kind: "waits",
          call: outcome.call,
          machine: outcome.machine,
          seen: false,
        }),
      );
    if (outcome.kind === "answer" && outcome.answer.kind === "refused")
      return change(
        travelling(id, { kind: "failed", why: outcome.answer.refusal.why }),
      );
    if (outcome.kind === "answer")
      return change(travelling(id, { kind: "accepted" }));
    const wait = RETRY_LADDER_MS[tries];
    if (outcome.cause !== PASSING || wait === undefined)
      return change(travelling(id, { kind: "failed", why: outcome.why }));
    change(
      travelling(id, { kind: "retrying", tries: tries + 1, why: outcome.why }),
    );
    await sleep(timers, wait, null);
  }
};

export const CLOSED_BEFORE_ANSWER = "The page closed before Tend answered.";

export const CLOSED_WHILE_ATTACHING =
  "The page closed while its file was still attaching, so only the words came back.";

type Kept = {
  readonly id: SayId;
  readonly words: string;
  readonly goes: Goes;
  readonly files: readonly KeptFile[];
  readonly why: string;
};

const keptSends = list(
  struct<Kept>({
    id: SayId,
    words: text,
    goes: goesWord,
    files: list(keptFile),
    why: text,
  }),
);

const keptOf = ({ id, words, goes, slots, travel }: Send): readonly Kept[] => {
  if (travel.kind === "accepted" || travel.kind === "waits") return [];
  if (travel.kind === "attaching")
    return [{ id, words, goes, files: [], why: CLOSED_WHILE_ATTACHING }];
  return [
    {
      id,
      words,
      goes,
      files: attachedFiles(slots),
      why: travel.kind === "failed" ? travel.why : CLOSED_BEFORE_ANSWER,
    },
  ];
};

const keptIn = (place: Place): readonly Kept[] =>
  decodedOr(keptSends, readKept(place), []);

export const keepSends = (
  place: Place,
  mine: ReadonlySet<SayId>,
  sends: Sends,
): ReadonlySet<SayId> => {
  const held = new Set([...mine, ...sends.map((send) => send.id)]);
  writeKept(place, [
    ...keptIn(place).filter((one) => !held.has(one.id)),
    ...sends.flatMap(keptOf),
  ]);
  return held;
};

export const keptSendsIn = (place: Place): Sends =>
  keptIn(place).map(({ id, words, goes, files, why }) => ({
    id,
    words,
    goes,
    pointed: [],
    seen: null,
    slots: keptSlots(files),
    travel: { kind: "failed", why },
  }));

export const broughtBack =
  (back: Sends): Change =>
  (sends) => [
    ...back.filter((one) => !sends.some((send) => send.id === one.id)),
    ...sends,
  ];
