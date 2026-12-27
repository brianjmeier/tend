import {
  decodeWith,
  factsOf,
  flag,
  goes as goesWord,
  isRecord,
  keptFile,
  list,
  nullable,
  pointed as pointedCard,
  SayId,
  struct,
  text,
  UploadId,
  whole,
  words,
  type FileFacts,
  type Goes,
  type KeptFile,
  type Pointed,
  type QueuedSay,
  type Refusal,
  type Row,
  type WaitingCall,
} from "../../../../packages/protocol/src/index";
import {
  attaching,
  failureWords,
  keptSlots,
  readyFiles,
  slotName,
  withoutFailed,
  type Holdup,
  type Picked,
  type Slot,
} from "../composer/attachments";
import { readKept, writeKept } from "../composer/stash";
import type { Place } from "../shell/tabs";

export type Travel =
  /** Waits here for its own files, or for what was sent before it. */
  | { readonly kind: "held" }
  | { readonly kind: "paused" }
  | { readonly kind: "sending" }
  | { readonly kind: "retrying"; readonly holdup: Holdup }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "accepted" }
  | {
      readonly kind: "waits";
      readonly call: string;
      readonly machine: string;
      readonly seen: boolean;
      readonly earlier: boolean;
    };

/** Said to a Tendy in its conversation, or shared with Home from another app. */
export type Way = "talk" | "share";

export type Send = {
  readonly id: SayId;
  readonly way: Way;
  readonly words: string;
  readonly goes: Goes;
  readonly pointed: readonly Pointed[];
  readonly sight: number | null;
  readonly slots: readonly Slot[];
  /** Whether the person let it go before what was sent earlier. */
  readonly first: boolean;
  /** Whether its machine may have it already. */
  readonly handed: boolean;
  readonly travel: Travel;
};

export type Outgoing = Omit<Send, "first" | "handed" | "travel">;

export type Sends = readonly Send[];

export type Change = (sends: Sends) => Sends;

export const changed =
  (id: SayId, change: Partial<Send>): Change =>
  (sends) =>
    sends.map((send) => (send.id === id ? { ...send, ...change } : send));

export const travelling = (id: SayId, travel: Travel): Change =>
  changed(id, { travel });

export const dropped =
  (id: SayId): Change =>
  (sends) =>
    sends.filter((send) => send.id !== id);

export const added =
  (send: Outgoing): Change =>
  (sends) => [
    ...dropped(send.id)(sends),
    { ...send, first: false, handed: false, travel: { kind: "held" } },
  ];

export const without =
  (id: SayId): Change =>
  (sends) =>
    sends.map((send) =>
      send.id === id ? { ...send, slots: withoutFailed(send.slots) } : send,
    );

export const slotted =
  (slot: Slot): Change =>
  (sends) =>
    sends.some((send) => send.slots.some((one) => one.key === slot.key))
      ? sends.map((send) => ({
          ...send,
          slots: send.slots.map((one) => (one.key === slot.key ? slot : one)),
        }))
      : sends;

const holdsUp = ({ travel, slots }: Send): boolean => {
  if (travel.kind === "retrying" || travel.kind === "paused") return true;
  if (travel.kind === "sending") return slots.length > 0;
  return (
    travel.kind === "held" && slots.every((slot) => slot.kind !== "failed")
  );
};

/** What was sent earlier and has to arrive before this one, if anything. */
export const aheadOf = (sends: Sends, id: SayId): Send | null => {
  const at = sends.findIndex((send) => send.id === id);
  if (at < 0 || sends[at]!.first) return null;
  return sends.slice(0, at).find(holdsUp) ?? null;
};

/** Whether taking it back is sure not to leave it with its machine as well. A share goes under its own id, so its machine takes it once. */
export const canTakeBack = ({ handed, way, travel }: Send): boolean =>
  !handed || (way === "share" && travel.kind === "failed");

export const EARLIER_MESSAGE = "your earlier message";

export const nameOfAhead = (send: Send): string => {
  const slot =
    send.slots.find((one) => one.kind !== "attached") ?? send.slots[0];
  return slot === undefined ? EARLIER_MESSAGE : slotName(slot);
};

export const readyIn = (sends: Sends): Send | null =>
  sends.find(
    (send) =>
      send.travel.kind === "held" &&
      readyFiles(send.slots) !== null &&
      aheadOf(sends, send.id) === null,
  ) ?? null;

// A daemon can lose a program's handoff receipt, and a linked machine can
// fail after accepting the request. Neither lets us promise safe withdrawal.
export const surelyNotDone = ({ kind }: Refusal): boolean =>
  kind.kind !== "machine" && kind.kind !== "unreachable";

export const STOPPED_HERE = "You stopped it on this phone.";

/** What is on its way, as the phone's notification says it. */
export type Going = {
  readonly what: string;
  /** How much of its files has arrived, of a hundred, or null for words alone. */
  readonly percent: number | null;
};

