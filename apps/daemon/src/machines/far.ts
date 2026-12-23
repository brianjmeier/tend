import {
  decodeWith,
  DIALING_MACHINE,
  isRecord,
  placeWordsOf,
  PROCEDURES,
  ROLE_LISTENERS,
  type Decoder,
  type Hand,
  type Json,
  type ProcedureName,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { farEnds } from "../../../../packages/pipe/src/far";
import type { MachineId, World } from "../../../../packages/world/src/index";
import {
  farLink,
  type Answer,
  type Link,
  type LinkCredential,
  type ListedAt,
  type Served,
} from "../link/index";
import { unservedWords } from "./forwarded";
import type { Report } from "../scope/task";
import {
  ASKED,
  doorOf,
  type Caller,
  type Handler,
  type Made,
} from "../serve/index";
import type { Claim } from "../state/index";
import type { Pulse } from "../serve/pulse";
import type { Applied } from "./applied";
import { FAR_LISTED } from "./listings";
import {
  rowsReadOf,
  rowsFor,
  settingsRead,
  type RowsRead,
} from "./settings-rows";

export type Procedure = (
  by: Hand,
  input: Json,
  signal: AbortSignal,
  from: MachineId,
) => ReturnType<Served["call"]>;

type Answered = ReturnType<Served["call"]>;

const failed = (why: string): Answered =>
  Promise.resolve({ kind: "failed", why });

export const callerOf = (by: Hand, made: Made, claim: Claim | null): Caller =>
  by.kind === "person"
    ? { kind: "app", made, claim }
    : { kind: "runtime", hand: by, made, claim };

const RELAYED_ONLY: Readonly<Record<string, (from: MachineId) => string>> = {
  "words.open": (from) =>
    `${from} tried to open a card outside the person's window`,
  "words.press": (from) =>
    `${from} sent a card action outside the person's window, so nothing was pressed`,
  "boards.press": (from) =>
    `${from} sent a press in the person's hand, and a press is the person's only when the machine they sit at relays it from their window: nothing was pressed`,
  "resources.press": (from) =>
    `${from} sent a press in the person's hand, and a press is the person's only when the machine they sit at relays it from their window: nothing was pressed`,
  "gardens.press": (from) =>
    `${from} sent a press in the person's hand, and a press is the person's only when the machine they sit at relays it from their window: nothing was told`,
  "tendies.stopMove": (from) =>
    `${from} sent a stop of Home's move in the person's hand, and a stop is the person's only when the machine they sit at relays it from their window: nothing was stopped`,
  "tendies.moveHome": (from) =>
    `${from} sent a move of Home in the person's hand, and a move is the person's only when the machine they sit at relays it from their window: nothing was moved`,
  "tendies.claimHome": (from) =>
    `${from} sent Move Home here in the person's hand, which is the person's only from the window of the machine they sit at: nothing was moved`,
  "boards.layout": (from) =>
    `${from} asked to change a board layout outside the person’s window.`,
  "boards.again": (from) =>
    `${from} sent Again in the person's hand, and Again is the person's only when the machine they sit at relays it from their window: nothing was read`,
  "boards.tell": (from) =>
    `${from} sent a page's words in the person's hand, and a page sends its words only from the window that shows it, relayed by the machine the person sits at: nothing was sent`,
};

const unrelayed = (
  by: Hand,
  procedure: string,
  from: MachineId,
): string | null => {
  const words = Object.hasOwn(RELAYED_ONLY, procedure)
    ? RELAYED_ONLY[procedure]
    : undefined;
  return by.kind === "person" && words !== undefined && from !== DIALING_MACHINE
    ? words(from)
    : null;
};

export type RunsOn = (tendy: TendyId) => readonly MachineId[];

const unbelieved = (
  by: Hand,
  from: MachineId,
  runsOn: RunsOn,
): string | null => {
  if (by.kind !== "tendy") return null;
  const others = runsOn(by.tendy).filter((on) => on !== from);
  return others.length === 0
    ? null
    : `${from} spoke in the hand of ${by.tendy}, which runs on ${others.join(" and ")}: a Tendy's hand is believed only from the machine that hosts it`;
};

const answering = async (
  handler: Handler,
  as: Caller,
  input: Json,
  signal: AbortSignal,
): Promise<Answer> => {
  const read = decodeWith(
    PROCEDURES[handler.name].input as Decoder<unknown>,
    input,
  );
  if (read.kind === "refused")
    return {
      kind: "failed",
      why: `${handler.name} was sent something it does not read: ${read.why}`,
    };
  return {
    kind: "answered",
    value: (await handler.run(read.value, as, signal)) as unknown as Json,
  };
};

const isKept = (name: ProcedureName): boolean =>
  PROCEDURES[name].silent === "kept";

const readsLocalSnapshot = (
  name: ProcedureName,
  by: Hand,
  input: Json,
  from: MachineId,
  here: MachineId,
): boolean => {
  if (
    from !== DIALING_MACHINE ||
    here === DIALING_MACHINE ||
    !isRecord(input) ||
    input.machine !== here
  )
    return false;
  return (
    ((name === "daemon.report" || name === "resources.read") &&
      by.kind === "person") ||
    (name === "files.given" && by.kind === "tend")
  );
};

export type ListedHere = {
  readonly machine: MachineId;
  at(): ListedAt;
  caughtUp(
    from: MachineId,
    listed: ListedAt,
    signal: AbortSignal,
  ): Promise<boolean>;
};

const LISTED_WAITS_AT_MOST = 3;

const heldUntilRead = async (
  listed: ListedHere,
  from: MachineId,
  sent: ListedAt,
  signal: AbortSignal,
): Promise<boolean> => {
  for (let waits = 0; waits < LISTED_WAITS_AT_MOST; waits += 1) {
    if (await listed.caughtUp(from, sent, signal)) return true;
    if (signal.aborted) return false;
  }
  return false;
};

export const unreadWords = (here: MachineId, from: MachineId): string =>
  `${placeWordsOf(here)} had not yet read what ${placeWordsOf(from)} changed before this was sent, so nothing was done: send it again`;

export const startingWords = (procedure: string): string =>
  `${procedure} did not run: this machine's daemon has not finished starting, so it does not answer this over its link yet`;

export const farServed = (
  procedures: Readonly<Record<string, Procedure>>,
  socket: readonly Handler[],
  frames: Served["frames"],
  runsOn: RunsOn,
  applied: Applied,
  listed: ListedHere,
): Served => {
  const reads = new Map<
    MachineId,
    { readonly instance: string; readonly rows: RowsRead }
  >();
  return {
    call: async (id, by, procedure, input, signal, from, sent) => {
      // The window can review and approve local code. A peer can only
      // supply the draft the window requested, never act as that window.
      if (
        procedure === "code.review" ||
        procedure === "code.decide" ||
        (procedure === "code.draft" && from !== DIALING_MACHINE) ||
        (procedure === "settings.add" &&
          isRecord(input) &&
          input.id === ROLE_LISTENERS &&
          from !== DIALING_MACHINE)
      )
        return failed(
          "Only the computer you sit at can review or approve a code save.",
        );
      const own = Object.hasOwn(procedures, procedure)
        ? procedures[procedure]
        : undefined;
      if (own !== undefined) {
        if (procedure === FAR_LISTED && by.kind === "tend") {
          reads.set(from, {
            instance: sent.instance,
            rows: rowsReadOf(input as Json),
          });
        }
        return own(by, input, signal, from);
      }
      const unserved = (): Answered =>
        failed(
          `${unservedWords(procedure)}: it serves ${Object.keys(procedures).join(", ")} and its socket's own procedures`,
        );
      const as = callerOf(by, ASKED, null);
      const door = doorOf(socket, procedure, as);
      if (door.kind === "none") return unserved();
      if (door.kind === "closed") return failed(door.why);
      const relayed = unrelayed(by, procedure, from);
      if (relayed !== null) return failed(relayed);
      if (
        !readsLocalSnapshot(
          door.handler.name,
          by,
          input,
          from,
          listed.machine,
        ) &&
        !(await heldUntilRead(listed, from, sent, signal))
      )
        return failed(unreadWords(listed.machine, from));
      const doubted = unbelieved(by, from, runsOn);
      if (doubted !== null) return failed(doubted);
      const { handler } = door;
      const peer = reads.get(from);
      if (settingsRead(procedure) && peer?.instance === sent.instance)
        return rowsFor(peer.rows, await answering(handler, as, input, signal));
      return isKept(handler.name)
        ? applied.once(from, id, () => answering(handler, as, input, signal))
        : answering(handler, as, input, signal);
    },
    frames,
    listedAt: listed.at,
  };
};

export const onceStarted = (
  served: Served,
  started: () => boolean,
  ready: Readonly<Record<string, Procedure>>,
): Served => ({
  call: (id, by, procedure, input, signal, from, listed) => {
    const early = Object.hasOwn(ready, procedure)
      ? ready[procedure]
      : undefined;
    if (early !== undefined) return early(by, input, signal, from);
    return started()
      ? served.call(id, by, procedure, input, signal, from, listed)
      : failed(startingWords(procedure));
  },
  frames: served.frames,
  listedAt: served.listedAt,
});

export const ticksOf = (pulse: Pick<Pulse, "after">): Served["frames"] =>
  async function* (from, signal) {
    let seen = from;
    let at = await pulse.after(seen, signal);
    while (at !== null) {
      yield { revision: at, body: null };
      seen = at;
      at = await pulse.after(seen, signal);
    }
  };

export type FarSide = {
  readonly machine: MachineId;
  readonly credential: LinkCredential | null;
  readonly socket: string;
  readonly served: Served;
};

export type Serving =
  | { readonly kind: "serving"; readonly link: Link }
  | { readonly kind: "not-serving"; readonly why: string }
  | { readonly kind: "refused"; readonly why: string };

export const serveFar = async (
  side: FarSide,
  world: Pick<World, "sockets" | "clock">,
  report: Report,
  life: AbortSignal,
): Promise<Serving> => {
  if (side.machine === DIALING_MACHINE)
    return {
      kind: "not-serving",
      why: "the machine you sit at serves no far ends: other machines are reached from it, never the other way",
    };
  if (side.credential === null)
    return {
      kind: "not-serving",
      why: `${side.machine} was handed no link credential when it started, so it serves no far ends`,
    };
  const ends = await farEnds(world, side.socket);
  if (ends.kind !== "serving") return ends;
  life.addEventListener(
    "abort",
    () => {
      void ends
        .close()
        .catch((error: unknown) =>
          report(`the far ends on ${side.socket} would not close`, error),
        );
    },
    { once: true },
  );
  const linked = farLink(
    ends.ends,
    DIALING_MACHINE as MachineId,
    side.credential,
    side.served,
    world,
    report,
    life,
  );
  void linked.served.catch((error: unknown) =>
    report(
      `serving the link from the machine you sit at on ${side.socket} failed`,
      error,
    ),
  );
  return { kind: "serving", link: linked.link };
};
