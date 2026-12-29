import {
  DIALING_MACHINE,
  placeWordsOf,
  SAT_AT_WORDS,
  buildCalled,
  machineStartWords,
  placingBuild,
  versionOfBuild,
  type MachineLink,
  type At,
  type BuildId,
  type MachineEntry,
} from "../../protocol/src/index";
import { homeOf, type Choice, type Data } from "./index";
import { ageOf } from "./age";

const rootMachine = (data: Data): string | null =>
  homeOf(data)?.machine ?? null;

export const machineWords = (machine: string): string => placeWordsOf(machine);

export const THIS_MACHINE_WORDS = "this machine";

export const DIALED_WORDS = "the computer";

export const hereMachineOf = (data: Pick<Data, "machines">): string | null =>
  data.machines.find((one) => one.kind === "here")?.machine ?? null;

export const machineToName = (
  data: Pick<Data, "machines" | "tendies">,
  garden: string,
  machine: string,
): boolean =>
  machine !== hereMachineOf(data) ||
  data.tendies.find((one) => one.id === garden)?.machine !== machine;

export const satAtWordsIn = (data: Pick<Data, "machines">): string =>
  hereMachineOf(data) === DIALING_MACHINE ? "this computer" : SAT_AT_WORDS;

export const machineWordsAt =
  (here: string | null) =>
  (machine: string): string =>
    machine === here ? THIS_MACHINE_WORDS : machineWords(machine);

const TEND_WORDS: ReadonlyMap<string, string> = new Map(
  [THIS_MACHINE_WORDS, SAT_AT_WORDS, DIALED_WORDS].map((words) => [
    words,
    `${words.charAt(0).toUpperCase()}${words.slice(1)}`,
  ]),
);

export const machineHeadingOf = (words: string): string =>
  TEND_WORDS.get(words) ?? words;

export const namedMachinesOf = (
  data: Pick<Data, "machines">,
): readonly Choice<string>[] => {
  const named = machineWordsAt(hereMachineOf(data));
  return data.machines.map((one) => ({
    value: one.machine,
    label: named(one.machine),
  }));
};

export const buildWords = (runs: BuildId, here: BuildId | null): string => {
  const version = buildCalled(runs);
  if (here === null || here === runs) return version;
  const ours = buildCalled(here);
  if (versionOfBuild(here) === versionOfBuild(runs))
    return `${version}, the same version as this computer but another build`;
  return `${version}, another build than this computer (${ours})`;
};

type NotConnected = Extract<MachineEntry, { readonly kind: "notConnected" }>;

export const lostReach = (entry: MachineEntry | null) =>
  entry?.kind === "notConnected" && entry.reach.kind !== "trying"
    ? entry.reach
    : null;

export const machineProgress = (
  machine: string,
  entry: MachineEntry | null,
  link: MachineLink | null,
): {
  readonly kind: "updating" | "interrupted" | "connecting" | "failed";
  readonly words: string;
} | null => {
  if (link === null) return null;
  const { start } = link;
  const lost = lostReach(entry);
  const words = machineStartWords(machine, start);
  if (words === null)
    return lost === null && link.link.kind === "updating"
      ? { kind: "updating", words: `Tend is being updated on ${machine}` }
      : null;
  if (start.kind === "placing") {
    if (!placingBuild(start) && (lost === null || lost.kind === "down"))
      return { kind: "interrupted", words };
    return lost === null ? { kind: "updating", words } : null;
  }
  if (start.kind === "failed" || start.kind === "nothingToPlace")
    return { kind: "failed", words };
  return { kind: "connecting", words };
};

const lastHeardOf = (data: Data, machine: string): NotConnected | null =>
  data.machines.find(
    (one): one is NotConnected =>
      one.machine === machine && one.kind === "notConnected",
  ) ?? null;

export const heardSince = (lastConnected: At | null, now: number): string =>
  lastConnected === null
    ? "not heard from yet"
    : `last heard ${ageOf(lastConnected, now)} ago`;

export const heardWords = (
  data: Data,
  machine: string,
  now: number,
): string | null => {
  const entry = lastHeardOf(data, machine);
  return entry === null ? null : heardSince(entry.lastConnected, now);
};

export const machineChoices = (
  data: Data,
  now: number,
  named: (machine: string) => string,
): readonly Choice<string>[] =>
  data.machines.map((one) => {
    const place = machineWords(one.machine);
    const said = named(one.machine);
    return {
      value: one.machine,
      label:
        one.kind === "here" && place === SAT_AT_WORDS
          ? machineHeadingOf(said)
          : [
              place,
              said === place ? "" : said,
              heardWords(data, one.machine, now) ?? "",
            ]
              .filter((words) => words !== "")
              .join(" · "),
    };
  });

export const secretWords = (data: Data): string =>
  hereMachineOf(data) === null || data.machines.length < 2
    ? "Kept"
    : `Kept on ${THIS_MACHINE_WORDS}`;

export const homeSettingsWords = (data: Data, now: number): string | null => {
  const machine = rootMachine(data);
  const entry = machine === null ? null : lastHeardOf(data, machine);
  if (entry === null || machine === null) return null;
  return entry.lastConnected === null
    ? `Nothing is heard yet from ${placeWordsOf(machine)}, where Home runs.`
    : `Home's settings as ${heardSince(entry.lastConnected, now)}.`;
};
