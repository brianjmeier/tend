import {
  ABOUT_NOTHING,
  about,
  at,
  closest,
  decodeWith,
  hand,
  isRecord,
  json,
  KEPT_NAMES,
  letterFrom,
  mailing,
  placeWordsOf,
  list,
  nullable,
  refusal as refusalCodec,
  struct,
  text,
  words,
  type Address,
  type Answer,
  type At,
  type Decoder,
  type Hand,
  type Json,
  type KeptName,
  type LetterFrom,
  type MailAbout,
  type Refusal,
  type TendyId,
  type WaitingCall,
} from "../../../../packages/protocol/src/index";
import {
  done,
  refusal,
  refused,
  type Refusing,
} from "../../../../packages/tend/src/answers";
import {
  nowAt,
  sleep,
  type Clock,
  type Ids,
  type MachineId,
} from "../../../../packages/world/src/index";
import { spanWords } from "../../../../packages/view/src/age";
import type { Link } from "../link/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import type { Read, ReadError } from "../serve/index";
import type { PartKey, Writer } from "../state/index";

export const WAITING = partKey(["machines", "waiting"]);

export const ASK_AGAIN_MS = 5_000;

export const WAITING_AT_MOST = 256;

export const GIVEN_UP_AFTER_MS = 60 * 60_000;

export type Waiting = {
  readonly id: string;
  readonly procedure: KeptName;
  readonly about: Address;
  readonly input: Json;
  readonly hand: Hand;
  readonly machine: MachineId;
  readonly at: At;
  readonly refused: Refusal | null;
};

export type Asked = Omit<Waiting, "at" | "refused">;

export type Keeping =
  | { readonly kind: "kept" }
  | { readonly kind: "full"; readonly waiting: number };

export type Tried =
  | { readonly kind: "answered"; readonly read: Read<unknown> }
  | { readonly kind: "silent"; readonly refusal: Refusal }
  /** Its machine is still starting, so none of it ran and it may be asked again as it is. */
  | { readonly kind: "starting"; readonly refusal: Refusal }
  | { readonly kind: "notTaken"; readonly refusal: Refusal };

export type UnderWay = {
  readonly answer: Promise<Tried>;
  readonly stop: AbortController;
};

export type AskAgain = (call: Waiting, signal: AbortSignal) => Promise<Tried>;

export type Tell = (
  tendy: TendyId,
  words: string,
  key: string,
) => Promise<void>;

export type Waits = {
  holds(machine: MachineId): boolean;
  keep(call: Asked, underWay: UnderWay | null): Promise<Keeping>;
  listed(): readonly WaitingCall[];
  drop(id: string): Promise<Answer>;
  follow(again: AskAgain, signal: AbortSignal): Promise<void>;
};

export type WaitsOptions = {
  readonly writer: Writer;
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  readonly ids: Ids;
  readonly link: (machine: MachineId) => Link | null;
  /** Whether the machine has answered over its link since it connected, so its daemon is no longer starting. */
  readonly started: (machine: MachineId) => boolean;
  readonly named: (tendy: TendyId) => string;
  readonly tell: Tell;
  readonly touched: () => void;
  readonly report: Report;
};

type Stored = Omit<Waiting, "machine"> & { readonly machine: string };

export const waitingCalls: Decoder<readonly Stored[]> = list(
  struct<Stored>({
    id: text,
    procedure: words<KeptName>(KEPT_NAMES),
    about,
    input: json,
    hand,
    machine: text,
    at,
    refused: nullable(refusalCodec),
  }),
);

const REFUSING: Readonly<Record<ReadError, Refusing>> = {
  gone: "gone",
  invalid: "invalid",
  machine: "unreachable",
  failed: "unreachable",
  unknown: { kind: "unknown", closest: [] },
};

type RefusedAnswer = { readonly kind: "refused"; readonly refusal: Refusal };

const refusedAnswer = struct<RefusedAnswer>({
  kind: words<"refused">(["refused"]),
  refusal: refusalCodec,
});

