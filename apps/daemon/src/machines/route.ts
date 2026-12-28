import {
  closest,
  decodeWith,
  isRecord,
  mailing,
  PROCEDURES,
  startingWords,
  type Address,
  type Addressing,
  type Decoder,
  type InputOf,
  type Json,
  type KeptName,
  type MachineReason,
  type ProcedureName,
  type Refusal,
  type TendyId,
  type Kept,
} from "../../../../packages/protocol/src/index";
import { refusal } from "../../../../packages/tend/src/answers";
import { FAR_CALL_MS, FAR_READ_MS } from "../../../../packages/tend/src/far";
import {
  within,
  type Clock,
  type Ids,
  type MachineId,
} from "../../../../packages/world/src/index";
import type { Link, LinkState } from "../link/index";
import type { Report } from "../scope/task";
import {
  ASKED,
  doorOf,
  handOf,
  type Caller,
  type Handler,
  type Read,
} from "../serve/index";
import { asksFirst, asksNotWords } from "./asks-first";
import { callerOf, unreadWords } from "./far";
import { endedRefusal, forwarded, readOf, refusedAs } from "./forwarded";
import { HELPER_UNREACHED, isFromHere } from "./from-here";
import { peerRows, type JobOf } from "./settings-rows";
import {
  withoutScreen,
  type AskAgain,
  type Asked,
  type Keeping,
  type Tried,
  type UnderWay,
  type Waits,
} from "./waiting";

export type Host =
  | { readonly kind: "here" }
  | { readonly kind: "away"; readonly machine: MachineId }
  | {
      readonly kind: "ended";
      readonly machine: MachineId;
      readonly name: string;
    };

const TO_THE_ARCHIVE: readonly ProcedureName[] = [
  "tendies.restore",
  "tendies.forget",
  "tendies.transcript",
  "tendies.above",
  "tendies.find",
  "tendies.whole",
];

export type RouteOptions = {
  readonly jobOf: JobOf;
  readonly machine: MachineId;
  readonly host: (tendy: TendyId) => Host;
  readonly keeps: (what: Kept, id: string) => MachineId | null;
  readonly root: () => TendyId | null;
  readonly link: (machine: MachineId) => Link | null;
  readonly linked: () => readonly MachineId[];
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  readonly ids: Ids;
  readonly waits: Pick<Waits, "holds" | "keep">;
  readonly neverWritten: (name: KeptName, input: unknown) => Unwritten | null;
  readonly savedHome?: (
    machine: MachineId,
    home: TendyId,
    receipt: unknown,
  ) => Promise<boolean>;
  readonly readAfter: (
    machine: MachineId,
    signal: AbortSignal,
  ) => Promise<boolean>;
  readonly toolChangesNoneOfIt: (call: string) => boolean;
  readonly keepStarted: (
    name: ProcedureName,
    on: MachineId,
    answer: unknown,
    as: Caller,
  ) => Promise<void>;
  readonly report: Report;
  readonly keptFor: (what: Kept, id: string) => TendyId | null;
  readonly moving: (tendy: TendyId) => string | null;
  /** What this machine can answer for another. An older copy speaks only while the link is cut. */
  readonly heldHere: (
    name: ProcedureName,
    input: unknown,
    link: "up" | "cut",
  ) => Promise<Read<unknown> | null>;
  readonly life: AbortSignal;
};

type Resolved =
  | { readonly kind: "address"; readonly address: Address }
  | { readonly kind: "unheard"; readonly why: string };

const addressOf = (
  name: ProcedureName,
  input: unknown,
  root: () => TendyId | null,
): Resolved => {
  const asked = (PROCEDURES[name].addresses as (input: unknown) => Addressing)(
    input,
  );
  if (asked.kind !== "root") return { kind: "address", address: asked };
  const tendy = root();
  if (tendy === null)
    return {
      kind: "unheard",
      why: `${name} is about Home's board, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it`,
    };
  return { kind: "address", address: { kind: "tendy", tendy } };
};

