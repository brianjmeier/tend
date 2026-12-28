import { hand, type Hand } from "../../../../packages/protocol/src/answer";
import {
  decodedOr,
  decodeWith,
  json,
  struct,
  text,
  union,
  whole,
  type At,
  type Decoder,
  type Json,
} from "../../../../packages/protocol/src/decode";
import {
  givenPiece,
  type GivenPiece,
} from "../../../../packages/protocol/src/given";
import {
  pageFilePiece,
  type PageFilePiece,
} from "../../../../packages/protocol/src/page-file";
import {
  handMs,
  type Channel,
  type FarEnd,
  type FarEnds,
  type LinkFault,
  type Outgoing,
  type Pipe,
  type SignInCure,
} from "../../../../packages/pipe/src/index";
import {
  sleep,
  stampOf,
  thrownWords,
  tokenOf,
  type MachineId,
  type World,
} from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";

export type LinkState =
  | { readonly kind: "dialing"; readonly since: At }
  | { readonly kind: "connected"; readonly since: At }
  | {
      readonly kind: "down";
      readonly since: At;
      readonly why: string;
      readonly cause: string;
      readonly retryAt: At;
    }
  | {
      readonly kind: "signed-out";
      readonly since: At;
      readonly why: string;
      readonly cause: string;
      readonly cure: SignInCure;
    };

export type MachineFault = {
  readonly machine: MachineId;
  readonly procedure: string;
  readonly reason: string;
  readonly waitMs: number | null;
};

export type Forwarded =
  | { readonly kind: "answered"; readonly value: Json }
  | { readonly kind: "fault"; readonly fault: MachineFault };

export type Frame = { readonly revision: number; readonly body: Json };

export type Away = {
  readonly machine: MachineId;
  readonly since: At;
  readonly why: string;
};

export type Arriving = () => void;

export type Link = {
  state(): LinkState;
  watch(heard: (state: LinkState) => void, signal: AbortSignal): void;
  away(heard: (away: Away) => void, signal: AbortSignal): void;
  redial(): void;
  request(
    id: string,
    by: Hand,
    procedure: string,
    input: Json,
    signal: AbortSignal | null,
    // Given when the answer may be large, so it comes over a lane of its own. Told each time more of it lands.
    arriving?: Arriving,
  ): Promise<Forwarded>;
  frames(from: number, signal: AbortSignal): AsyncIterable<Frame>;
};

export type Answer =
  | { readonly kind: "answered"; readonly value: Json }
  | { readonly kind: "failed"; readonly why: string };

export type Reply =
  | Answer
  | { readonly kind: "snapshot"; readonly value: Json }
  /** Refused before any of it ran, so asked again under its id it is judged again. */
  | { readonly kind: "notRun"; readonly why: string };

export type ListedAt = { readonly instance: string; readonly revision: number };

export const listedAt: Decoder<ListedAt> = struct<ListedAt>({
  instance: text,
  revision: whole,
});

export const LISTS_NOTHING: ListedAt = {
  instance: "lists-nothing",
  revision: 0,
};

export type Served = {
  call(
    id: string,
    by: Hand,
    procedure: string,
    input: Json,
    signal: AbortSignal,
    from: MachineId,
    listed: ListedAt,
  ): Promise<Reply>;
  frames(from: number, signal: AbortSignal): AsyncIterable<Frame>;
  listedAt(): ListedAt;
};

export type FarLink = { readonly link: Link; readonly served: Promise<void> };

export type LinkCredential = {
  line(): string;
  proves(said: Uint8Array): boolean;
};

export const PING_AFTER_MS = 15_000;
export const PING_WAIT_MS = 15_000;
export const PING_LIMIT_MS = PING_AFTER_MS + PING_WAIT_MS;
export const PONG_LIMIT_MS = 60_000;
export const REDIAL_MS: readonly number[] = [
  1_000, 2_000, 4_000, 8_000, 16_000, 30_000,
];
export const AWAY_AFTER_MS = 10 * 60_000;
export const SIGNED_OUT_REDIAL_MS = 30_000;
export const BULK_AT = 256 * 1024;
export const PROVE_WAIT_MS = 10_000;
export const PROOF_LINE_MAX = 256;
const KEPT = 4096;
const UPLOAD_IDLE_MS = 2_000;

// What reads a file a piece at a time. Once a piece has landed its bytes are not kept to be sent again.
const PIECES: ReadonlyMap<string, Decoder<unknown>> = new Map<
  string,
  Decoder<unknown>
>([
  [
    "files.read",
    union<{ kind: "read"; answer: GivenPiece }>({
      read: { answer: givenPiece },
    }),
  ],
  [
    "boards.pageFile",
    union<{ kind: "read"; answer: PageFilePiece }>({
      read: { answer: pageFilePiece },
    }),
  ],
]);

const isPiece = (procedure: string, value: Json): boolean => {
  const piece = PIECES.get(procedure);
  return piece !== undefined && decodeWith(piece, value).kind === "decoded";
};

type ToFar =
  | {
      readonly kind: "pieceReceived";
      readonly id: string;
      readonly number: number;
    }
  | {
      readonly kind: "call";
      readonly id: string;
      readonly procedure: string;
      readonly input: Json;
      readonly by: Json;
      readonly listed: ListedAt;
    }
  | { readonly kind: "cancel"; readonly id: string }
  | { readonly kind: "ping" }
  | { readonly kind: "from"; readonly revision: number }
  | { readonly kind: "answer"; readonly id: string; readonly value: Json }
  | { readonly kind: "failed"; readonly id: string; readonly why: string }
  | { readonly kind: "take"; readonly id: string }
  | { readonly kind: "frame"; readonly revision: number; readonly body: Json };

type FromFar =
  | { readonly kind: "piece"; readonly id: string; readonly number: number }
  | { readonly kind: "answer"; readonly id: string; readonly value: Json }
  | { readonly kind: "failed"; readonly id: string; readonly why: string }
  | { readonly kind: "pong" }
  | { readonly kind: "frame"; readonly revision: number; readonly body: Json }
  | {
      readonly kind: "call";
      readonly id: string;
      readonly procedure: string;
      readonly input: Json;
      readonly by: Json;
      readonly listed: ListedAt;
    }
  | { readonly kind: "cancel"; readonly id: string }
  | { readonly kind: "bulk"; readonly id: string };

type FarCall = Extract<FromFar, { kind: "call" }>;

const toFar = union<ToFar>({
  pieceReceived: { id: text, number: whole },
  call: { id: text, procedure: text, input: json, by: json, listed: listedAt },
  cancel: { id: text },
  ping: {},
  from: { revision: whole },
  answer: { id: text, value: json },
  failed: { id: text, why: text },
  take: { id: text },
  frame: { revision: whole, body: json },
});

const fromFar = union<FromFar>({
  piece: { id: text, number: whole },
  answer: { id: text, value: json },
  failed: { id: text, why: text },
  pong: {},
  frame: { revision: whole, body: json },
  call: { id: text, procedure: text, input: json, by: json, listed: listedAt },
  cancel: { id: text },
  bulk: { id: text },
});

const encoder = new TextEncoder();