type RefusedReasons = {
  readonly kind: "refused";
  readonly reasons: readonly string[];
};

const refusedReasons = struct<RefusedReasons>({
  kind: words<"refused">(["refused"]),
  reasons: list(text),
});

export const refusalOf = (read: Read<unknown>): Refusal | null => {
  if (read.kind === "refused") return refusal(REFUSING[read.error], read.why);
  if (read.kind === "waits")
    return refusal(
      "invalid",
      `a call asked again was answered that it waits for the link to ${read.machine}, where it is applied or refused`,
    );
  const answered = decodeWith(refusedAnswer, read.answer);
  if (answered.kind === "decoded") return answered.value.refusal;
  const reasons = decodeWith(refusedReasons, read.answer);
  return reasons.kind === "decoded"
    ? refusal("invalid", reasons.value.reasons.join(" "))
    : null;
};

const aboutWords = (
  address: Address,
  named: (tendy: TendyId) => string,
): string => {
  if (address.kind === "tendy") return named(address.tendy);
  if (address.kind === "kept") return `${address.what} ${address.id}`;
  if (address.kind === "machine") return placeWordsOf(address.machine);
  return address.kind === "daemon" ? "this daemon" : "its caller";
};

const KEPT_WORDS: { readonly [N in KeptName]: (about: string) => string } = {
  "settings.write": (about) => `A setting for ${about}`,
  "boards.propose": (about) => `A change proposed to ${about}'s board`,
  "boards.drop": (about) => `A proposal dropped from ${about}'s board`,
  "boards.keep": (about) => `A proposal kept on ${about}'s board`,
  "tendies.begin": (about) => `Beginning ${about}`,
  "tendies.card": (about) => `A card for ${about}`,
  "tendies.takeCards": (about) => `Cards sent to ${about}`,
  "tendies.end": (about) => `Ending ${about}`,
  "tendies.say": (about) => `Words to ${about}`,
  "overlay.say": (about) => `Words to ${about}`,
  "phone.say": (about) => `Words to ${about}`,
  "tendies.takeRole": (about) => `A new role for ${about}`,
  "tendies.rename": (about) => `Renaming ${about}`,
  "tendies.move": (about) => `Asking to move ${about} to another garden`,
  "tendies.answerMove": (about) => `Answering the move asked of ${about}`,
  "tendies.order": (about) => `Placing ${about} among the Tendies beside it`,
  "tendies.snooze": (about) => `Snoozing or waking ${about}`,
  "tendies.pin": (about) => `Pinning ${about} to an Accounts map`,
  "tendies.unpin": (about) => `Unpinning ${about}`,
  "asks.answer": (about) => `An answer to ${about}'s ask`,
  "asks.dismiss": (about) => `Clearing ${about}'s ask`,
  "comments.send": (about) => `Comments to ${about}`,
  "comments.reply": (about) => `A reply on a comment to ${about}`,
  "comments.resolve": (about) => `Resolving or reopening a comment to ${about}`,
  "comments.delete": (about) => `Deleting a comment to ${about}`,
  "comments.clear": (about) => `Clearing the resolved comments to ${about}`,
  "mail.deliver": (about) => `Mail to ${about}`,
};

/** A machine on an older Tend repeats a "starting" refusal under its id for good. Whether the call ran before that is not known, so it goes under no other id. */
type Heard = Tried | { readonly kind: "repeated"; readonly refusal: Refusal };

type Asking = { readonly again: AskAgain; readonly signal: AbortSignal };

export const UNREAD_WAITS =
  "the calls that wait for a link do not read, so this daemon starts with none and drops them";

const storedOf = (
  writer: Writer,
  report: Report,
): readonly Stored[] | "unread" => {
  const read = decodeWith(waitingCalls, writer.doc().part(WAITING) ?? []);
  if (read.kind === "decoded") return read.value;
  report(UNREAD_WAITS, new Error(read.why));
  return "unread";
};

