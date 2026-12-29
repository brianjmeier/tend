import {
  REPOSITORY,
  isListed,
  type SettingId,
  tendJobId,
  type Json,
  type TendyId,
} from "../../protocol/src/index";
import { refusesNothing, type SettingDecl } from "./declare";
import { githubProjectAt } from "../../world/src/github";
import type { Toolkit } from "./toolkit";
import type { SettingValue, Tend } from "./tend";
import { tendyAbove, getTendy, type Roster } from "./ports";

export const REPOSITORY_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("gardens"),
  id: REPOSITORY,
  label:
    "The repository this garden's Tendies work in, each in a worktree of its own",
  default: "",
  control: { kind: "repository" },
  refuses: refusesNothing,
  critical: null,
};

export const repositoryOf = (read: SettingValue | null): Json =>
  read?.chosen ?? read?.default ?? "";

export type Works =
  | { readonly kind: "own"; readonly repository: string }
  | { readonly kind: "above"; readonly repository: string }
  | { readonly kind: "none" };

export const repositoriesAnswer = (held: readonly string[], works: Works) => ({
  held: [...new Set(held)].sort(),
  works: works.kind === "none" ? null : works.repository,
  from: works.kind,
});

export const HERE = "this machine";

export const heldRefusal = (
  named: string,
  held: readonly string[],
  where: string,
): string | null => {
  const sorted = [...new Set(held)].sort();
  if (sorted.includes(named)) return null;
  if (sorted.length === 0)
    return `${where} holds no repository yet, so ${JSON.stringify(named)} cannot be chosen with garden.chooseRepository: the Tendy heading the garden proposes it as the garden's repository with settings.change, and the person's Save writes it`;
  return `${JSON.stringify(named)} is not a repository ${where} holds: name one of ${sorted.join(", ")}`;
};

export const chooserRefusal = (
  roster: Roster,
  chooser: TendyId,
  garden: TendyId,
): string | null => {
  const entry = getTendy(roster, garden);
  if (garden === chooser || (entry !== null && tendyAbove(entry) === chooser))
    return null;
  return `${getTendy(roster, garden)?.name ?? garden} is neither your own garden nor one inside it: choose for your own garden or one inside it`;
};

const personsWords = (name: string, works: Works): string => {
  if (works.kind === "none")
    return `${name} works in no repository yet: choosing one is the person's, on ${name}'s board`;
  return `${name} works in ${works.repository}: changing it is the person's, on ${name}'s board`;
};

export const choiceRefusal = (
  name: string,
  works: Works,
  home: boolean,
): string | null => {
  if (home) return personsWords("Home", works);
  return works.kind === "own"
    ? `${name} already works in ${works.repository}: changing it is the person's, on ${name}'s board`
    : null;
};

export const REPOSITORY_BY_A_TENDY =
  "a garden's repository is read and chosen here by a Tendy; the person chooses it on the garden's board";

export const projectWatches = async (
  tend: Tend,
  toolkit: Toolkit | null,
  project: string,
  watch: string,
  permission: string,
  read: (garden: TendyId, id: SettingId) => Json,
  active: (garden: TendyId) => boolean,
): ReturnType<Tend["projectWatches"]> => {
  if (!toolkit) return [];
  const field = (id: string) =>
    toolkit.settings.find(
      (s) => s.id === id && s.gardenOnly && s.shownOn === "page",
    );
  const toggle = field(watch);
  const grant = field(permission);
  if (
    toggle?.control.kind !== "toggle" ||
    grant?.control.kind !== "text" ||
    toggle.job !== grant.job
  )
    return [];
  const known = new Map<string, ReturnType<typeof githubProjectAt>>();
  const rows = tend
    .roster()
    .entries.filter(
      (entry) =>
        entry.machine === tend.machine &&
        isListed(entry) &&
        read(entry.id, toggle.id) === true &&
        active(entry.id),
    );
  const target = project.toLowerCase();
  const matches = await Promise.all(
    rows.map(async ({ id }) => {
      const address = read(id, REPOSITORY);
      if (typeof address !== "string" || !address) return null;
      const result =
        known.get(address) ?? githubProjectAt(tend.world, address, tend.signal);
      known.set(address, result);
      const found = await result;
      return found &&
        found !== "delayed" &&
        `${found.owner}/${found.name}`.toLowerCase() === target
        ? { id, address }
        : null;
    }),
  );
  return matches.flatMap((row) => {
    if (
      !row ||
      read(row.id, REPOSITORY) !== row.address ||
      read(row.id, toggle.id) !== true ||
      !active(row.id)
    )
      return [];
    const value = read(row.id, grant.id);
    return [
      {
        garden: row.id,
        matches: typeof value === "string" && value.toLowerCase() === target,
      },
    ];
  });
};