type Target =
  | { readonly kind: "here" }
  | { readonly kind: "refused"; readonly refusal: Refusal }
  | {
      readonly kind: "away";
      readonly machine: MachineId;
      readonly about: Address;
    };

const HERE: Target = { kind: "here" };

type MachineAddress = Extract<Address, { readonly kind: "machine" }>;

const unlinkedWords = (name: ProcedureName): string => {
  if (name === "tendies.start") return "no Tendy is started there";
  return name === "tendies.startHome"
    ? "Home is not started there"
    : `${name} is not asked there`;
};

const machineTarget = (
  name: ProcedureName,
  address: MachineAddress,
  options: RouteOptions,
): Target => {
  const to = address.machine as MachineId;
  if (to === options.machine) return HERE;
  if (options.link(to) !== null)
    return { kind: "away", machine: to, about: address };
  return {
    kind: "refused",
    refusal: refusal(
      {
        kind: "unknown",
        closest: closest(address.machine, [
          options.machine,
          ...options.linked(),
        ]),
      },
      `Tend links no machine ${address.machine}, so ${unlinkedWords(name)}`,
    ),
  };
};

const unlinkedAbout = (
  name: ProcedureName,
  tendy: TendyId,
  runsOn: MachineId,
  here: MachineId,
): string =>
  `${name} is about ${tendy}, which runs on ${runsOn}, and ${here} has no link to ${runsOn}: only the machine you sit at links every machine, so ask it there`;

export type Hosting =
  | { readonly kind: "here" }
  | { readonly kind: "away"; readonly machine: MachineId }
  | { readonly kind: "unreached"; readonly refusal: Refusal };

export const hostingOf = (
  name: ProcedureName,
  tendy: TendyId,
  options: Pick<RouteOptions, "machine" | "host" | "link">,
): Hosting => {
  const at = options.host(tendy);
  if (at.kind === "here") return { kind: "here" };
  if (at.kind === "ended" && !TO_THE_ARCHIVE.includes(name))
    return { kind: "unreached", refusal: endedRefusal(at.name, at.machine) };
  if (options.link(at.machine) === null)
    return {
      kind: "unreached",
      refusal: refusal(
        "unreachable",
        unlinkedAbout(name, tendy, at.machine, options.machine),
      ),
    };
  return { kind: "away", machine: at.machine };
};

const targetOf = (
  name: ProcedureName,
  input: unknown,
  options: RouteOptions,
): Target => {
  const resolved = addressOf(name, input, options.root);
  if (resolved.kind === "unheard")
    return {
      kind: "refused",
      refusal: refusal({ kind: "unknown", closest: [] }, resolved.why),
    };
  const address = resolved.address;
  if (address.kind === "kept") {
    const keeper = options.keeps(address.what, address.id);
    return keeper === null || keeper === options.machine
      ? HERE
      : { kind: "away", machine: keeper, about: address };
  }
  if (address.kind === "machine") return machineTarget(name, address, options);
  if (address.kind !== "tendy") return HERE;
  const hosting = hostingOf(name, address.tendy, options);
  if (hosting.kind === "here") return HERE;
  return hosting.kind === "unreached"
    ? { kind: "refused", refusal: hosting.refusal }
    : { kind: "away", machine: hosting.machine, about: address };
};

const UNANSWERED: readonly MachineReason["kind"][] = [
  "unreachable",
  "signedOut",
  "deadline",
];

const unanswered = (refusing: Refusal): boolean =>
  refusing.kind.kind === "machine" &&
  UNANSWERED.includes(refusing.kind.fault.reason.kind);

const answeredAs = (name: ProcedureName, refusing: Refusal): Tried => ({
  kind: "answered",
  read: refusedAs(name, refusing),
});

const landsOnce = (name: ProcedureName, input: Json): boolean => {
  if (name !== "mail.deliver") return false;
  const read = decodeWith(mailing, input);
  return read.kind === "decoded" && read.value.key !== null;
};

const refusedThereIn = (refusing: Refusal, why: string): boolean =>
  refusing.kind.kind === "machine" &&
  refusing.kind.fault.reason.kind === "refused" &&
  refusing.kind.fault.reason.why === why;