/** What is sent later holds nothing of the person's screen: they may take an app back meanwhile. */
export const withoutScreen = (procedure: KeptName, input: Json): Json => {
  if (!isRecord(input) || !isRecord(input.seen)) return input;
  const app = input.seen.app;
  if (app === undefined) return input;
  if (procedure === "overlay.say")
    return { ...input, seen: { app, title: "", text: "" } };
  if (procedure === "phone.say") return { ...input, seen: { app, text: "" } };
  return input;
};

const cleaned = (call: Stored): Stored =>
  untyped({ ...call, input: withoutScreen(call.procedure, call.input) });

export const TYPED_UNKEPT =
  "an earlier Tend kept the words typed into this answer, and they are no longer kept: answer the card again";

const isTyped = (reply: Json): boolean =>
  isRecord(reply) && reply.kind === "words" && reply.words !== "";

const typedIn = (call: Stored): readonly Json[] | null => {
  if (call.procedure !== "asks.answer" || !isRecord(call.input)) return null;
  const replies = call.input.replies;
  return Array.isArray(replies) && replies.some(isTyped) ? replies : null;
};

const untyped = (call: Stored): Stored => {
  const replies = typedIn(call);
  if (replies === null || !isRecord(call.input)) return call;
  return {
    ...call,
    input: {
      ...call.input,
      replies: replies.map((reply) =>
        isTyped(reply) ? { kind: "words", words: "" } : reply,
      ),
    },
    refused: call.refused ?? refusal("invalid", TYPED_UNKEPT),
  };
};

const letterAbout = (procedure: KeptName, input: Json): MailAbout => {
  if (procedure !== "mail.deliver") return ABOUT_NOTHING;
  const read = decodeWith(mailing, input);
  return read.kind === "decoded" ? read.value.about : ABOUT_NOTHING;
};

const writtenBy = (call: Waiting): LetterFrom =>
  letterFrom(call.hand, letterAbout(call.procedure, call.input));

const lineOf = (call: Waiting): WaitingCall => {
  const { input: _input, ...line } = call;
  return { ...line, from: writtenBy(call) };
};