export const isGoing = (sends: Sends, { id, travel, slots }: Send): boolean => {
  if (slots.some((slot) => slot.kind === "failed")) return false;
  if (travel.kind === "retrying") return true;
  if (travel.kind === "held") {
    const ahead = aheadOf(sends, id);
    if (ahead?.travel.kind === "paused")
      return slots.some((slot) => slot.kind === "attaching");
    return slots.length > 0 || ahead !== null;
  }
  // Words that are being handed over are gone before the phone could say so.
  return travel.kind === "sending" && slots.length > 0;
};

export const goingIn = (
  lanes: readonly Sends[],
): { readonly going: Going; readonly arrived: number } | null => {
  const going = lanes.flatMap((sends) =>
    sends.filter((send) => isGoing(sends, send)),
  );
  if (going.length === 0) return null;
  const slots = going.flatMap((send) => send.slots);
  const [first] = slots;
  if (first === undefined)
    return { going: { what: "a message", percent: null }, arrived: 0 };
  const sizes = slots.map((slot) =>
    slot.kind === "attached"
      ? { size: slot.file.sizeBytes, sent: slot.file.sizeBytes }
      : {
          size: slot.picked.sizeBytes,
          sent: slot.kind === "attaching" ? slot.sent : 0,
        },
  );
  const sum = (of: "size" | "sent"): number =>
    sizes.reduce((total, one) => total + one[of], 0);
  const arrived = sum("sent");
  return {
    going: {
      what: slots.length === 1 ? slotName(first) : `${slots.length} files`,
      percent: Math.floor((100 * arrived) / Math.max(1, sum("size"))),
    },
    arrived,
  };
};

/** Why a message will not go by itself, or null while it may. */
export const failureOf = ({ travel, slots }: Send): string | null => {
  if (travel.kind === "failed") return travel.why;
  const words = failureWords(slots);
  return words === "" ? null : words;
};

/** Whether Stop reaches it: its files are still coming, and its machine has none of its words. */
export const canStop = ({ handed, travel, slots }: Send): boolean =>
  (travel.kind === "held" || travel.kind === "paused") &&
  !handed &&
  slots.length > 0;

const linked = (send: Send, waiting: readonly WaitingCall[]): Send => {
  const travel = send.travel;
  if (travel.kind !== "waits") return send;
  const found = waiting.find((one) => one.id === travel.call);
  if (found !== undefined && found.refused !== null)
    return {
      ...send,
      handed: travel.earlier || !surelyNotDone(found.refused),
      travel: { kind: "failed", why: found.refused.why },
    };
  if (found !== undefined)
    return travel.seen ? send : { ...send, travel: { ...travel, seen: true } };
  return travel.seen ? { ...send, travel: { kind: "accepted" } } : send;
};

export const standing =
  (
    rows: readonly Row[],
    queued: readonly QueuedSay[],
    waiting: readonly WaitingCall[],
  ): Change =>
  (sends) => {
    if (sends.length === 0) return sends;
    const landed = new Set<SayId>([
      ...queued.map((one) => one.id),
      ...rows.flatMap((one) =>
        one.row.kind === "person" && one.row.id !== null ? [one.row.id] : [],
      ),
    ]);
    const next = sends.flatMap((send) =>
      landed.has(send.id) ? [] : [linked(send, waiting)],
    );
    return sameSends(sends, next) ? sends : next;
  };

export const sameSends = (left: Sends, right: Sends): boolean =>
  left.length === right.length && left.every((send, at) => send === right[at]);

export const CLOSED_BEFORE_ANSWER = "The page closed before Tend answered.";

type KeptSlot = FileFacts & {
  readonly key: UploadId;
  readonly file: KeptFile | null;
  /** Whether its bytes are kept here too, so it can go again. */
  readonly ours: boolean;
};

type KeptSend = {
  readonly kind: "held";
  readonly id: SayId;
  readonly way: Way;
  readonly words: string;
  readonly goes: Goes;
  readonly pointed: readonly Pointed[];
  readonly first: boolean;
  readonly handed: boolean;
  readonly slots: readonly KeptSlot[];
  /** Why it waits for the person to send it again, or null when it goes on by itself. */
  readonly why: string | null;
};

/** What a Tend before this one kept of a message that did not go. */
type KeptBefore = {
  readonly id: SayId;
  readonly words: string;
  readonly goes: Goes;
  readonly files: readonly KeptFile[];
  readonly why: string;
};

type Kept = KeptSend | KeptBefore;

const keptBefore = struct<KeptBefore>({
  id: SayId,
  words: text,
  goes: goesWord,
  files: list(keptFile),
  why: text,
});

const keptSend = struct<KeptSend>({
  kind: words<"held">(["held"]),
  id: SayId,
  way: words<Way>(["talk", "share"]),
  words: text,
  goes: goesWord,
  pointed: list(pointedCard),
  first: flag,
  handed: flag,
  slots: list(
    struct<KeptSlot>({
      key: UploadId,
      name: text,
      mimeType: text,
      sizeBytes: whole,
      file: nullable(keptFile),
      ours: flag,
    }),
  ),
  why: nullable(text),
});