const refusedIn = (read: Read<unknown>): boolean =>
  read.kind === "refused" ||
  (read.kind === "read" &&
    isRecord(read.answer) &&
    read.answer.kind === "refused");

const nextCallReads = (
  name: ProcedureName,
  input: unknown,
  toolChangesNoneOfIt: RouteOptions["toolChangesNoneOfIt"],
): boolean => {
  const { changes } = PROCEDURES[name];
  return changes === "asItsTool"
    ? !toolChangesNoneOfIt((input as InputOf<"tools.run">).call)
    : changes === "whatTheNextCallReads";
};

const LIMITED: Partial<Record<ProcedureName, number>> = {
  "tendy.options": FAR_READ_MS,
  "tendy.pick": FAR_CALL_MS,
  "tendies.picks": FAR_READ_MS,
  "tendies.told": FAR_READ_MS,
  "overlay.forget": FAR_READ_MS,
  "resources.read": FAR_READ_MS,
  "settings.change": FAR_CALL_MS,
  "tools.run": FAR_CALL_MS,
};

const tried = async (
  handler: Handler,
  target: Target,
  id: string,
  input: unknown,
  as: Caller,
  signal: AbortSignal,
  options: RouteOptions,
): Promise<Tried> => {
  if (target.kind === "here")
    return { kind: "answered", read: await handler.run(input, as, signal) };
  if (target.kind === "refused")
    return answeredAs(handler.name, target.refusal);
  const reached = options.link(target.machine);
  if (handler.name === "tendies.start" && reached !== null) {
    const there = await asksFirst(reached, target.machine, options, signal);
    if (there.kind === "older")
      return answeredAs(
        handler.name,
        refusal("unreachable", asksNotWords(target.machine)),
      );
    if (there.kind === "unsaid" && there.starts)
      return { kind: "starting", refusal: there.refusal };
    if (there.kind === "unsaid")
      return unanswered(there.refusal)
        ? { kind: "silent", refusal: there.refusal }
        : answeredAs(handler.name, there.refusal);
  }
  const sent = await forwarded(
    reached,
    target.machine,
    id,
    handler.name,
    input as Json,
    handOf(as),
    signal,
    readOf(
      peerRows(
        handler.name,
        PROCEDURES[handler.name].answer as Decoder<unknown>,
        options.jobOf,
      ),
    ),
    { clock: options.clock, limitMs: LIMITED[handler.name] ?? null },
  );
  if (sent.kind === "answered") return { kind: "answered", read: sent.value };
  const starting = refusedThereIn(sent.refusal, startingWords(handler.name));
  const unread = refusedThereIn(
    sent.refusal,
    unreadWords(target.machine, options.machine),
  );
  if ((starting || unread) && landsOnce(handler.name, input as Json))
    return { kind: "notTaken", refusal: sent.refusal };
  if (starting) return { kind: "starting", refusal: sent.refusal };
  return reached !== null && unanswered(sent.refusal)
    ? { kind: "silent", refusal: sent.refusal }
    : answeredAs(handler.name, sent.refusal);
};

// The answer waits here and not in tried, so the time it waits is never counted as the machine not answering.
const onceListed = async (
  name: ProcedureName,
  target: Target,
  input: unknown,
  answer: Tried,
  as: Caller,
  signal: AbortSignal,
  options: RouteOptions,
): Promise<void> => {
  if (
    target.kind !== "away" ||
    answer.kind !== "answered" ||
    answer.read.kind !== "read" ||
    refusedIn(answer.read) ||
    !nextCallReads(name, input, options.toolChangesNoneOfIt)
  )
    return;
  await options.keepStarted(name, target.machine, answer.read.answer, as);
  const listed = await options.readAfter(target.machine, signal);
  if (listed || signal.aborted || options.life.aborted) return;
  options.report(
    `${target.machine} answered ${name}, and what is shown of ${target.machine} here may be from before it`,
    new Error(`${target.machine} has not been listed since`),
  );
};

