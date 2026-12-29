import {
  plainShowing,
  closest,
  decodeWith,
  placeWordsOf,
  isRecord,
  list,
  struct,
  TendyId,
  text,
  union,
  words,
  startingWords,
  type Answer,
  type Json,
  type MoveChoice,
  type Showing,
} from "../../../../packages/protocol/src/index";
import {
  doneAll,
  queued,
  refusal,
  refused,
} from "../../../../packages/tend/src/answers";
import {
  sleep,
  type Clock,
  type Files,
  type Ids,
  type MachineId,
} from "../../../../packages/world/src/index";
import type { Asks } from "../asks/index";
import type { Link } from "../link/index";
import { unservedWords } from "../machines/forwarded";
import type { Report } from "../scope/task";
import {
  HOME_PART,
  travellingSettings,
  type SecretGiven,
} from "../settings/index";
import { parsePartKey, type PartKey, type Writer } from "../state/index";
import { installHome } from "./home-install";
import { serially } from "../scope/serial";
import {
  asideFolderOf,
  climbs,
  crossesHome,
  sentCodec,
  sentOnWire,
  stampCodec,
  type HomeCopy,
  type Sent,
  type SentPart,
} from "./home-copy";
import {
  NONE_HELD,
  type About,
  type HomeEvent,
  type Message,
  type Outgoing,
  type Said,
  type Stamp,
  type Told,
} from "./home-rule";
import {
  HOME_IN_A_TURN,
  homeAlreadyMovingWords,
  homeChoosesWords,
  homeThereWords,
  type HomeMoving,
  type HomeRefusal,
  type HomeTaking,
  type Tendies,
} from "./index";

export const FAR_HOME = "tendies.takeHome";

export const FAR_HOME_BACK = "tendies.callBackHome";

export const FAR_HOME_COPY = "tendies.keepHome";

const SENT_UNREAD = "what was sent does not read";

export const MOVE_AGAIN_MS = 60_000;

export const ASK_DEADLINE_MS = 15_000;

export const TAKE_DEADLINE_MS = 300_000;

export const HOME_NOT_MOVING =
  "Home is not moving, so there is nothing to stop.";

export const HOME_NOT_HERE =
  "Home does not run here, so nothing was moved: a move goes to the machine Home runs on, and this is not it.";

export const homeNotMovingWords = (on: string): string =>
  `Home is not moving: it runs on ${placeWordsOf(on)}, so there is nothing to stop.`;

export const stopUnansweredWords = (to: string): string =>
  `The move still waits: ${placeWordsOf(to)} does not answer, so it cannot say whether it took Home.`;

export const leftUnheldWords = (to: string, here: string): string =>
  `Home stays on ${placeWordsOf(here)} and takes turns there again: ${placeWordsOf(to)} no longer holds it, so there is nothing to leave there.`;

export const leaveUnansweredWords = (to: string, here: string): string =>
  `Home is not left on ${placeWordsOf(to)} yet, because ${placeWordsOf(to)} does not answer now: press Leave again once it is connected, or keep Home on ${placeWordsOf(here)}.`;

export const unlinkMovingWords = (to: string): string =>
  `Home is moving to ${placeWordsOf(to)}, so it stays linked: stop the move on its row first, then unlink it.`;

type TakeRefusal = HomeRefusal | "behind";

type CallBack = { readonly from: string; readonly message: Message };

const saidCodec = union<Said>({
  holds: { at: stampCodec },
  none: { seen: stampCodec },
});

const aboutCodec = struct<About>({ home: TendyId, said: saidCodec });

const messageCodec = union<Message>({
  take: { home: TendyId, at: stampCodec },
  stop: { home: TendyId, at: stampCodec },
  hello: { home: TendyId, said: saidCodec },
});

const callBackCodec = struct<CallBack>({ from: text, message: messageCodec });

type Took =
  | {
      readonly kind: "taken";
      readonly about: About;
      readonly missing: readonly string[];
    }
  | {
      readonly kind: "refused";
      readonly about: About;
      readonly why: TakeRefusal;
    };

const tookCodec = union<Took>({
  taken: { about: aboutCodec, missing: list(text) },
  refused: {
    about: aboutCodec,
    why: words<TakeRefusal>(["another", "unread", "turn", "behind"]),
  },
});