const keptSlotOf = (slot: Slot): KeptSlot => {
  const key = UploadId.spelled(slot.key);
  if (slot.kind === "attached") {
    const ours = slot.picked !== null;
    return { key, ...factsOf(slot.file), file: slot.file, ours };
  }
  const { name, mimeType, sizeBytes } = slot.picked;
  return { key, name, mimeType, sizeBytes, file: null, ours: true };
};

const whyKept = ({ travel, handed, way }: Send): string | null => {
  if (travel.kind === "failed") return travel.why;
  return handed && way === "talk" ? CLOSED_BEFORE_ANSWER : null;
};

const keptOf = (send: Send): readonly KeptSend[] => {
  const { id, way, words, goes, pointed, first, handed, slots, travel } = send;
  if (travel.kind === "waits") return [];
  if (travel.kind === "accepted" && way === "talk") return [];
  return [
    {
      kind: "held",
      id,
      way,
      words,
      goes,
      pointed,
      first,
      handed,
      slots: slots.map(keptSlotOf),
      why: whyKept(send),
    },
  ];
};

export const keptText = (sends: Sends): string =>
  JSON.stringify(sends.flatMap(keptOf));

const keptIn = (place: Place): readonly Kept[] => {
  const all = readKept(place);
  if (!Array.isArray(all)) return [];
  return all.flatMap((one: unknown): readonly Kept[] => {
    const read = decodeWith<Kept>(
      isRecord(one) && "kind" in one ? keptSend : keptBefore,
      one,
    );
    return read.kind === "decoded" ? [read.value] : [];
  });
};

const CLAIM_STOP = "You pressed Stop while Tend was reopening this message.";
export const STOPPED_BEFORE_SEND =
  "You pressed Stop before this message was sent.";

/** A page can close before its file claims finish. Keep Stop synchronous, and
 * undo only our provisional reason when another window owns the message. */
export const stopClaiming = (place: Place, ids: ReadonlySet<SayId>) => {
  const marked = new Set<SayId>();
  const next = keptIn(place).map((one) => {
    if (
      !("kind" in one) ||
      one.way !== "talk" ||
      (one.why !== null && one.why !== CLAIM_STOP) ||
      one.handed ||
      !ids.has(one.id)
    )
      return one;
    marked.add(one.id);
    // A second Stop must survive the first window losing its claim.
    return {
      ...one,
      why: one.why === CLAIM_STOP ? STOPPED_BEFORE_SEND : CLAIM_STOP,
    };
  });
  if (marked.size > 0) writeKept(place, next);
  return (mine: ReadonlySet<SayId>): void => {
    if (marked.size === 0) return;
    const kept = keptIn(place);
    const restored = kept.map((one) =>
      "kind" in one &&
      marked.has(one.id) &&
      !mine.has(one.id) &&
      one.why === CLAIM_STOP
        ? { ...one, why: null }
        : one,
    );
    if (restored.some((one, at) => one !== kept[at]))
      writeKept(place, restored);
  };
};

/** How many messages every window together keeps for one Tendy. */
export const keptCount = (place: Place): number => keptIn(place).length;

export const keptKeysIn = (place: Place): readonly string[] =>
  keptIn(place).flatMap((one) =>
    "kind" in one ? one.slots.map((slot) => slot.key) : [],
  );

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

export type PickedAgain = (
  way: Way,
  id: SayId,
  key: UploadId,
  facts: FileFacts,
) => Picked;

export const keptSendsIn = (
  place: Place,
  picked: PickedAgain,
  claiming?: Sends,
): Sends =>
  keptIn(place).map((one): Send => {
    const { id, words, goes } = one;
    if (!("kind" in one))
      return {
        id,
        way: "talk",
        words,
        goes,
        pointed: [],
        sight: null,
        slots: keptSlots(one.files),
        first: false,
        handed: true,
        travel: { kind: "failed", why: one.why },
      };
    const { way, pointed, first, handed } = one;
    // An owner that started claiming before the provisional mark follows its
    // own Stop. A page opened after that mark must still honor it on reload.
    const why =
      one.why === CLAIM_STOP &&
      claiming?.some((send) => send.id === id && send.travel.kind === "held")
        ? null
        : one.why;
    return {
      id,
      way,
      words,
      goes,
      pointed,
      sight: null,
      slots: one.slots.map(({ key, file, ours, ...facts }): Slot => {
        const again = ours ? picked(way, id, key, facts) : null;
        if (again !== null && (why === null || file === null))
          return attaching(key, again);
        return { kind: "attached", key, file: file!, picked: again };
      }),
      first,
      handed,
      travel: why === null ? { kind: "held" } : { kind: "failed", why },
    };
  });