type KeptIn = Keeping | { readonly kind: "unwritten"; readonly why: string };

const keptIn = async (
  call: Asked,
  underWay: UnderWay | null,
  options: RouteOptions,
): Promise<KeptIn> => {
  try {
    return await options.waits.keep(call, underWay);
  } catch (error) {
    return { kind: "unwritten", why: String(error) };
  }
};

const askedOf = (
  name: KeptName,
  id: string,
  input: unknown,
  as: Caller,
  machine: MachineId,
  about: Address,
): Asked => ({
  id,
  procedure: name,
  about,
  input: withoutScreen(name, input as Json),
  hand: handOf(as),
  machine,
});

export type Unwritten =
  | { readonly kind: "hidden"; readonly what: string }
  | { readonly kind: "unlisted" };

export const notWritten = (machine: MachineId, unwritten: Unwritten): string =>
  unwritten.kind === "hidden"
    ? `the link to ${machine} gave no answer, and ${unwritten.what} is never written down to be sent later: send it again once ${machine} is linked`
    : `the link to ${machine} gave no answer, and the card this answers is no longer listed from ${machine}, so the answer is not written down to be sent later`;

const kept = async (
  name: KeptName,
  id: string,
  input: unknown,
  as: Caller,
  machine: MachineId,
  about: Address,
  secret: Unwritten | null,
  options: RouteOptions,
): Promise<Read<unknown>> => {
  if (secret !== null)
    return refusedAs(name, refusal("unreachable", notWritten(machine, secret)));
  const keeping = await keptIn(
    askedOf(name, id, input, as, machine, about),
    null,
    options,
  );
  if (keeping.kind === "unwritten")
    return refusedAs(
      name,
      refusal(
        "unreachable",
        `the link to ${machine} gave no answer, and this daemon's state document did not keep ${name} to ask again: ${keeping.why}`,
      ),
    );
  if (keeping.kind === "full")
    return refusedAs(
      name,
      refusal(
        "unreachable",
        `the link to ${machine} gave no answer, and ${keeping.waiting} calls already wait for ${machine}, as many as this daemon keeps for one machine, so ${name} is not kept`,
      ),
    );
  return { kind: "waits", id, machine };
};

const isCut = (state: LinkState): boolean =>
  state.kind === "down" || state.kind === "signed-out";

export const cutOff = (reached: Link | null): boolean =>
  reached !== null && isCut(reached.state());

const cutWhileAsked = (
  reached: Link | null,
  signal: AbortSignal,
): Promise<"late"> =>
  new Promise((resolve) => {
    if (reached === null) return;
    if (isCut(reached.state())) return resolve("late");
    reached.watch((state) => {
      if (isCut(state)) resolve("late");
    }, signal);
  });

const waitsAlready = (machine: MachineId, options: RouteOptions): boolean => {
  const reached = options.link(machine);
  return (
    reached !== null &&
    (options.waits.holds(machine) || reached.state().kind !== "connected")
  );
};

const keptOrTried = async (
  handler: Handler,
  input: unknown,
  as: Caller,
  signal: AbortSignal,
  options: RouteOptions,
): Promise<Read<unknown>> => {
  const name = handler.name as KeptName;
  const target = targetOf(name, input, options);
  const id = options.ids.mint();
  const secret = options.neverWritten(name, input);
  if (target.kind === "away" && waitsAlready(target.machine, options))
    return kept(
      name,
      id,
      input,
      as,
      target.machine,
      target.about,
      secret,
      options,
    );
  const stop = new AbortController();
  const asked = tried(
    handler,
    target,
    id,
    input,
    as,
    AbortSignal.any([signal, stop.signal]),
    options,
  );
  if (target.kind === "away" && secret === null) {
    const watching = new AbortController();
    const late = await within<Tried | "late">(
      options.clock,
      FAR_READ_MS,
      Promise.race([
        asked,
        cutWhileAsked(options.link(target.machine), watching.signal),
      ]),
      () => "late",
    ).finally(() => watching.abort());
    if (late === "late") {
      const call = askedOf(name, id, input, as, target.machine, target.about);
      const keeping = await keptIn(call, { answer: asked, stop }, options);
      if (keeping.kind === "kept")
        return { kind: "waits", id, machine: target.machine };
    }
  }
  const answer = await asked;
  await onceListed(name, target, input, answer, as, signal, options);
  if (answer.kind === "answered") return answer.read;
  if (answer.kind === "starting") return refusedAs(name, answer.refusal);
  const next = answer.kind === "notTaken" ? options.ids.mint() : id;
  return target.kind === "away"
    ? kept(name, next, input, as, target.machine, target.about, secret, options)
    : refusedAs(name, answer.refusal);
};

