import {
  decodeWith,
  DIALING_MACHINE,
  isRecord,
  KEPT_NAMES,
  onlyWhereTheySit,
  placeWordsOf,
  PROCEDURES,
  startingWords,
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
import { refused } from "../../../../packages/tend/src/answers";
import { peerProcedure, socketProcedure, unservedWords } from "./forwarded";
import { doneHereWords, isFromHere } from "./from-here";
import type { Report } from "../scope/task";
import {
  ASKED,
  doorOf,
  type Caller,
  type CameFrom,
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
import { linesFor } from "./said-rows";

export type Procedure = (
  by: Hand,
  input: Json,
  signal: AbortSignal,
  from: MachineId,
) => ReturnType<Served["call"]>;

type Answered = ReturnType<Served["call"]>;

const failed = (why: string): Answered =>
  Promise.resolve({ kind: "failed", why });

export const callerOf = (
  by: Hand,
  made: Made,
  claim: Claim | null,
  from: CameFrom,
): Exclude<Caller, { readonly kind: "tendy" }> =>
  by.kind === "person"
    ? { kind: "app", made, claim, from }
    : { kind: "runtime", hand: by, made, claim, from };

const unrelayed = (procedure: ProcedureName, as: Caller): string | null =>
  as.kind === "app" &&
  !isFromHere(as) &&
  onlyWhereTheySit(PROCEDURES[procedure].personAt)
    ? doneHereWords(procedure)
    : null;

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

const keptNames: readonly string[] = KEPT_NAMES;

const READS_OWN_PAGES: readonly ProcedureName[] = [
  "boards.page",
  "boards.phonePage",
  "boards.pageFile",
  "boards.media",
];

const readsLocalSnapshot = (
  name: ProcedureName,
  by: Hand,
  input: Json,
  from: MachineId,
  listed: ListedHere,
): boolean => {
  if (READS_OWN_PAGES.includes(name)) return true;
  const here = listed.machine;
  if (from !== DIALING_MACHINE || here === DIALING_MACHINE || !isRecord(input))
    return false;
  if (name === "tendy.options" && by.kind === "person" && isRecord(input.of)) {
    const root = listed.homeHere?.();
    const of = input.of;
    return (
      !!root &&
      ((of.kind === "tendy" && of.tendy === root) ||
        (of.kind === "garden" && of.machine === here && of.garden === root))
    );
  }
  if (input.machine !== here) return false;
  return (
    ((name === "daemon.report" || name === "resources.read") &&
      by.kind === "person") ||
    (name === "files.given" && by.kind === "tend")
  );
};

export type ListedHere = {
  readonly machine: MachineId;
  at(): ListedAt;
  homeHere?(): TendyId | null;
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
  const readBy = (from: MachineId, sent: ListedAt): RowsRead => {
    const peer = reads.get(from);
    return peer?.instance === sent.instance ? peer.rows : "runs";
  };
  return {
    call: async (id, by, procedure, input, signal, from, sent) => {
      const as = callerOf(by, ASKED, null, { machine: from });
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
        return linesFor(
          readBy(from, sent),
          procedure,
          await own(by, input, signal, from),
        );
      }
      const unserved = (): Answered =>
        failed(
          `${unservedWords(procedure)}: it serves ${Object.keys(procedures).join(", ")} and its socket's own procedures`,
        );
      const door = doorOf(socket, socketProcedure(procedure), as);
      if (door.kind === "none") return unserved();
      if (door.kind === "closed") return failed(door.why);
      if (peerProcedure(door.handler.name) !== procedure)
        return {
          kind: "answered",
          value: {
            kind: "read",
            answer: refused(
              { kind: "unknown", closest: [] },
              `Update Tend on ${placeWordsOf(from)} to read or change ordered provider routes.`,
            ),
          },
        };
      const relayed = unrelayed(door.handler.name, as);
      if (relayed !== null) return failed(relayed);
      if (
        !readsLocalSnapshot(door.handler.name, by, input, from, listed) &&
        !(await heldUntilRead(listed, from, sent, signal))
      )
        return failed(unreadWords(listed.machine, from));
      const doubted = unbelieved(by, from, runsOn);
      if (doubted !== null) return failed(doubted);
      const { handler } = door;
      const run = () => answering(handler, as, input, signal);
      const read = readBy(from, sent);
      if (keptNames.includes(handler.name))
        return linesFor(read, procedure, await applied.once(from, id, run));
      return settingsRead(procedure)
        ? rowsFor(read, await run())
        : linesFor(read, procedure, await run());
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
    if (started())
      return served.call(id, by, procedure, input, signal, from, listed);
    const why = startingWords(procedure);
    return keptNames.includes(procedure)
      ? Promise.resolve({ kind: "notRun", why })
      : failed(why);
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