const encoded = (message: ToFar | FromFar): Uint8Array =>
  encoder.encode(`${JSON.stringify(message)}\n`);

const answerLine = (id: string, answer: Reply): Uint8Array =>
  encoded(
    answer.kind === "failed" || answer.kind === "notRun"
      ? { kind: "failed", id, why: answer.why }
      : { kind: "answer", id, value: answer.value },
  );

const HANDS = "a call states the person's hand, a Tendy's or Tend's";

const unstatedWhy = (by: Json, procedure: string, why: string): string =>
  by === null
    ? `${procedure} came over the link in no hand: ${HANDS}`
    : `${procedure} came over the link in a hand that does not read (${why}): ${HANDS}`;

const twiceWhy = (procedure: string, id: string, machine: MachineId): string =>
  `${procedure} was asked under the id ${id} while the link to ${machine} still waits for an answer under it: one id is one call`;

const heardIn = (
  served: Served,
  call: {
    readonly id: string;
    readonly procedure: string;
    readonly input: Json;
    readonly by: Json;
    readonly listed: ListedAt;
  },
  signal: AbortSignal,
  from: MachineId,
): Promise<Reply> => {
  const read = decodeWith(hand, call.by);
  if (read.kind === "refused")
    return Promise.resolve({
      kind: "failed",
      why: unstatedWhy(call.by, call.procedure, read.why),
    });
  return served.call(
    call.id,
    read.value,
    call.procedure,
    call.input,
    signal,
    from,
    call.listed,
  );
};

export const reachedAgain = (link: Link, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
    link.watch((state) => {
      if (state.kind === "connected") resolve();
    }, signal);
  });

export const servingNothing = (machine: MachineId): Served => ({
  call: async (_id, _by, procedure) => ({
    kind: "failed",
    why: `the machine you sit at serves no ${procedure} over its link to ${machine}: it serves nothing`,
  }),
  frames: async function* () {},
  listedAt: () => LISTS_NOTHING,
});

const PING = encoded({ kind: "ping" });
const PONG = encoded({ kind: "pong" });

type Lines = { push(bytes: Uint8Array): string[]; waiting(): number };

const lines = (): Lines => {
  const decoder = new TextDecoder();
  let held = "";
  return {
    push: (bytes) => {
      const whole = decoder.decode(bytes, { stream: true }).split("\n");
      whole[0] = held + whole[0]!;
      held = whole.pop() ?? "";
      return whole;
    },
    waiting: () => held.length,
  };
};

const parsed = <T>(decoder: Decoder<T>, line: string): T | null => {
  try {
    return decodedOr(decoder, JSON.parse(line), null);
  } catch {
    return null;
  }
};

const redialAfter = (tries: number): number =>
  REDIAL_MS[Math.min(tries, REDIAL_MS.length - 1)] ?? 30_000;

const owned =
  (report: Report, what: string) =>
  (error: unknown): void =>
    report(what, error);

const letGo = (
  channel: Channel,
  reader: ReadableStreamDefaultReader<Uint8Array>,
  report: Report,
  what: string,
): void => {
  void reader
    .cancel()
    .catch(owned(report, `${what}: its reader would not cancel`));
  void channel.outgoing.close().catch(owned(report, `${what} would not close`));
};

const readOr = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<Uint8Array | null> => {
  try {
    const read = await reader.read();
    return read.done ? null : read.value;
  } catch {
    return null;
  }
};

const pongReceived = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<boolean> => {
  const said = lines();
  while (said.waiting() <= PROOF_LINE_MAX) {
    const bytes = await readOr(reader);
    if (bytes === null) return false;
    const first = said.push(bytes)[0];
    if (first !== undefined) return parsed(fromFar, first)?.kind === "pong";
  }
  return false;
};

const whyOf = (machine: MachineId, fault: LinkFault): string => {
  if (fault.kind === "signed-out")
    return `the sign-in to ${machine} has run out; sign in to ${machine} again`;
  if (fault.kind === "refused")
    return `${machine} refused the connection: ${fault.why}`;
  return `no connection to ${machine} could be opened`;
};

const NOTHING_SERVING = "no Tend daemon is running there";

const causeOf = (fault: LinkFault): string => {
  if (fault.kind === "signed-out") return "its sign-in has run out";
  if (fault.kind === "refused")
    return `it refused the connection: ${fault.why.replace(/\.$/, "")}`;
  return "no connection could be opened";
};

const CREDENTIAL_LINE = /^[0-9a-f]{64}$/;

const credentialOf = (line: string): LinkCredential => {
  const expected = encoder.encode(line);
  return {
    line: () => line,
    proves: (said) => {
      let differs = said.length ^ expected.length;
      for (let at = 0; at < expected.length; at += 1)
        differs |= (expected[at] ?? 0) ^ (said[at] ?? 0);
      return differs === 0;
    },
  };
};

export const mintLinkCredential = (
  world: Pick<World, "random">,
): LinkCredential => {
  return credentialOf(tokenOf(world.random, 32));
};

export const handedLinkCredential = (line: string): LinkCredential | null =>
  CREDENTIAL_LINE.test(line) ? credentialOf(line) : null;

type Pending = {
  readonly procedure: string;
  readonly line: Uint8Array;
  readonly settle: (answer: Forwarded) => void;
};

type Kept =
  | { readonly kind: "running"; readonly stop: AbortController }
  | { readonly kind: "done"; readonly line: Uint8Array };

type Answers = {
  start(
    id: string,
    run: (signal: AbortSignal) => Promise<Reply>,
    reply: (line: Uint8Array) => void,
  ): void;
  done(id: string): Uint8Array | null;
  known(id: string): boolean;
  cancel(id: string): void;
  stop(): void;
};

const repliesFor = (calls: Map<string, Kept>) => {
  const done: string[] = [];
  let latest: string | null = null;
  return (id: string, reply: Reply): Uint8Array => {
    if (reply.kind === "notRun") {
      calls.delete(id);
      return answerLine(id, reply);
    }
    if (reply.kind === "snapshot") {
      // A new snapshot supersedes the whole previous one. Keep the ID so a replay cannot run a different call.
      if (latest !== null) {
        const line = answerLine(latest, {
          kind: "failed",
          why: "This snapshot was replaced. Request a fresh one.",
        });
        calls.set(latest, { kind: "done", line });
      }
      latest = id;
    }
    const line = answerLine(id, reply);
    calls.set(id, { kind: "done", line });
    done.push(id);
    if (done.length > KEPT) {
      const old = done.shift()!;
      calls.delete(old);
      if (old === latest) latest = null;
    }
    return line;
  };
};