export const openWaits = (options: WaitsOptions): Waits => {
  const { writer, clock, ids, link, started, named, tell, touched, report } =
    options;
  const stored = storedOf(writer, report);
  const opened = stored === "unread" ? [] : stored.map(cleaned);
  const cleanedOnOpen =
    stored === "unread" || JSON.stringify(opened) !== JSON.stringify(stored);
  let calls: readonly Waiting[] = opened.map((one) => ({
    ...one,
    machine: one.machine as MachineId,
  }));
  let asking: Asking | null = null;
  const watched = new Map<MachineId, Link>();
  const draining = new Set<MachineId>();
  const beingAsked = new Map<string, AbortController>();
  const stillAsked = new Set<string>();
  const notTakenYet = new Set<string>();
  const notTakenSince = new Map<string, number>();
  const startingSince = new Map<MachineId, number>();

  const keptWords = (call: Waiting): string =>
    KEPT_WORDS[call.procedure](aboutWords(call.about, named));

  const waitedWords = (call: Waiting): string =>
    `after waiting ${spanWords(clock.now() - Date.parse(call.at))} for the link to ${placeWordsOf(call.machine)}`;

  const written = async (): Promise<void> => {
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [WAITING, calls.length === 0 ? null : calls],
        ]),
    );
    touched();
  };

  const firstFor = (machine: MachineId): Waiting | null =>
    calls.find(
      (one) =>
        one.machine === machine &&
        one.refused === null &&
        !stillAsked.has(one.id) &&
        !notTakenYet.has(one.id),
    ) ?? null;

  const machines = (): readonly MachineId[] => [
    ...new Set(calls.map((one) => one.machine)),
  ];

  const removed = async (call: Waiting): Promise<void> => {
    notTakenSince.delete(call.id);
    calls = calls.filter((one) => one.id !== call.id);
    await written().catch((error: unknown) =>
      report(
        `${keptWords(call)} for ${placeWordsOf(call.machine)} was answered, but this daemon's state document still keeps it to ask again`,
        error,
      ),
    );
  };

  const marked = async (call: Waiting, why: Refusal): Promise<void> => {
    calls = calls.map((one) =>
      one.id === call.id ? { ...one, refused: why } : one,
    );
    await written().catch((error: unknown) =>
      report(
        `${keptWords(call)} for ${placeWordsOf(call.machine)} was refused, and this daemon's state document did not keep that it was, so it is asked again`,
        error,
      ),
    );
  };

  const told = async (call: Waiting, why: Refusal): Promise<void> => {
    const by = call.hand;
    if (by.kind !== "tendy") {
      report(
        `${keptWords(call)} made in Tend's hand, ${waitedWords(call)}, was refused when it was asked again`,
        new Error(why.why),
      );
      return;
    }
    await tell(
      by.tendy,
      `${keptWords(call)}, ${waitedWords(call)}, was refused when it was asked again: ${why.why}`,
      `refused-${call.id}`,
    ).catch((error: unknown) =>
      report(
        `${named(by.tendy)} could not be told that ${keptWords(call)} was refused`,
        error,
      ),
    );
  };

  const sinceOf = (call: Waiting): number =>
    notTakenSince.get(call.id) ?? clock.now();

  const waitsForStart = (call: Waiting): boolean => {
    const since = startingSince.get(call.machine) ?? clock.now();
    startingSince.set(call.machine, since);
    const waited = clock.now() - Math.max(since, Date.parse(call.at));
    return waited < GIVEN_UP_AFTER_MS;
  };

  const keepsItsPlace = (call: Waiting, tried: Heard): boolean =>
    tried.kind === "silent" ||
    (tried.kind === "starting" && waitsForStart(call));

  const askedLater = async (call: Waiting): Promise<void> => {
    const later: Waiting = { ...call, id: ids.mint() };
    calls = [...calls.filter((one) => one.id !== call.id), later];
    notTakenYet.add(later.id);
    notTakenSince.set(later.id, sinceOf(call));
    notTakenSince.delete(call.id);
    await written().catch((error: unknown) =>
      report(
        `${keptWords(call)} for ${placeWordsOf(call.machine)} waits to be asked again, and this daemon's state document did not keep the id it is asked under next`,
        error,
      ),
    );
  };

  const settled = async (call: Waiting, tried: Heard): Promise<void> => {
    if (
      tried.kind === "notTaken" &&
      clock.now() - sinceOf(call) < GIVEN_UP_AFTER_MS
    )
      return askedLater(call);
    const why =
      tried.kind === "answered" ? refusalOf(tried.read) : tried.refusal;
    if (why !== null && call.hand.kind === "person") return marked(call, why);
    if (why !== null) await told(call, why);
    await removed(call);
  };

  const afterAsk = async (
    call: Waiting,
    tried: Heard | null,
    signal: AbortSignal,
  ): Promise<Waiting | null> => {
    if (!calls.some((one) => one.id === call.id)) return firstFor(call.machine);
    if (tried === null || signal.aborted || keepsItsPlace(call, tried))
      return null;
    await settled(call, tried);
    return firstFor(call.machine);
  };

  const askedOnce = async (
    call: Waiting,
    again: AskAgain,
    signal: AbortSignal,
  ): Promise<Heard | null> => {
    const stop = new AbortController();
    beingAsked.set(call.id, stop);
    const hadStarted = started(call.machine);
    try {
      const tried = await again(call, AbortSignal.any([signal, stop.signal]));
      return tried.kind === "starting" && hadStarted && started(call.machine)
        ? { kind: "repeated", refusal: tried.refusal }
        : tried;
    } catch (error) {
      if (!signal.aborted && !stop.signal.aborted)
        report(
          `${keptWords(call)} kept for ${placeWordsOf(call.machine)} could not be asked again`,
          error,
        );
      return null;
    } finally {
      beingAsked.delete(call.id);
    }
  };

  const carried = async (
    call: Waiting,
    { answer, stop }: UnderWay,
  ): Promise<void> => {
    beingAsked.set(call.id, stop);
    const tried = await answer.catch(() => null);
    beingAsked.delete(call.id);
    stillAsked.delete(call.id);
    if (
      tried !== null &&
      calls.some((one) => one.id === call.id) &&
      !keepsItsPlace(call, tried)
    )
      await settled(call, tried);
  };

  const drain = async (
    machine: MachineId,
    { again, signal }: Asking,
  ): Promise<void> => {
    if (draining.has(machine)) return;
    draining.add(machine);
    try {
      let next = firstFor(machine);
      while (next !== null && !signal.aborted) {
        const call: Waiting = next;
        next = await afterAsk(
          call,
          await askedOnce(call, again, signal),
          signal,
        );
      }
    } finally {
      draining.delete(machine);
    }
  };

  const askNow = (machine: MachineId): void => {
    if (asking === null) return;
    void drain(machine, asking).catch((error: unknown) =>
      report(
        `asking again what waits for ${placeWordsOf(machine)} failed`,
        error,
      ),
    );
  };

  const countAnew = (machine: MachineId): void => {
    startingSince.delete(machine);
    calls
      .filter((one) => one.machine === machine)
      .forEach((one) => notTakenSince.delete(one.id));
  };

  const watch = (machine: MachineId): void => {
    const reached = link(machine);
    if (asking === null || reached === null || watched.get(machine) === reached)
      return;
    watched.set(machine, reached);
    countAnew(machine);
    reached.watch((state) => {
      if (state.kind !== "connected") return;
      countAnew(machine);
      askNow(machine);
    }, asking.signal);
  };

  const connected = (machine: MachineId): boolean =>
    link(machine)?.state().kind === "connected";

  return {
    holds: (machine) => firstFor(machine) !== null,
    keep: async (call, underWay) => {
      const waiting = calls.filter(
        (one) => one.machine === call.machine,
      ).length;
      if (waiting >= WAITING_AT_MOST) return { kind: "full", waiting };
      const kept: Waiting = { ...call, at: nowAt(clock), refused: null };
      if (underWay !== null) stillAsked.add(call.id);
      calls = [...calls, kept];
      try {
        await written();
      } catch (error) {
        calls = calls.filter((one) => one !== kept);
        stillAsked.delete(call.id);
        throw error;
      }
      if (underWay !== null)
        void carried(kept, underWay).catch((error: unknown) =>
          report(
            `the answer to ${keptWords(kept)} on ${placeWordsOf(kept.machine)} could not be told`,
            error,
          ),
        );
      watch(call.machine);
      return { kind: "kept" };
    },
    listed: () => calls.map(lineOf),
    drop: async (id) => {
      const found = calls.find((one) => one.id === id);
      if (found === undefined)
        return refused(
          {
            kind: "unknown",
            closest: closest(
              id,
              calls.map((one) => one.id),
            ),
          },
          `no call waits under ${id} on this daemon`,
        );
      const before = calls;
      calls = calls.filter((one) => one !== found);
      try {
        await written();
      } catch (error) {
        calls = before;
        return refused(
          "invalid",
          `${keptWords(found)} waiting under ${id} was not dropped: this daemon's state document did not write: ${String(error)}`,
        );
      }
      notTakenSince.delete(id);
      beingAsked.get(id)?.abort();
      return done("dropped", id);
    },
    follow: async (again, signal) => {
      if (cleanedOnOpen)
        await written().catch((error: unknown) =>
          report(
            "what an earlier Tend kept of the calls that wait for a link was cleaned here, but this daemon's state document did not write without it",
            error,
          ),
        );
      asking = { again, signal };
      machines().forEach((machine) => {
        watch(machine);
        askNow(machine);
      });
      while (!signal.aborted) {
        await sleep(clock, ASK_AGAIN_MS, signal).catch(() => undefined);
        notTakenYet.clear();
        machines().forEach((machine) => {
          watch(machine);
          if (!signal.aborted && connected(machine)) askNow(machine);
        });
      }
    },
  };
};
