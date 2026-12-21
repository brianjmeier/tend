import {
  REPOSITORY,
  tendJobId,
  type Json,
  type TendyId,
} from "../../protocol/src/index";
import { refusesNothing, type SettingDecl } from "./declare";
import type { SettingValue } from "./tend";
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