const answers = (): Answers => {
  const calls = new Map<string, Kept>();
  const remember = repliesFor(calls);
  const finish = (
    id: string,
    stop: AbortController,
    answer: Reply,
    reply: (line: Uint8Array) => void,
  ): void => {
    const kept = calls.get(id);
    if (stop.signal.aborted || kept === undefined || kept.kind !== "running")
      return;
    const line = remember(id, answer);
    reply(line);
  };
  return {
    start: (id, run, reply) => {
      const stop = new AbortController();
      calls.set(id, { kind: "running", stop });
      run(stop.signal).then(
        (answer) => finish(id, stop, answer, reply),
        (error: unknown) =>
          finish(id, stop, { kind: "failed", why: thrownWords(error) }, reply),
      );
    },
    done: (id) => {
      const kept = calls.get(id);
      return kept?.kind === "done" ? kept.line : null;
    },
    known: (id) => calls.has(id),
    cancel: (id) => {
      const kept = calls.get(id);
      if (kept?.kind !== "running") return;
      calls.delete(id);
      kept.stop.abort();
    },
    stop: () => {
      for (const kept of calls.values()) {
        if (kept.kind === "running") kept.stop.abort();
      }
      calls.clear();
    },
  };
};

const isCall =
  (id: string) =>
  (message: FromFar | null): message is FarCall =>
    message?.kind === "call" && message.id === id;

type Wire = {
  readonly channel: Channel;
  readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  readonly said: Lines;
  readonly ended: AbortController;
  spoke: boolean;
  piece: Extract<FromFar, { kind: "piece" }> | null;
};

export const link = (
  machine: MachineId,
  pipe: Pipe,
  credential: LinkCredential,
  world: Pick<World, "clock">,
  report: Report,
  life: AbortSignal,
): Link =>
  linkServing(
    machine,
    pipe,
    credential,
    servingNothing(machine),
    world,
    report,
    life,
  );

type BulkLane = {
  readonly stop: AbortController | null;
  readonly channel: Channel;
  readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  ended: boolean;
};

type OverBulk = Forwarded | { readonly kind: "lost"; readonly why: string };

type SentPing = { readonly at: number; readonly asked: boolean };