export type HomeMoveOptions = {
  readonly machine: MachineId;
  readonly roster: Pick<
    Tendies,
    "homeMoving" | "homeHeld" | "homeStill" | "homeStep" | "homeOn" | "root"
  >;
  readonly copy: Pick<HomeCopy, "keysOf" | "payloadOf" | "send" | "read">;
  readonly asks: () => Pick<Asks, "took" | "gave" | "showAs"> | null;
  readonly writer: Writer;
  readonly files: Pick<
    Files,
    | "read"
    | "list"
    | "kind"
    | "writePrivate"
    | "createDirAll"
    | "remove"
    | "rename"
  >;
  readonly conversations: string;
  readonly pages: string;
  readonly holdingPages: <T>(work: () => Promise<T>) => Promise<T>;
  readonly link: (machine: MachineId) => Link | null;
  readonly linked: () => readonly MachineId[];
  readonly secrets: () => readonly SecretGiven[];
  readonly ids: Ids;
  readonly clock: Clock;
  readonly listed: (
    machine: MachineId,
    signal: AbortSignal,
  ) => Promise<boolean>;
  readonly report: Report;
};

export type HomeMoves = {
  move(to: string, signal: AbortSignal): Promise<Answer>;
  take(input: Json, sender: MachineId): Promise<Json>;
  stop(choice: MoveChoice, signal: AbortSignal): Promise<Answer>;
  claim(): Promise<Answer>;
  callBack(input: Json, sender: MachineId): Promise<Json>;
  follow(
    connected: (heard: () => void, signal: AbortSignal) => void,
    signal: AbortSignal,
  ): Promise<void>;
};

type Ran = {
  readonly told: Told;
  readonly why: string | null;
  readonly missing: readonly string[];
};

type Refusing = { readonly told: "refused"; readonly why: HomeRefusal };

type Heard =
  | {
      readonly kind: "answered";
      readonly reply: About;
      readonly why: string | null;
      readonly missing: readonly string[];
    }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "silent" }
  | { readonly kind: "unsent"; readonly why: string | null };

const NOTHING: Ran = { told: "none", why: null, missing: [] };

const allOf = (words: readonly string[]): string =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

export const secretsAgainWords = (
  to: string,
  labels: readonly string[],
): string =>
  `Secrets never cross between machines, so give ${labels.length === 1 ? "this one" : "these"} again on ${placeWordsOf(to)} for Home to use there: ${allOf(labels)}. ${labels.length === 1 ? "It stays" : "They stay"} given on the machine Home left.`;

export const homeUnlinkedWords = (to: string): string =>
  `Home stays where it runs: Tend links no machine ${placeWordsOf(to)}.`;

export const homeUnansweredWords = (to: string): string =>
  `Home stays where it runs: ${placeWordsOf(to)} does not answer, so move Home once it is connected again.`;

export const homeWaitsWords = (to: string): string =>
  `${placeWordsOf(to)} to answer: Home rests where it runs without taking a turn until then, and moves as soon as it answers`;

export const homeUnreadWords = (to: string): string =>
  `Home's conversation to be read again where Home runs, which failed when it was sent: Home rests there without taking a turn, and is sent to ${placeWordsOf(to)} on the next try`;

export const NO_COPY_HERE =
  "No copy of Home is kept here, so Home cannot move here until the machine it runs on answers.";

const asideLook = (folder: string): Showing =>
  plainShowing(
    `home-aside-${folder}`,
    "What Home said on the machine it ran on, after its copy here, is set aside there.",
    `Home now runs here, from the copy of Home kept here. When the machine Home ran on answers again, what Home said there after that copy is set aside on it, in ${folder} in Tend's state folder.`,
  );

export const homeOlderWords = (to: string): string =>
  `Home stays where it runs: ${placeWordsOf(to)} runs an older Tend that cannot take Home, so update Tend there first, then move Home again.`;

export const homeUntakenWords = (to: string): string =>
  `Home stays where it runs: ${placeWordsOf(to)} could not take it, so nothing was moved. What it answered is in Tend's report.`;

export const homeStoppedThereWords = (to: string): string =>
  `Home stays where it runs: this move was stopped before it reached ${placeWordsOf(to)}.`;

export const homeRefusedThereWords = (to: string, why: TakeRefusal): string => {
  if (why === "another")
    return `Home stays where it runs: ${placeWordsOf(to)} runs a Home of its own, so it takes no other.`;
  if (why === "unread")
    return `Home stays where it runs: ${placeWordsOf(to)} could not read what was sent, so nothing was moved.`;
  return homeStoppedThereWords(to);
};

const unservedBy = (name: string, why: string): boolean =>
  why.startsWith(`${unservedWords(name)}:`);

