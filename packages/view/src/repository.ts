import {
  type From,
  type GardenRepository,
  type TendyId,
} from "../../protocol/src/index";
import { rolesOn, type Data, type RoleOn } from "./index";
import { hereMachineOf, machineWords, machineWordsAt } from "./machines";
import { nameIn } from "./waiting";

export type RepositoryLine = {
  readonly garden: TendyId;
  readonly value: string;
  readonly from: string | null;
  readonly own: string | null;
  readonly above: string | null;
  readonly title: string;
  readonly where: string;
};

const isAbove = (
  from: From,
  garden: TendyId,
): from is Extract<From, { readonly kind: "chosen" }> =>
  from.kind === "chosen" && from.at !== garden;

const isHere = (from: From, garden: TendyId): boolean =>
  from.kind === "chosen" && from.at === garden;

const GONE_MACHINE = "the garden's machine";

const machineOfGarden = (data: Data, garden: TendyId): string => {
  const found = data.tendies.find((one) => one.id === garden);
  return found === undefined ? GONE_MACHINE : machineWords(found.machine);
};

export const repositoryOfGarden = (
  data: Data,
  garden: TendyId,
): GardenRepository | null =>
  data.repositories.find((one) => one.garden === garden) ?? null;

const aboveOf = (data: Data, above: From): string | null => {
  if (above.kind === "unheard") return null;
  return above.kind === "chosen"
    ? (repositoryOfGarden(data, above.at)?.repository ?? null)
    : "";
};

export const repositoryLineOf = (
  data: Data,
  garden: TendyId,
): RepositoryLine | null => {
  const kept = repositoryOfGarden(data, garden);
  if (kept === null) return null;
  const name = nameIn(data, garden);
  return {
    garden,
    value: kept.repository,
    from:
      isAbove(kept.from, garden) && kept.repository !== ""
        ? `from ${nameIn(data, kept.from.at)}`
        : null,
    own: isHere(kept.from, garden) ? kept.repository : null,
    above: aboveOf(data, kept.above),
    title: `The repository ${name}'s Tendies work in`,
    where: machineOfGarden(data, garden),
  };
};

export type SpawnRepository =
  | { readonly kind: "folder" }
  | { readonly kind: "worktree"; readonly words: string }
  | { readonly kind: "asks"; readonly words: string };

const fetchedOverTheNetwork = (repository: string): boolean =>
  /^(?!file:)[a-z][a-z0-9+.-]*:\/\//i.test(repository) ||
  /^[^/\s@]+@[^/\s:]+:/.test(repository);

const machineOfChoice = (
  data: Data,
  garden: TendyId,
  kept: GardenRepository,
): string | null => {
  const chosenAt = kept.from.kind === "chosen" ? kept.from.at : garden;
  return data.tendies.find((one) => one.id === chosenAt)?.machine ?? null;
};

export const spawnRepositoryOf = (
  data: Data,
  garden: TendyId,
  on: RoleOn,
): SpawnRepository => {
  const worksIn = rolesOn(data, on.machine).find(
    (one) => one.id === on.role,
  )?.worksIn;
  if (worksIn !== "worktree") return { kind: "folder" };
  const kept = repositoryOfGarden(data, garden);
  const name = nameIn(data, garden);
  if (kept === null || kept.repository === "")
    return {
      kind: "asks",
      words: `${name} has no repository yet: choose the folder this Tendy works in.`,
    };
  const owner = fetchedOverTheNetwork(kept.repository)
    ? on.machine
    : machineOfChoice(data, garden, kept);
  if (owner === on.machine)
    return {
      kind: "worktree",
      words: `Works in a worktree of ${kept.repository}`,
    };
  const named = machineWordsAt(hereMachineOf(data));
  return {
    kind: "asks",
    words: `${name}'s repository ${kept.repository} is on ${owner === null ? GONE_MACHINE : named(owner)}: choose a folder on ${named(on.machine)}.`,
  };
};

export const repositoryName = (repository: string): string =>
  repository
    .replace(/\/+$/, "")
    .split(/[/:]/)
    .at(-1)!
    .replace(/\.git$/, "");

export const repositoryNeeded = (
  repository: SpawnRepository,
  chosen: boolean,
): boolean => repository.kind === "asks" && !chosen;