const WRITES_UNKEPT: readonly ProcedureName[] = [
  "words.press",
  "boards.discard",
  "boards.lock",
  "boards.layout",
  "boards.press",
  "boards.tell",
  "tendies.keepDraft",
  "tendies.replaceDraft",
  "tendies.withdraw",
  "tendies.steer",
  "files.begin",
  "files.append",
  "files.complete",
  "files.stop",
  "files.discard",
  "shares.receive",
  "shares.begin",
  "shares.append",
  "shares.complete",
  "shares.stop",
  "shares.media",
];

const writes = (name: ProcedureName): boolean =>
  PROCEDURES[name].silent === "kept" || WRITES_UNKEPT.includes(name);

const movingWhy = (
  name: ProcedureName,
  input: unknown,
  options: RouteOptions,
): string | null => {
  if (!writes(name)) return null;
  const resolved = addressOf(name, input, options.root);
  const about =
    resolved.kind === "address"
      ? aboutOf(resolved.address, options.keptFor)
      : null;
  return about === null ? null : options.moving(about);
};

const routed = (handler: Handler, options: RouteOptions): Handler => ({
  name: handler.name,
  opens: handler.opens,
  run: async (input, as, signal) => {
    const moving = movingWhy(handler.name, input, options);
    if (moving !== null)
      return refusedAs(handler.name, refusal("invalid", moving));
    if (PROCEDURES[handler.name].silent === "kept")
      return keptOrTried(handler, input, as, options.life, options);
    const target = targetOf(handler.name, input, options);
    const heldHere =
      target.kind === "away"
        ? await options.heldHere(
            handler.name,
            input,
            cutOff(options.link(target.machine)) ? "cut" : "up",
          )
        : null;
    if (heldHere !== null) return heldHere;
    const answer = await tried(
      handler,
      target,
      options.ids.mint(),
      input,
      as,
      signal,
      options,
    );
    if (
      handler.name === "settings.change" &&
      target.kind === "away" &&
      target.about.kind === "tendy" &&
      answer.kind === "answered" &&
      answer.read.kind === "read"
    ) {
      const reply = answer.read.answer;
      if (
        isRecord(reply) &&
        reply.kind === "done" &&
        isRecord(reply.done) &&
        Object.hasOwn(reply.done, "savedHome")
      ) {
        const { savedHome, ...done } = reply.done;
        const accepted =
          as.kind === "app" &&
          target.about.tendy === options.root() &&
          (await options.savedHome?.(
            target.machine,
            target.about.tendy,
            savedHome,
          ));
        if (!accepted)
          await onceListed(
            handler.name,
            target,
            input,
            answer,
            as,
            signal,
            options,
          );
        return { kind: "read", answer: { kind: "done", done } };
      }
    }
    await onceListed(handler.name, target, input, answer, as, signal, options);
    return answer.kind === "answered"
      ? answer.read
      : refusedAs(handler.name, answer.refusal);
  },
});