export const linkServing = (
  machine: MachineId,
  pipe: Pipe,
  credential: LinkCredential,
  served: Served,
  world: Pick<World, "clock">,
  report: Report,
  life: AbortSignal,
): Link => {
  const { clock } = world;
  const proof = encoder.encode(`${credential.line()}\n`);
  const stoppedWhy = `the link to ${machine} was stopped`;
  const watchers = new Set<(state: LinkState) => void>();
  const awayWatchers = new Set<(away: Away) => void>();
  const pending = new Map<string, Pending>();
  const unsentCancels: string[] = [];
  let current: LinkState = { kind: "dialing", since: stampOf(clock.now()) };
  let wire: Wire | null = null;
  let dialing = false;
  let heardAt = clock.now();
  let pongAt = clock.now();
  // Pongs come back in the order the pings went out.
  let unanswered: readonly SentPing[] = [];
  let retryAt: number | null = null;
  let tick: unknown = null;
  let awayTimer: unknown = null;
  let awayReported = false;
  let lostSince: number | null = null;
  let lastWhy = "";
  let tries = 0;
  let connectedAt = 0;
  let brief = 0;

  const become = (next: LinkState): void => {
    current = next;
    for (const heard of [...watchers]) heard(next);
  };

  const disarm = (): void => {
    if (tick !== null) clock.clearTimeout(tick);
    tick = null;
  };

  const arm = (atMs: number, fire: () => void): void => {
    if (life.aborted) return;
    disarm();
    tick = clock.setTimeout(() => {
      tick = null;
      fire();
    }, atMs - clock.now());
  };

  const disarmAway = (): void => {
    if (awayTimer !== null) clock.clearTimeout(awayTimer);
    awayTimer = null;
  };

  const armAway = (): void => {
    if (awayTimer !== null || awayReported || lostSince === null) return;
    const since = lostSince;
    awayTimer = clock.setTimeout(
      () => {
        awayTimer = null;
        awayReported = true;
        for (const heard of [...awayWatchers])
          heard({ machine, since: stampOf(since), why: lastWhy });
      },
      since + AWAY_AFTER_MS - clock.now(),
    );
  };

  const fault = (
    procedure: string,
    reason: string,
    waitMs: number | null,
  ): Forwarded => ({
    kind: "fault",
    fault: { machine, procedure, reason, waitMs },
  });

  const faultAll = (reason: string, waitMs: number | null): void => {
    const waiting = [...pending.values()];
    pending.clear();
    for (const call of waiting)
      call.settle(fault(call.procedure, reason, waitMs));
  };

  const lane = `the control lane to ${machine}`;

  const drop = (on: Wire): void => {
    void on.reader
      .cancel()
      .catch(owned(report, `${lane}: its reader would not cancel`));
  };

  const sendOn = (on: Wire, bytes: Uint8Array): void => {
    void on.channel.outgoing.send(bytes).then(
      (sent) => {
        if (sent.kind !== "sent") drop(on);
      },
      (error: unknown) => {
        report(`a send on ${lane} failed`, error);
        drop(on);
      },
    );
  };

  const redialNow = (): void => {
    void dial().catch(owned(report, `dialing ${machine} failed`));
  };

  const askedUntil = (on: Wire): number => {
    const asked = unanswered.find((one) => one.asked);
    if (asked === undefined) return Infinity;
    // A long answer still arriving holds the pong up behind it.
    const from = on.said.waiting() > 0 ? Math.max(asked.at, heardAt) : asked.at;
    return from + PING_WAIT_MS;
  };

  const waitsUntil = (on: Wire, oldest: SentPing): number =>
    on.spoke
      ? Math.min(
          Math.max(heardAt + PING_LIMIT_MS, oldest.at + PING_WAIT_MS),
          oldest.at + PONG_LIMIT_MS,
          askedUntil(on),
        )
      : oldest.at + PING_WAIT_MS;

  const schedule = (): void => {
    if (wire === null) return;
    const oldest = unanswered[0];
    if (oldest === undefined)
      arm(pongAt + PING_AFTER_MS, () => ping({ asked: false }));
    else arm(waitsUntil(wire, oldest), silent);
  };

  const ping = ({ asked }: Pick<SentPing, "asked">): void => {
    if (wire === null) return;
    unanswered = [...unanswered, { at: clock.now(), asked }];
    sendOn(wire, PING);
    schedule();
  };

  const failed = (
    why: string,
    cause: string,
    signedOut: SignInCure | null,
  ): void => {
    const was = wire;
    wire = null;
    if (!was?.spoke) brief = 0;
    else if (stoodLong()) {
      brief = 0;
      tries = 0;
    }
    was?.ended.abort();
    if (was !== null) letGo(was.channel, was.reader, report, lane);
    unanswered = [];
    disarm();
    const now = clock.now();
    lostSince ??= now;
    lastWhy = why;
    armAway();
    if (signedOut !== null) {
      retryAt = null;
      become({
        kind: "signed-out",
        since: stampOf(lostSince),
        why,
        cause,
        cure: signedOut,
      });
      faultAll(why, null);
      arm(now + SIGNED_OUT_REDIAL_MS, redialNow);
      return;
    }
    const next = now + redialAfter(tries);
    tries += 1;
    retryAt = next;
    become({
      kind: "down",
      since: stampOf(lostSince),
      why,
      cause,
      retryAt: stampOf(next),
    });
    faultAll(why, next - now);
    arm(next, redialNow);
  };

  const silent = (): void => {
    if (wire === null) return;
    const now = clock.now();
    const oldest = unanswered[0];
    if (
      wire.spoke &&
      oldest !== undefined &&
      (now >= oldest.at + PONG_LIMIT_MS ||
        (now >= askedUntil(wire) && heardAt > oldest.at))
    ) {
      const was = wire;
      report(
        `${machine} answered no ping, so it is dialed again`,
        new Error(
          `no answer to a ping for ${Math.round((now - oldest.at) / 1000)} s`,
        ),
      );
      lost(was);
      letGo(was.channel, was.reader, report, lane);
      return;
    }
    const quiet = Math.round((now - heardAt) / 1000);
    if (wire.spoke)
      failed(
        `${machine} went silent: nothing came back for ${quiet} s, though it was pinged`,
        `it went silent: nothing came back for ${quiet} s, though it was pinged`,
        null,
      );
    else
      failed(
        `${machine} took the connection but its daemon did not answer within ${quiet} s`,
        `its daemon did not answer within ${quiet} s`,
        null,
      );
  };

  const pushFrames = async (on: Wire): Promise<void> => {
    for await (const frame of served.frames(0, on.ended.signal))
      sendOn(
        on,
        encoded({ kind: "frame", revision: frame.revision, body: frame.body }),
      );
  };

  const stoodLong = (): boolean =>
    clock.monotonic() - connectedAt >= redialAfter(0);

  const connected = (on: Wire): void => {
    on.spoke = true;
    connectedAt = clock.monotonic();
    void pushFrames(on).catch(
      owned(report, `sending what changed to ${machine} failed`),
    );
    if (brief < 2) tries = 0;
    lostSince = null;
    retryAt = null;
    awayReported = false;
    disarmAway();
    for (const id of unsentCancels.splice(0))
      sendOn(on, encoded({ kind: "cancel", id }));
    for (const call of pending.values()) sendOn(on, call.line);
    // Told last: a call one of its watchers makes is sent as it is made, and would go twice.
    become({ kind: "connected", since: stampOf(clock.now()) });
  };

  const farCalls = answers();
  const bulkReplies = new Map<string, AbortController>();

  const answerOverBulk = async (
    on: Wire,
    id: string,
    line: Uint8Array,
  ): Promise<void> => {
    const stop = new AbortController();
    const signal = AbortSignal.any([on.ended.signal, stop.signal]);
    const end = Promise.withResolvers<void>();
    const onAbort = () => {
      if (bulkReplies.get(id) === stop) bulkReplies.delete(id);
      end.resolve();
    };
    let confirmed = false;
    let drained = false;
    let timer = clock.setTimeout(end.resolve, handMs(line.length));
    const deliver = async (): Promise<void> => {
      const opened = await pipe.open(machine, "bulk", signal);
      if (opened.kind !== "opened") return;
      const { channel } = opened;
      const reader = channel.incoming.getReader();
      const dropLane = (): void => {
        if (!confirmed)
          return letGo(channel, reader, report, `a bulk lane to ${machine}`);
        void reader
          .cancel()
          .catch(owned(report, `a bulk lane to ${machine} would not drain`));
      };
      if (signal.aborted) return dropLane();
      signal.addEventListener("abort", dropLane, { once: true });
      // Cancelling the SSH reader kills its process. A completed write alone can still be buffered locally.
      for (const bytes of [proof, line, PING]) {
        if (
          signal.aborted ||
          (await channel.outgoing.send(bytes)).kind !== "sent"
        )
          return;
      }
      if (!(await pongReceived(reader)) || signal.aborted) return;
      confirmed = true;
      clock.clearTimeout(timer);
      timer = clock.setTimeout(end.resolve, PING_WAIT_MS);
      await channel.outgoing.close();
      drained = (await reader.read()).done;
      if (drained) signal.removeEventListener("abort", dropLane);
    };
    bulkReplies.set(id, stop);
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      await Promise.race([deliver(), end.promise]);
    } catch (error) {
      if (!signal.aborted)
        report(
          confirmed
            ? `a bulk lane to ${machine} would not drain`
            : `a large answer to ${machine} could not be sent`,
          error,
        );
    } finally {
      clock.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (bulkReplies.get(id) === stop) bulkReplies.delete(id);
      if (!confirmed && !signal.aborted && wire === on)
        sendOn(
          on,
          encoded({
            kind: "failed",
            id,
            why: "The bulk reply could not be confirmed. The call may have run.",
          }),
        );
      if (!drained) stop.abort();
    }
  };

  const reply = (id: string, line: Uint8Array): void => {
    if (wire === null || !wire.spoke) return;
    if (line.length < BULK_AT) return sendOn(wire, line);
    bulkReplies.get(id)?.abort();
    void answerOverBulk(wire, id, line).catch(
      owned(report, `a large answer to ${machine} could not be sent`),
    );
  };

  const farCallIn = (message: FarCall): void => {
    const kept = farCalls.done(message.id);
    if (kept !== null) {
      reply(message.id, kept);
      return;
    }
    if (farCalls.known(message.id)) return;
    farCalls.start(
      message.id,
      (signal) => heardIn(served, message, signal, machine),
      (line) => reply(message.id, line),
    );
  };

  const pull = async (id: string): Promise<void> => {
    const opened = await pipe.open(machine, "bulk", life).catch(() => null);
    if (opened === null || opened.kind !== "opened") return;
    const { channel } = opened;
    const reader = channel.incoming.getReader();
    const onAbort = (): void =>
      letGo(channel, reader, report, `a bulk lane to ${machine}`);
    life.addEventListener("abort", onAbort, { once: true });
    const said = lines();
    let call: FarCall | null = null;
    try {
      await channel.outgoing.send(proof);
      await channel.outgoing.send(encoded({ kind: "take", id }));
      let bytes = await readOr(reader);
      while (bytes !== null && call === null) {
        call =
          said
            .push(bytes)
            .map((each) => parsed(fromFar, each))
            .find(isCall(id)) ?? null;
        bytes = call === null ? await readOr(reader) : null;
      }
    } finally {
      life.removeEventListener("abort", onAbort);
    }
    letGo(channel, reader, report, `a bulk lane to ${machine}`);
    if (call !== null && !life.aborted) farCallIn(call);
  };

  const farBulkIn = (id: string): void => {
    const kept = farCalls.done(id);
    if (kept !== null) reply(id, kept);
    else if (!farCalls.known(id))
      void pull(id).catch(
        owned(report, `a large call from ${machine} could not be taken`),
      );
  };

  const heardOne = (on: Wire, message: FromFar): void => {
    if (message.kind === "answer" || message.kind === "failed") {
      const call = pending.get(message.id);
      pending.delete(message.id);
      if (call !== undefined)
        call.settle(
          message.kind === "answer"
            ? { kind: "answered", value: message.value }
            : fault(call.procedure, message.why, null),
        );
      if (
        call !== undefined &&
        message.kind === "answer" &&
        isPiece(call.procedure, message.value) &&
        on.piece?.id === message.id
      )
        sendOn(
          on,
          encoded({
            kind: "pieceReceived",
            id: message.id,
            number: on.piece.number,
          }),
        );
    }
    if (message.kind === "call") farCallIn(message);
    if (message.kind === "cancel") {
      farCalls.cancel(message.id);
      bulkReplies.get(message.id)?.abort();
    }
    if (message.kind === "bulk") farBulkIn(message.id);
  };

  const heard = (on: Wire, bytes: Uint8Array): void => {
    if (on !== wire) return;
    heardAt = clock.now();
    if (!on.spoke) connected(on);
    for (const line of on.said.push(bytes)) {
      const message = parsed(fromFar, line);
      // The far end can go on talking after it stops hearing, so only its answer to a ping shows both ways work.
      if (message?.kind === "pong") {
        pongAt = clock.now();
        unanswered = unanswered.slice(1);
      }
      if (message !== null) heardOne(on, message);
      on.piece = message?.kind === "piece" ? message : null;
    }
    schedule();
  };

  const lost = (on: Wire): void => {
    if (on !== wire) return;
    on.ended.abort();
    if (!on.spoke) {
      failed(
        `${machine} let the connection go before its daemon answered: nothing is serving there`,
        NOTHING_SERVING,
        null,
      );
      return;
    }
    if (stoodLong()) {
      brief = 0;
      tries = 0;
    } else brief += 1;
    const why = `${machine} drops the connection as soon as it is made`;
    if (brief > 2)
      return failed(why, "it drops the connection as soon as it is made", null);
    wire = null;
    unanswered = [];
    disarm();
    const now = clock.now();
    lostSince ??= now;
    if (brief < 2) return redialNow();
    faultAll(why, redialAfter(0));
    arm(now + redialAfter(0), redialNow);
    become({ kind: "dialing", since: stampOf(now) });
  };

  const listen = async (on: Wire): Promise<void> => {
    let bytes = await readOr(on.reader);
    while (bytes !== null) {
      heard(on, bytes);
      bytes = await readOr(on.reader);
    }
    lost(on);
  };

  const dial = async (): Promise<void> => {
    if (life.aborted || wire !== null || dialing) return;
    dialing = true;
    disarm();
    if (current.kind !== "dialing" && current.kind !== "signed-out")
      become({ kind: "dialing", since: stampOf(clock.now()) });
    const opened = await pipe
      .open(machine, "control", life)
      .catch((): LinkFault => ({ kind: "unreachable" }));
    dialing = false;
    if (life.aborted) {
      if (opened.kind === "opened")
        void opened.channel.outgoing
          .close()
          .catch(owned(report, `${lane} would not close`));
      return;
    }
    if (opened.kind !== "opened") {
      failed(
        whyOf(machine, opened),
        causeOf(opened),
        opened.kind === "signed-out" ? opened.cure : null,
      );
      return;
    }
    const fresh: Wire = {
      channel: opened.channel,
      reader: opened.channel.incoming.getReader(),
      said: lines(),
      ended: new AbortController(),
      spoke: false,
      piece: null,
    };
    fresh.ended.signal.addEventListener("abort", closeIdle, { once: true });
    wire = fresh;
    heardAt = clock.now();
    unanswered = [{ at: clock.now(), asked: false }];
    schedule();
    void listen(fresh).catch(owned(report, `listening on ${lane} failed`));
    sendOn(fresh, proof);
    sendOn(fresh, PING);
  };

  // Keep at most one proved lane between upload pieces. Taking it is synchronous:
  // a concurrent upload opens its own lane and never waits behind this one.
  let idle: { readonly bulk: BulkLane; readonly timer: unknown } | null = null;

  const takeIdle = (): BulkLane | null => {
    if (idle === null) return null;
    const { bulk, timer } = idle;
    idle = null;
    clock.clearTimeout(timer);
    return bulk;
  };

  const closeBulk = ({ channel, reader }: BulkLane): void =>
    letGo(channel, reader, report, `the bulk lane to ${machine}`);

  const closeIdle = (): void => {
    const bulk = takeIdle();
    if (bulk !== null) closeBulk(bulk);
  };

  const watchUpload = (bulk: BulkLane): void => {
    const ended = (): void => {
      bulk.ended = true;
      if (idle?.bulk === bulk) closeIdle();
    };
    void bulk.reader.closed.then(ended, ended);
  };

  const overBulk = async (
    procedure: string,
    id: string,
    line: Uint8Array,
    signal: AbortSignal | null,
    arriving: Arriving | undefined,
    upload: Wire | null,
    bulk: BulkLane | null,
  ): Promise<OverBulk> => {
    const both = AbortSignal.any(signal === null ? [life] : [life, signal]);
    const dropped = (): OverBulk => {
      if (life.aborted) return fault(procedure, stoppedWhy, null);
      if (signal !== null && signal.aborted) throw signal.reason;
      return {
        kind: "lost",
        why: `the bulk connection to ${machine} dropped before ${procedure} was answered`,
      };
    };
    const fresh = bulk === null;
    if (bulk === null) {
      // SSH listens for abort for the life of the process. A reusable lane
      // has its own signal so only its current caller can interrupt a write.
      const stop = upload === null ? null : new AbortController();
      const stopOpening = (): void => stop?.abort();
      if (stop !== null)
        both.addEventListener("abort", stopOpening, { once: true });
      const opened = await pipe
        .open(machine, "bulk", stop?.signal ?? both)
        .catch(() => null);
      both.removeEventListener("abort", stopOpening);
      if (opened === null) return dropped();
      if (opened.kind !== "opened")
        return { kind: "lost", why: whyOf(machine, opened) };
      const { channel } = opened;
      bulk = {
        stop,
        channel,
        reader: channel.incoming.getReader(),
        ended: false,
      };
      if (upload !== null) watchUpload(bulk);
    }
    const { channel, reader } = bulk;
    const close = (): void => closeBulk(bulk);
    if (both.aborted) {
      close();
      return dropped();
    }
    const onAbort = (): void => {
      void channel.outgoing
        .send(encoded({ kind: "cancel", id }))
        .catch(owned(report, `a cancel on the bulk lane to ${machine} failed`))
        .then(close);
      bulk.stop?.abort();
    };
    both.addEventListener("abort", onAbort, { once: true });
    const said = lines();
    let answer: Forwarded | null = null;
    try {
      if (upload === null) {
        await channel.outgoing.send(proof);
        await channel.outgoing.send(line);
      } else {
        for (const bytes of fresh ? [proof, line] : [line]) {
          if (both.aborted || upload !== wire) return dropped();
          const sent = await channel.outgoing.send(bytes).catch(() => null);
          if (sent?.kind === "signed-out" || sent?.kind === "refused")
            return fault(procedure, whyOf(machine, sent), null);
          if (sent?.kind !== "sent") return dropped();
        }
      }
      let bytes = await readOr(reader);
      while (bytes !== null && answer === null) {
        arriving?.();
        const message = said
          .push(bytes)
          .map((each) => parsed(fromFar, each))
          .find(
            (each) =>
              (each?.kind === "answer" || each?.kind === "failed") &&
              each.id === id,
          );
        if (message?.kind === "answer")
          answer = { kind: "answered", value: message.value };
        if (message?.kind === "failed")
          answer = fault(procedure, message.why, null);
        bytes = answer === null ? await readOr(reader) : null;
      }
    } finally {
      both.removeEventListener("abort", onAbort);
      if (!both.aborted) {
        if (
          upload !== null &&
          upload === wire &&
          !bulk.ended &&
          answer?.kind === "answered" &&
          idle === null
        )
          idle = { bulk, timer: clock.setTimeout(closeIdle, UPLOAD_IDLE_MS) };
        else close();
      }
    }
    return both.aborted ? dropped() : (answer ?? dropped());
  };

  const request = (
    id: string,
    by: Hand,
    procedure: string,
    input: Json,
    signal: AbortSignal | null,
    arriving?: Arriving,
  ): Promise<Forwarded> => {
    if (signal !== null && signal.aborted) return Promise.reject(signal.reason);
    if (life.aborted)
      return Promise.resolve(fault(procedure, stoppedWhy, null));
    if (current.kind === "signed-out")
      return Promise.resolve(fault(procedure, current.why, null));
    if (current.kind === "down")
      return Promise.resolve(
        fault(
          procedure,
          current.why,
          retryAt === null ? null : Math.max(0, retryAt - clock.now()),
        ),
      );
    if (pending.has(id))
      return Promise.reject(new Error(twiceWhy(procedure, id, machine)));
    const line = encoded({
      kind: "call",
      id,
      procedure,
      input,
      by,
      listed: served.listedAt(),
    });
    if (line.length >= BULK_AT || arriving !== undefined) {
      const upload =
        arriving === undefined &&
        (procedure === "files.append" || procedure === "shares.append") &&
        wire?.spoke
          ? wire
          : null;
      const tryLane = (bulk: BulkLane | null) =>
        overBulk(procedure, id, line, signal, arriving, upload, bulk);
      const borrowed = upload === null ? null : takeIdle();
      return tryLane(borrowed)
        .then((answer) => {
          // An idle lane can die just as the next piece starts. Only replace a
          // borrowed lane, once, keeping the id and exact bytes for deduplication.
          if (
            answer.kind === "lost" &&
            borrowed !== null &&
            upload === wire &&
            !life.aborted &&
            !signal?.aborted
          )
            return tryLane(null);
          return answer;
        })
        .then((answer) => {
          if (answer.kind !== "lost") return answer;
          // The far end keeps its answer under this id, so asking again over the control lane runs nothing twice.
          return arriving === undefined
            ? fault(procedure, answer.why, null)
            : request(id, by, procedure, input, signal);
        });
    }
    return new Promise<Forwarded>((resolve, reject) => {
      const onAbort = (): void => {
        if (!pending.delete(id)) return;
        if (wire !== null && wire.spoke)
          sendOn(wire, encoded({ kind: "cancel", id }));
        else unsentCancels.push(id);
        reject(signal?.reason);
      };
      pending.set(id, {
        procedure,
        line,
        settle: (answer) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(answer);
        },
      });
      signal?.addEventListener("abort", onAbort, { once: true });
      if (wire !== null && wire.spoke) sendOn(wire, line);
    });
  };

  async function* frames(
    from: number,
    signal: AbortSignal,
  ): AsyncIterable<Frame> {
    const both = AbortSignal.any([life, signal]);
    let at = from;
    let quiet = 0;
    let brief = 0;
    while (!both.aborted) {
      const opened = await pipe
        .open(machine, "streams", both)
        .catch(() => null);
      const openedAt = clock.monotonic();
      const before = at;
      if (opened !== null && opened.kind === "opened") {
        const { channel } = opened;
        const reader = channel.incoming.getReader();
        const onAbort = (): void =>
          letGo(channel, reader, report, `a lane to ${machine}`);
        if (both.aborted) return onAbort();
        both.addEventListener("abort", onAbort, { once: true });
        try {
          await channel.outgoing.send(proof);
          await channel.outgoing.send(encoded({ kind: "from", revision: at }));
          const said = lines();
          let bytes = await readOr(reader);
          while (bytes !== null) {
            for (const line of said.push(bytes)) {
              const message = parsed(fromFar, line);
              if (
                message !== null &&
                message.kind === "frame" &&
                message.revision > at
              ) {
                at = message.revision;
                yield { revision: message.revision, body: message.body };
              }
            }
            bytes = await readOr(reader);
          }
        } finally {
          both.removeEventListener("abort", onAbort);
          letGo(channel, reader, report, `a lane to ${machine}`);
        }
      }
      const newer = at > before;
      const early = clock.monotonic() - openedAt < redialAfter(0);
      quiet = newer ? 0 : quiet + 1;
      brief = newer && early ? brief + 1 : 0;
      if (quiet > 0 || brief > 1)
        await sleep(clock, redialAfter(Math.max(quiet - 1, 0)), both).catch(
          () => undefined,
        );
    }
  }

  const stop = (): void => {
    disarm();
    disarmAway();
    const was = wire;
    wire = null;
    was?.ended.abort();
    if (was !== null) letGo(was.channel, was.reader, report, lane);
    faultAll(stoppedWhy, null);
    farCalls.stop();
    watchers.clear();
    awayWatchers.clear();
  };

  life.addEventListener("abort", stop, { once: true });
  redialNow();

  return {
    state: () => current,
    watch: (heardBy, signal) => {
      watchers.add(heardBy);
      signal.addEventListener("abort", () => watchers.delete(heardBy), {
        once: true,
      });
    },
    away: (heardBy, signal) => {
      awayWatchers.add(heardBy);
      signal.addEventListener("abort", () => awayWatchers.delete(heardBy), {
        once: true,
      });
    },
    redial: () => {
      if (life.aborted) return;
      if (wire === null && !dialing) {
        tries = 0;
        redialNow();
      }
      if (wire !== null && wire.spoke && !unanswered.some((one) => one.asked))
        ping({ asked: true });
    },
    request,
    frames,
  };
};

