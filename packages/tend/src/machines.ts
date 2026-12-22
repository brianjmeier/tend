import {
  placeWordsOf,
  type Answer,
  type Json,
  type MachineEntry,
  type MachineReach,
} from "../../protocol/src/index";
import { within, type Timers } from "../../world/src/index";
import { done, refused } from "./answers";
import { FAR_READ_MS } from "./far";
import { choiceRefusal, heldRefusal, type Works } from "./repository";

export type HeldOn = (machine: string) => Promise<Answer>;

type Row =
  | {
      readonly kind: "answers";
      readonly name: string;
      readonly machine: string;
      readonly yours: boolean;
      readonly held: readonly string[];
    }
  | {
      readonly kind: "silent";
      readonly name: string;
      readonly machine: string;
      readonly yours: boolean;
      readonly why: string;
    };

export const reachWords = (reach: MachineReach): string => {
  if (reach.kind === "trying") return "Tend is still reaching it";
  if (reach.kind === "down")
    return `it has not answered since ${reach.since}: ${reach.cause}`;
  if (reach.kind === "signedOut")
    return `it waits for the person to sign in to it again: ${reach.cause}`;
  return `Tend on it was stopped at ${reach.at}`;
};

export type LinkedMachine =
  | {
      readonly kind: "connected";
      readonly machine: string;
      readonly name: string;
    }
  | {
      readonly kind: "notConnected";
      readonly machine: string;
      readonly name: string;
      readonly why: string;
    };

export const linkedMachines = (
  entries: readonly MachineEntry[],
): readonly LinkedMachine[] =>
  entries.flatMap((entry): readonly LinkedMachine[] => {
    if (entry.kind === "here") return [];
    const shown = {
      machine: entry.machine,
      name: placeWordsOf(entry.machine),
    };
    return entry.kind === "connected"
      ? [{ kind: "connected", ...shown }]
      : [{ kind: "notConnected", ...shown, why: reachWords(entry.reach) }];
  });

const heldWithin = (
  timers: Timers,
  heldOn: HeldOn,
  machine: string,
): Promise<Answer> =>
  within(timers, FAR_READ_MS, heldOn(machine), () =>
    refused(
      "unreachable",
      `${placeWordsOf(machine)} did not answer within ${FAR_READ_MS / 1000} s`,
    ),
  );

const heldIn = (read: Answer): readonly string[] | string => {
  if (read.kind === "refused") return read.refusal.why;
  if (read.kind !== "done") return "it did not answer what it holds";
  const held = read.done["held"];
  return Array.isArray(held)
    ? held.map(String)
    : "it did not answer what it holds";
};

const rowOf = async (
  timers: Timers,
  entry: MachineEntry,
  heldOn: HeldOn,
): Promise<Row> => {
  const shown = {
    name: placeWordsOf(entry.machine),
    machine: entry.machine,
    yours: entry.kind === "here",
  };
  if (entry.kind === "notConnected")
    return { kind: "silent", ...shown, why: reachWords(entry.reach) };
  const held = heldIn(await heldWithin(timers, heldOn, entry.machine));
  return typeof held === "string"
    ? { kind: "silent", ...shown, why: held }
    : { kind: "answers", ...shown, held };
};

export const machinesHeld = async (
  timers: Timers,
  entries: readonly MachineEntry[],
  heldOn: HeldOn,
): Promise<Answer> =>
  done(
    "machines",
    (await Promise.all(
      entries.map((entry) => rowOf(timers, entry, heldOn)),
    )) as unknown as Json,
  );

export type ChoosingThere = {
  readonly timers: Timers;
  readonly works: Works;
  readonly heldOn: HeldOn;
  readonly write: () => Promise<Answer>;
};

export const chooseThere = async (
  choosing: ChoosingThere,
  name: string,
  on: string,
  repository: string,
): Promise<Answer> => {
  const chosenAlready = choiceRefusal(name, choosing.works, false);
  if (chosenAlready !== null) return refused("denied", chosenAlready);
  const read = await heldWithin(choosing.timers, choosing.heldOn, on);
  if (read.kind !== "done") return read;
  const held = read.done["held"];
  const unheld = heldRefusal(
    repository,
    Array.isArray(held) ? held.map(String) : [],
    placeWordsOf(on),
  );
  if (unheld !== null)
    return refused(
      "invalid",
      `${unheld}; garden.machines answers what each machine holds`,
    );
  const written = await choosing.write();
  return written.kind === "done" ? done("chosen", repository) : written;
};