export const askedAgain =
  (handlers: readonly Handler[], options: RouteOptions): AskAgain =>
  async (call, signal) => {
    const as = callerOf(call.hand, ASKED, null, "here");
    const door = doorOf(handlers, call.procedure, as);
    if (door.kind !== "open")
      return answeredAs(
        call.procedure,
        refusal(
          "invalid",
          `${call.procedure} is not asked again here in the hand of ${call.hand.kind}`,
        ),
      );
    const read = decodeWith(
      PROCEDURES[call.procedure].input as Decoder<unknown>,
      call.input,
    );
    if (read.kind === "refused")
      return answeredAs(
        call.procedure,
        refusal(
          "invalid",
          `${call.procedure} was kept with something it no longer reads: ${read.why}`,
        ),
      );
    return tried(
      door.handler,
      targetOf(call.procedure, read.value, options),
      call.id,
      read.value,
      as,
      signal,
      options,
    );
  };

export const route = (
  handlers: readonly Handler[],
  options: RouteOptions,
): readonly Handler[] => handlers.map((handler) => routed(handler, options));

type Peers = {
  readonly machine: MachineId;
  readonly hosts: (tendy: TendyId) => boolean;
  readonly root: () => TendyId | null;
};

export type PeerOptions = Peers & {
  /** Whether that garden is still on the machine the person sits at. */
  readonly satAt: (garden: TendyId) => boolean;
  readonly keptFor: (what: Kept, id: string) => TendyId | null;
  /** Whether a toolkit started this Tendy to help it, as Safety does its reviewer. */
  readonly helper: (tendy: TendyId) => boolean;
};

const PEER_FORWARDS =
  "a peer forwards only what is about a Tendy this machine hosts";

const aboutRefusal = (
  name: string,
  about: TendyId,
  { machine, hosts }: Peers,
): string | null =>
  hosts(about)
    ? null
    : `${machine} hosts no Tendy ${about}, so it answers no ${name} about it from a peer: ${PEER_FORWARDS}`;

const aboutOf = (
  address: Address,
  keptFor: PeerOptions["keptFor"],
): TendyId | null => {
  if (address.kind === "tendy") return address.tendy;
  return address.kind === "kept" ? keptFor(address.what, address.id) : null;
};

const peerRefusal = (
  name: ProcedureName,
  input: unknown,
  as: Caller,
  options: PeerOptions,
): string | null => {
  const { machine, keptFor } = options;
  const resolved = addressOf(name, input, options.root);
  if (resolved.kind === "unheard") return resolved.why;
  const address = resolved.address;
  if (address.kind === "machine")
    return address.machine === machine
      ? null
      : `${machine} answers no ${name} about ${address.machine} from a peer: what is about a machine is answered by that machine`;
  const about = aboutOf(address, keptFor);
  if (about !== null) {
    if (
      address.kind === "kept" &&
      address.what === "ask" &&
      isFromHere(as) &&
      options.satAt(about)
    )
      return null;
    return aboutRefusal(name, about, options);
  }
  if (address.kind === "kept")
    return `${machine} keeps no ${address.what} ${address.id}, so it answers no ${name} about it from a peer: ${PEER_FORWARDS}`;
  return `${machine} answers no ${name} from a peer: it is about the ${address.kind}, and ${PEER_FORWARDS}`;
};

const handsItSomething = (name: ProcedureName): boolean =>
  name === "asks.answer" ||
  ["talks", "picksWhatIsOffered", "mailsATendy"].includes(
    PROCEDURES[name].personAt,
  );

const helperRefusal = (
  name: ProcedureName,
  input: unknown,
  as: Caller,
  { root, keptFor, helper }: PeerOptions,
): string | null => {
  if (isFromHere(as) || !handsItSomething(name)) return null;
  const resolved = addressOf(name, input, root);
  const about =
    resolved.kind === "unheard" ? null : aboutOf(resolved.address, keptFor);
  return about !== null && helper(about) ? HELPER_UNREACHED : null;
};

export const forPeers = (
  handlers: readonly Handler[],
  options: PeerOptions,
): readonly Handler[] =>
  handlers.map((handler) => ({
    name: handler.name,
    opens: handler.opens,
    run: async (input, as, signal) => {
      const why =
        peerRefusal(handler.name, input, as, options) ??
        helperRefusal(handler.name, input, as, options);
      return why === null
        ? handler.run(input, as, signal)
        : refusedAs(handler.name, refusal("denied", why));
    },
  }));