type Running =
  | {
      readonly kind: "running";
      readonly waiting: Set<Outgoing>;
      readonly reading: string | null;
      readonly stop: AbortController;
    }
  | {
      readonly kind: "done";
      readonly line: Uint8Array;
      readonly piece?: number;
    };

type Upward = {
  readonly procedure: string;
  readonly line: Uint8Array;
  readonly large: boolean;
  readonly settle: (answer: Forwarded) => void;
};

const nextTryAfter = (lostAt: number, now: number): number => {
  let at = lostAt;
  let tries = 0;
  while (at <= now) {
    at += redialAfter(tries);
    tries += 1;
  }
  return at;
};

const answering = (
  ends: FarEnds,
  from: MachineId,
  credential: LinkCredential,
  served: Served,
  clock: World["clock"],
  report: Report,
  life: AbortSignal,
): FarLink => {
  const calls = new Map<string, Running>();
  const remember = repliesFor(calls);
  const lanes = new Set<Promise<void>>();
  const upward = new Map<string, Upward>();
  const unsentCancels: string[] = [];
  const stoppedWhy = "the link from the machine you sit at was stopped";
  let control: Outgoing | null = null;
  let lostAt = clock.now();
  let reachedAt: number | null = null;
  let gone: unknown = null;
  let awayTimer: unknown = null;
  let dialTimer: unknown = null;
  const watchers = new Set<(state: LinkState) => void>();
  const awayWatchers = new Set<(away: Away) => void>();
  const frameWaiters = new Set<() => void>();
  let ticks = 0;
  let lastBody: Json = null;

  const state = (): LinkState => {
    const now = clock.now();
    if (control !== null)
      return { kind: "connected", since: stampOf(reachedAt ?? now) };
    if (reachedAt === null && now < lostAt + PING_WAIT_MS)
      return { kind: "dialing", since: stampOf(lostAt) };
    return {
      kind: "down",
      since: stampOf(lostAt),
      why: `the machine you sit at has not reached this machine since ${stampOf(lostAt)}`,
      cause: "it has not reached this machine again",
      retryAt: stampOf(nextTryAfter(lostAt, now)),
    };
  };

  const told = (): void => {
    const now = state();
    for (const heard of [...watchers]) heard(now);
  };

  const frameHeard = (body: Json): void => {
    ticks += 1;
    lastBody = body;
    const woken = [...frameWaiters];
    frameWaiters.clear();
    woken.forEach((wake) => wake());
  };

  const nextFrame = (signal: AbortSignal): Promise<void> =>
    new Promise<void>((resolve) => {
      const wake = (): void => {
        frameWaiters.delete(wake);
        signal.removeEventListener("abort", wake);
        resolve();
      };
      frameWaiters.add(wake);
      signal.addEventListener("abort", wake, { once: true });
    });

  async function* frames(
    from: number,
    signal: AbortSignal,
  ): AsyncIterable<Frame> {
    const both = AbortSignal.any([life, signal]);
    let at = from;
    while (!both.aborted) {
      if (ticks > at) {
        at = ticks;
        yield { revision: at, body: lastBody };
      } else await nextFrame(both);
    }
  }

  const upFault = (
    procedure: string,
    reason: string,
    waitMs: number | null,
  ): Extract<Forwarded, { readonly kind: "fault" }> => ({
    kind: "fault",
    fault: { machine: from, procedure, reason, waitMs },
  });

  const unreachable = (
    procedure: string,
  ): Extract<Forwarded, { readonly kind: "fault" }> =>
    upFault(
      procedure,
      `the machine you sit at is unreachable: it has not reached this machine since ${stampOf(lostAt)}`,
      nextTryAfter(lostAt, clock.now()) - clock.now(),
    );

  const faultUpward = (
    answer: (
      procedure: string,
    ) => Extract<Forwarded, { readonly kind: "fault" }>,
  ): void => {
    const waiting = [...upward];
    upward.clear();
    for (const call of waiting.map(([, call]) => call))
      call.settle(answer(call.procedure));
  };

  const sendUp = (bytes: Uint8Array): void => {
    if (control !== null)
      void control
        .send(bytes)
        .catch(
          owned(report, `a call to the machine you sit at could not be sent`),
        );
  };

  const announce = (id: string, call: Upward): void => {
    sendUp(call.large ? encoded({ kind: "bulk", id }) : call.line);
  };

  const disarmGone = (): void => {
    if (gone !== null) clock.clearTimeout(gone);
    gone = null;
  };

  const armGone = (): void => {
    if (gone !== null) return;
    gone = clock.setTimeout(
      () => {
        gone = null;
        if (control === null) faultUpward(unreachable);
      },
      lostAt + PING_WAIT_MS - clock.now(),
    );
  };

  const disarmDial = (): void => {
    if (dialTimer !== null) clock.clearTimeout(dialTimer);
    dialTimer = null;
  };

  const disarmAway = (): void => {
    if (awayTimer !== null) clock.clearTimeout(awayTimer);
    awayTimer = null;
  };

  const armAway = (): void => {
    disarmAway();
    awayTimer = clock.setTimeout(
      () => {
        awayTimer = null;
        told();
        for (const heard of [...awayWatchers])
          heard({
            machine: from,
            since: stampOf(lostAt),
            why: `the machine you sit at has not reached this machine since ${stampOf(lostAt)}`,
          });
      },
      lostAt + AWAY_AFTER_MS - clock.now(),
    );
  };

  const homeReached = (near: Outgoing): void => {
    control = near;
    reachedAt = clock.now();
    disarmGone();
    disarmDial();
    disarmAway();
    for (const id of unsentCancels.splice(0))
      sendUp(encoded({ kind: "cancel", id }));
    for (const [id, call] of upward) announce(id, call);
    // Told last: a call one of its watchers makes is sent as it is made, and would go twice.
    told();
  };

  const homeLost = (near: Outgoing): void => {
    if (control !== near) return;
    control = null;
    lostAt = clock.now();
    if (upward.size > 0) armGone();
    armAway();
    told();
  };

  const answeredUp = (
    message: Extract<ToFar, { kind: "answer" | "failed" }>,
  ): void => {
    const call = upward.get(message.id);
    upward.delete(message.id);
    if (call !== undefined)
      call.settle(
        message.kind === "answer"
          ? { kind: "answered", value: message.value }
          : upFault(call.procedure, message.why, null),
      );
  };

  const taken = (id: string, near: Outgoing): boolean => {
    const call = upward.get(id);
    if (call === undefined) return false;
    void near
      .send(call.line)
      .catch(
        owned(
          report,
          `a large call to the machine you sit at could not be sent`,
        ),
      );
    return true;
  };

  const request = (
    id: string,
    by: Hand,
    procedure: string,
    input: Json,
    signal: AbortSignal | null,
  ): Promise<Forwarded> => {
    if (signal !== null && signal.aborted) return Promise.reject(signal.reason);
    if (life.aborted)
      return Promise.resolve(upFault(procedure, stoppedWhy, null));
    if (control === null && clock.now() >= lostAt + PING_WAIT_MS)
      return Promise.resolve(unreachable(procedure));
    if (upward.has(id))
      return Promise.reject(new Error(twiceWhy(procedure, id, from)));
    const line = encoded({
      kind: "call",
      id,
      procedure,
      input,
      by,
      listed: served.listedAt(),
    });
    return new Promise<Forwarded>((resolve, reject) => {
      const onAbort = (): void => {
        if (!upward.delete(id)) return;
        if (control !== null) sendUp(encoded({ kind: "cancel", id }));
        else unsentCancels.push(id);
        reject(signal?.reason);
      };
      const call: Upward = {
        procedure,
        line,
        large: line.length >= BULK_AT,
        settle: (answer) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(answer);
        },
      };
      upward.set(id, call);
      signal?.addEventListener("abort", onAbort, { once: true });
      if (control !== null) announce(id, call);
      else armGone();
    });
  };

  let nextPiece = 0;
  const sendAnswer = (
    near: Outgoing,
    id: string,
    line: Uint8Array,
    piece?: number,
  ): void => {
    const failed = owned(report, `an answer to ${from} could not be sent`);
    // Older peers ignore the extra line and keep replaying the ordinary answer.
    if (piece !== undefined && near === control)
      void near
        .send(encoded({ kind: "piece", id, number: piece }))
        .catch(failed);
    void near.send(line).catch(failed);
  };

  const finish = (id: string, stop: AbortController, answered: Reply): void => {
    const kept = calls.get(id);
    if (stop.signal.aborted || kept === undefined || kept.kind !== "running")
      return;
    const line = remember(id, answered);
    // A receipt must identify this answer even if its id is reused after FIFO eviction.
    let piece: number | undefined;
    if (
      kept.reading !== null &&
      answered.kind === "answered" &&
      isPiece(kept.reading, answered.value)
    ) {
      piece = ++nextPiece;
      calls.set(id, { kind: "done", line, piece });
    }
    for (const near of kept.waiting) sendAnswer(near, id, line, piece);
  };

  const callIn = (
    message: Extract<ToFar, { kind: "call" }>,
    near: Outgoing,
  ): void => {
    const kept = calls.get(message.id);
    if (kept?.kind === "done") {
      sendAnswer(near, message.id, kept.line, kept.piece);
      return;
    }
    if (kept?.kind === "running") {
      kept.waiting.add(near);
      return;
    }
    const stop = new AbortController();
    calls.set(message.id, {
      kind: "running",
      waiting: new Set([near]),
      stop,
      reading: near === control ? message.procedure : null,
    });
    heardIn(served, message, stop.signal, from).then(
      (answered) => finish(message.id, stop, answered),
      (error: unknown) =>
        finish(message.id, stop, { kind: "failed", why: thrownWords(error) }),
    );
  };

  const cancelIn = (id: string): void => {
    const kept = calls.get(id);
    if (kept?.kind !== "running") return;
    calls.delete(id);
    kept.stop.abort();
  };

  const pump = async (
    near: Outgoing,
    revision: number,
    signal: AbortSignal,
  ): Promise<void> => {
    for await (const frame of served.frames(revision, signal)) {
      const sent = await near.send(
        encoded({ kind: "frame", revision: frame.revision, body: frame.body }),
      );
      if (sent.kind !== "sent" || signal.aborted) return;
    }
  };

  const answerLane = async ({ lane, channel }: FarEnd): Promise<void> => {
    const reader = channel.incoming.getReader();
    if (life.aborted)
      return letGo(channel, reader, report, `a ${lane} lane from ${from}`);
    const end = (): void => {
      void reader
        .cancel()
        .catch(
          owned(report, `a lane from ${from}: its reader would not cancel`),
        );
    };
    life.addEventListener("abort", end, { once: true });
    let proving: unknown = clock.setTimeout(end, PROVE_WAIT_MS);
    const streaming = new AbortController();
    const said = lines();
    let proved = false;
    let streamed = false;
    const take = (line: string): boolean => {
      if (life.aborted) return false;
      if (!proved) {
        proved = credential.proves(encoder.encode(line));
        clock.clearTimeout(proving);
        proving = null;
        if (proved && lane === "control") homeReached(channel.outgoing);
        return proved;
      }
      const message = parsed(toFar, line);
      if (message === null) return true;
      if (lane === "streams") {
        if (message.kind === "from" && !streamed) {
          streamed = true;
          void pump(channel.outgoing, message.revision, streaming.signal).catch(
            owned(report, `streaming to ${from} failed`),
          );
        }
        return true;
      }
      if (message.kind === "ping")
        void channel.outgoing
          .send(PONG)
          .catch(owned(report, `a pong to ${from} could not be sent`));
      if (message.kind === "pieceReceived" && channel.outgoing === control) {
        const kept = calls.get(message.id);
        if (kept?.kind === "done" && kept.piece === message.number) {
          // Keep the id in its original FIFO position. A duplicate must never run a different call.
          const line = answerLine(message.id, {
            kind: "failed",
            why: "This file piece was received. Request a fresh one.",
          });
          calls.set(message.id, { kind: "done", line });
        }
      }
      if (message.kind === "call") callIn(message, channel.outgoing);
      if (message.kind === "cancel") cancelIn(message.id);
      if (message.kind === "answer" || message.kind === "failed")
        answeredUp(message);
      if (message.kind === "frame") frameHeard(message.body);
      if (message.kind === "take") return taken(message.id, channel.outgoing);
      return true;
    };
    let bytes = await readOr(reader);
    let keep = true;
    while (bytes !== null && keep) {
      keep =
        said.push(bytes).every(take) &&
        (proved || said.waiting() <= PROOF_LINE_MAX);
      bytes = keep ? await readOr(reader) : null;
    }
    if (proving !== null) clock.clearTimeout(proving);
    life.removeEventListener("abort", end);
    streaming.abort();
    homeLost(channel.outgoing);
    for (const kept of calls.values()) {
      if (kept.kind === "running") kept.waiting.delete(channel.outgoing);
    }
    letGo(channel, reader, report, `a ${lane} lane from ${from}`);
  };

  const serving = async (): Promise<void> => {
    const reader = ends.getReader();
    const stopAll = (): void => {
      void reader
        .cancel()
        .catch(owned(report, `the lanes from ${from} would not stop`));
      for (const kept of calls.values()) {
        if (kept.kind === "running") kept.stop.abort();
      }
      calls.clear();
      disarmGone();
      disarmDial();
      disarmAway();
      control = null;
      faultUpward((procedure) => upFault(procedure, stoppedWhy, null));
      watchers.clear();
      awayWatchers.clear();
    };
    life.addEventListener("abort", stopAll, { once: true });
    if (life.aborted) stopAll();
    let next = await reader
      .read()
      .catch(() => ({ done: true, value: undefined }) as const);
    while (!next.done) {
      const answered = answerLane(next.value);
      lanes.add(answered);
      void answered
        .finally(() => lanes.delete(answered))
        .catch(owned(report, `a lane from ${from} failed`));
      next = await reader
        .read()
        .catch(() => ({ done: true, value: undefined }) as const);
    }
    await Promise.all([...lanes]);
    life.removeEventListener("abort", stopAll);
  };

  const link: Link = {
    state,
    watch: (heard, signal) => {
      watchers.add(heard);
      signal.addEventListener("abort", () => watchers.delete(heard), {
        once: true,
      });
    },
    away: (heard, signal) => {
      awayWatchers.add(heard);
      signal.addEventListener("abort", () => awayWatchers.delete(heard), {
        once: true,
      });
    },
    redial: () => undefined,
    request,
    frames,
  };

  dialTimer = clock.setTimeout(
    () => {
      dialTimer = null;
      told();
    },
    lostAt + PING_WAIT_MS - clock.now(),
  );
  armAway();
  return { served: serving(), link };
};

export const serveLink = (
  ends: FarEnds,
  from: MachineId,
  credential: LinkCredential,
  served: Served,
  world: Pick<World, "clock">,
  report: Report,
  life: AbortSignal,
): Promise<void> =>
  answering(ends, from, credential, served, world.clock, report, life).served;

export const farLink = (
  ends: FarEnds,
  from: MachineId,
  credential: LinkCredential,
  served: Served,
  world: Pick<World, "clock">,
  report: Report,
  life: AbortSignal,
): FarLink =>
  answering(ends, from, credential, served, world.clock, report, life);