export const homeRunsElsewhereWords = (on: string): string =>
  `Home runs on ${placeWordsOf(on)}, so nothing of it is written here.`;

export const homeWritesGate =
  (
    roster: Pick<Tendies, "root" | "homeOn" | "homeStill" | "withHome">,
    machine: string,
  ) =>
  (key: PartKey, value: Json | null, was: Json | null): string | null => {
    const root = roster.root();
    if (root === null || !crossesHome(root, key, value ?? was, roster.withHome))
      return null;
    const on = roster.homeOn();
    if (on === machine || on === null) return roster.homeStill(root);
    return value === null ? null : homeRunsElsewhereWords(on);
  };

export const homeGated = (
  writer: Writer,
  refusal: (
    key: PartKey,
    value: Json | null,
    was: Json | null,
  ) => string | null,
): Writer => ({
  ...writer,
  commit: (change) =>
    writer.commit((doc) => {
      const changed = change(doc);
      const why = [...changed]
        .map(([key, value]) => refusal(key, value, doc.part(key)))
        .find((one) => one !== null);
      if (why !== undefined && why !== null) throw new Error(why);
      return changed;
    }),
});

export const homeMoves = (options: HomeMoveOptions): HomeMoves => {
  const { machine, roster, copy, report } = options;
  const { keysOf } = copy;
  const serial = serially();

  const deadline = (
    ms: number,
    signal: AbortSignal,
  ): { readonly signal: AbortSignal; readonly done: () => void } => {
    const ended = new AbortController();
    const end = (): void => ended.abort();
    signal.addEventListener("abort", end, { once: true });
    const timer = options.clock.setTimeout(end, ms);
    return {
      signal: ended.signal,
      done: () => {
        options.clock.clearTimeout(timer);
        signal.removeEventListener("abort", end);
      },
    };
  };

  const asked = async (
    link: Link,
    name: string,
    input: Json,
    ms: number,
    signal: AbortSignal,
  ): Promise<Heard | { readonly kind: "value"; readonly value: Json }> => {
    const timed = deadline(ms, signal);
    const forwarded = await link
      .request(options.ids.mint(), { kind: "tend" }, name, input, timed.signal)
      .catch(() => null);
    timed.done();
    if (forwarded === null) return { kind: "silent" };
    if (
      forwarded.kind === "fault" &&
      (link.state().kind !== "connected" ||
        forwarded.fault.reason === startingWords(name))
    )
      return { kind: "silent" };
    if (forwarded.kind === "fault")
      return { kind: "refused", why: forwarded.fault.reason };
    return { kind: "value", value: forwarded.value };
  };

  const tookHeard = (to: string, value: Json): Heard => {
    const read = decodeWith(tookCodec, value);
    if (read.kind === "refused") {
      report(
        `reading what ${placeWordsOf(to)} answered to Home's move`,
        new Error(read.why),
      );
      return { kind: "refused", why: homeUntakenWords(to) };
    }
    const took = read.value;
    if (took.kind === "taken")
      return {
        kind: "answered",
        reply: took.about,
        why: null,
        missing: took.missing,
      };
    return {
      kind: "answered",
      reply: took.about,
      why: homeRefusedThereWords(to, took.why),
      missing: [],
    };
  };

  const sentTake = async (
    link: Link,
    to: string,
    at: Stamp,
    signal: AbortSignal,
  ): Promise<Heard> => {
    const payload = await copy.payloadOf(at).catch((error: unknown) => {
      report(`reading Home to send it to ${placeWordsOf(to)}`, error);
      return undefined;
    });
    if (payload === undefined)
      return { kind: "unsent", why: homeUnreadWords(to) };
    if (payload === null) return { kind: "unsent", why: null };
    const heard = await asked(
      link,
      FAR_HOME,
      sentOnWire(payload),
      TAKE_DEADLINE_MS,
      signal,
    );
    if (heard.kind === "value") return tookHeard(to, heard.value);
    if (heard.kind !== "refused") return heard;
    if (unservedBy(FAR_HOME, heard.why) || heard.why.includes(SENT_UNREAD))
      return { kind: "refused", why: homeOlderWords(to) };
    report(`moving Home to ${placeWordsOf(to)}`, new Error(heard.why));
    return { kind: "refused", why: homeUntakenWords(to) };
  };

  const sentBack = async (
    link: Link,
    send: Outgoing,
    signal: AbortSignal,
  ): Promise<Heard> => {
    const input: CallBack = { from: machine, message: send.message };
    const heard = await asked(
      link,
      FAR_HOME_BACK,
      input as unknown as Json,
      ASK_DEADLINE_MS,
      signal,
    );
    if (heard.kind === "refused" && unservedBy(FAR_HOME_BACK, heard.why))
      return send.message.kind === "stop"
        ? {
            kind: "answered",
            reply: {
              home: send.message.home,
              said: { kind: "none", seen: send.message.at },
            },
            why: null,
            missing: [],
          }
        : heard;
    const told = send.asking !== "follow";
    if (heard.kind === "refused" && told)
      report(
        `asking ${placeWordsOf(send.to)} where Home stands`,
        new Error(heard.why),
      );
    if (heard.kind !== "value") return heard;
    const read = decodeWith(aboutCodec, heard.value);
    if (read.kind === "decoded")
      return { kind: "answered", reply: read.value, why: null, missing: [] };
    if (told)
      report(
        `reading what ${placeWordsOf(send.to)} answered about Home`,
        new Error(read.why),
      );
    return { kind: "refused", why: read.why };
  };

  const ranOf = (ran: Ran | Refusing): Ran =>
    ran.told === "refused" ? NOTHING : ran;

  const run = async (
    event: HomeEvent,
    taking: HomeTaking | null,
    signal: AbortSignal,
  ): Promise<Ran | Refusing> => {
    const result = await roster.homeStep(event, taking, keysOf);
    if (result.kind === "refused") return { told: "refused", why: result.why };
    const { stepped, tendy } = result;
    if (stepped.effect === "dropped" && tendy !== null)
      for (const id of [tendy, ...(result.gave ?? [])])
        options.asks()?.gave(id);
    const sent =
      tendy === null
        ? []
        : await Promise.all(
            stepped.sends.map((send) => exchanged(send, signal)),
          );
    return (
      [{ told: stepped.told, why: null, missing: [] }, ...sent].find(
        (one) => one.told !== "none",
      ) ?? NOTHING
    );
  };

  const exchanged = async (
    send: Outgoing,
    signal: AbortSignal,
  ): Promise<Ran> => {
    const base = { to: send.to, asking: send.asking, message: send.message };
    const link = options.link(send.to as MachineId);
    const connected = link !== null && link.state().kind === "connected";
    const heard: Heard = !connected
      ? { kind: "silent" }
      : send.message.kind === "take"
        ? await sentTake(link, send.to, send.message.at, signal)
        : await sentBack(link, send, signal);
    if (heard.kind === "unsent")
      return heard.why === null
        ? NOTHING
        : { told: "waits", why: heard.why, missing: [] };
    if (heard.kind === "silent")
      return ranOf(await run({ kind: "silent", ...base }, null, signal));
    if (heard.kind === "refused")
      return {
        ...ranOf(await run({ kind: "refused", ...base }, null, signal)),
        why: heard.why,
      };
    if (heard.reply.said.kind === "holds")
      await options.listed(send.to as MachineId, signal);
    const ran = ranOf(
      await run(
        { kind: "answered", ...base, reply: heard.reply },
        null,
        signal,
      ),
    );
    if (ran.told === "ended")
      return { ...ran, why: heard.why ?? homeStoppedThereWords(send.to) };
    return { ...ran, missing: heard.missing };
  };

  const stillWords = (): string => {
    const root = roster.root();
    return (root === null ? null : roster.homeStill(root)) ?? HOME_NOT_HERE;
  };

  const movingWords = (moving: HomeMoving): string =>
    moving.mark === "chooses"
      ? homeChoosesWords(moving.to, machine)
      : homeAlreadyMovingWords(moving.to);

  const move = async (asked: string, signal: AbortSignal): Promise<Answer> => {
    const to = asked as MachineId;
    const moving = roster.homeMoving();
    if (moving !== null) return refused("invalid", movingWords(moving));
    if (to === machine) return refused("invalid", homeThereWords(machine));
    const link = options.link(to);
    if (link === null)
      return {
        kind: "refused",
        refusal: refusal(
          {
            kind: "unknown",
            closest: closest(to, [machine, ...options.linked()]),
          },
          homeUnlinkedWords(to),
        ),
      };
    if (link.state().kind !== "connected")
      return refused("unreachable", homeUnansweredWords(to));
    const ran = await serial(() => run({ kind: "press", to }, null, signal));
    if (ran.told === "refused")
      return refused(
        "invalid",
        ran.why === "turn" ? HOME_IN_A_TURN : HOME_NOT_HERE,
      );
    if (ran.told === "moved")
      return ran.missing.length === 0
        ? doneAll({ moved: to })
        : doneAll({ moved: to, secrets: secretsAgainWords(to, ran.missing) });
    if (ran.told === "waits")
      return queued(ran.why ?? homeWaitsWords(to), "delivery");
    if (ran.told === "ended")
      return refused("invalid", ran.why ?? homeStoppedThereWords(to));
    const now = roster.homeMoving();
    if ((ran.told === "moving" || ran.told === "chooses") && now !== null)
      return refused("invalid", movingWords(now));
    if (ran.told === "notHere") return refused("invalid", HOME_NOT_HERE);
    return refused("invalid", stillWords());
  };

  const freed = async (signal: AbortSignal): Promise<boolean> => {
    const timed = deadline(ASK_DEADLINE_MS, signal);
    const late = new Promise<boolean>((resolve) =>
      timed.signal.addEventListener("abort", () => resolve(false), {
        once: true,
      }),
    );
    const free = await Promise.race([serial.drain().then(() => true), late]);
    timed.done();
    return free;
  };

  const stop = async (
    choice: MoveChoice,
    signal: AbortSignal,
  ): Promise<Answer> => {
    const moving = roster.homeMoving();
    const on = roster.homeOn();
    if (moving === null)
      return refused(
        "invalid",
        on === null ? HOME_NOT_MOVING : homeNotMovingWords(on),
      );
    const to = moving.to;
    const unanswered =
      choice === "leave"
        ? leaveUnansweredWords(to, machine)
        : stopUnansweredWords(to);
    const free = await freed(signal);
    if (!free && choice !== "keep") return refused("unreachable", unanswered);
    const work = (): Promise<Ran | Refusing> =>
      run({ kind: choice === "ask" ? "stop" : choice }, null, signal);
    const ran = ranOf(free ? await serial(work) : await work());
    if (ran.told === "took" || ran.told === "chooses")
      return doneAll({ took: to });
    if (ran.told === "stopped") return doneAll({ stopped: to });
    if (ran.told === "kept") return doneAll({ kept: to });
    if (ran.told === "moved") return doneAll({ moved: to });
    if (ran.told === "unanswered") return refused("unreachable", unanswered);
    if (ran.told === "stays")
      return doneAll({ stays: leftUnheldWords(to, machine) });
    const now = roster.homeOn();
    return refused(
      "invalid",
      now === null ? HOME_NOT_MOVING : homeNotMovingWords(now),
    );
  };

  const callBack = async (input: Json, sender: MachineId): Promise<Json> => {
    const read = decodeWith(callBackCodec, input);
    if (read.kind === "refused") throw new Error(`${SENT_UNREAD}: ${read.why}`);
    const { from, message } = read.value;
    if (from !== sender)
      throw new Error(`what ${sender} sent names ${from} as its sender`);
    const result = await roster.homeStep(
      { kind: "received", from, message },
      null,
      keysOf,
    );
    if (
      result.kind === "stepped" &&
      result.stepped.effect === "dropped" &&
      result.tendy !== null
    )
      for (const id of [result.tendy, ...(result.gave ?? [])])
        options.asks()?.gave(id);
    return (
      (result.kind === "refused" ? result.reply : result.stepped.reply) ?? {
        home: message.home,
        said: NONE_HELD,
      }
    );
  };

  const unserved = new Set<string>();

  const kept = async (
    peer: string,
    input: Json,
    signal: AbortSignal,
  ): Promise<Json | null> => {
    const link = options.link(peer as MachineId);
    if (link === null || link.state().kind !== "connected") return null;
    const heard = await asked(
      link,
      FAR_HOME_COPY,
      input,
      TAKE_DEADLINE_MS,
      signal,
    );
    if (
      heard.kind === "refused" &&
      (unservedBy(FAR_HOME_COPY, heard.why) ||
        heard.why.includes("the copy of Home does not read"))
    ) {
      unserved.add(peer);
      report(
        `Home's backup on ${placeWordsOf(peer)} is out of date`,
        new Error("Update Tend there before using its offline copy."),
      );
    }
    return heard.kind === "value" ? heard.value : null;
  };

  let copying = false;

  const copied = async (signal: AbortSignal): Promise<void> => {
    if (copying) return;
    copying = true;
    await copy
      .send(
        options.linked().filter((peer) => !unserved.has(peer)),
        (peer, input) => kept(peer, input, signal),
      )
      .catch((error: unknown) =>
        report("sending a copy of Home to the machines it links", error),
      );
    copying = false;
  };

  const follow = async (
    connected: (heard: () => void, signal: AbortSignal) => void,
    signal: AbortSignal,
  ): Promise<void> => {
    const tryAgain = (): Promise<void> =>
      serial(() =>
        run({ kind: "follow", linked: options.linked() }, null, signal),
      )
        .then(() => void copied(signal))
        .catch((error: unknown) =>
          report(
            "moving Home on, or telling the machines it links where Home stands",
            error,
          ),
        );
    const reconnected = (): Promise<void> => {
      unserved.clear();
      return tryAgain();
    };
    connected(() => void reconnected(), signal);
    await tryAgain();
    while (!signal.aborted) {
      await sleep(options.clock, MOVE_AGAIN_MS, signal).catch(() => undefined);
      if (!signal.aborted) await tryAgain();
    }
  };

  const partsOf = (
    members: readonly TendyId[],
    parts: readonly SentPart[],
  ): ReadonlyMap<PartKey, Json> | null => {
    const kept = new Map<PartKey, Json>();
    for (const part of parts) {
      const key = parsePartKey(part.key);
      if (
        typeof key !== "string" ||
        kept.has(key) ||
        !members.some((id) => crossesHome(id, part.key, part.value))
      )
        return null;
      kept.set(
        key,
        key === HOME_PART ? travellingSettings(part.value) : part.value,
      );
    }
    return kept;
  };

  const taking = async (
    input: Json,
    eventOf: (home: TendyId, sent: Sent) => HomeEvent,
  ): Promise<Took> => {
    const read = decodeWith(sentCodec, input);
    if (read.kind === "refused") throw new Error(`${SENT_UNREAD}: ${read.why}`);
    const sent = read.value;
    const named = decodeWith(
      TendyId,
      isRecord(sent.record) ? sent.record.id : null,
    );
    if (named.kind === "refused")
      throw new Error(`what was sent names no Home: ${named.why}`);
    const tendy = named.value;
    const nothing: About = { home: tendy, said: NONE_HELD };
    const members = [tendy, ...sent.gardens.map((one) => one.id)];
    const parts = partsOf(members, sent.parts);
    if (
      parts === null ||
      [sent, ...sent.gardens].some((one) =>
        one.files.some((file) => climbs(file.path)),
      )
    )
      return { kind: "refused", about: nothing, why: "unread" };
    const result = await roster.homeStep(
      eventOf(tendy, sent),
      {
        sent: sent.record,
        from: sent.from,
        gardens: sent.gardens,
        parts,
        placed: (commit) => installHome(options, tendy, sent, commit),
      },
      keysOf,
    );
    if (result.kind === "refused")
      return {
        kind: "refused",
        about: result.reply ?? nothing,
        why: result.why,
      };
    const about = result.stepped.reply ?? nothing;
    if (result.stepped.effect !== "took")
      return { kind: "refused", about, why: "behind" };
    for (const id of members) await options.asks()?.took(id);
    const given = new Set<string>(options.secrets().map((one) => one.id));
    return {
      kind: "taken",
      about,
      missing: sent.secrets
        .filter((one) => !given.has(one.id))
        .map((one) => one.label),
    };
  };

  const take = async (input: Json, sender: MachineId): Promise<Json> =>
    (await taking(input, (home, sent) => {
      if (sent.from !== sender)
        throw new Error(`${SENT_UNREAD}: incorrect Home sender`);
      return {
        kind: "received",
        from: sent.from,
        message: { kind: "take", home, at: sent.at },
      };
    })) as unknown as Json;

  const claim = async (): Promise<Answer> => {
    const kept = await copy.read();
    if (kept === null) return refused("invalid", NO_COPY_HERE);
    const took = await serial(() =>
      taking(kept.home as unknown as Json, (home, sent) => ({
        kind: "claim",
        home,
        copy: sent.at,
        by: machine,
      })),
    );
    if (took.kind === "refused")
      return refused(
        "invalid",
        took.why === "another"
          ? homeRefusedThereWords(machine, "another")
          : homeThereWords(machine),
      );
    const held = roster.homeHeld();
    if (held !== null)
      await options
        .asks()
        ?.showAs(
          held.tendy,
          asideLook(asideFolderOf(kept.home.at)),
          "reminder",
        );
    return took.missing.length === 0
      ? doneAll({ claimed: machine })
      : doneAll({
          claimed: machine,
          secrets: secretsAgainWords(machine, took.missing),
        });
  };

  return { move, take, stop, claim, callBack, follow };
};
