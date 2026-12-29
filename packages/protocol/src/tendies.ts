import { message, variants, type MessageOf } from "./message";
import { hand } from "./answer";
import {
  at,
  flag,
  list,
  nullable,
  struct,
  text,
  union,
  whole,
  words,
  type At,
} from "./decode";
import {
  ComponentId,
  JobId,
  ResultId,
  RoleId,
  SkillName,
  TendyId,
  ToolkitId,
} from "./ids";
import { unnamedReference, unnamedWords } from "./references";
import { workState } from "./state";

export const GARDENER = RoleId.spelled("gardener");

export const HOME_BOARD = ComponentId.spelled("board.home");

export const WORKER_BOARD = ComponentId.spelled("board.garden");

export const SNOOZED_BOARD = ComponentId.spelled("board.snoozed");

export const PALETTES = [
  "home",
  "role-1",
  "role-2",
  "role-3",
  "role-4",
  "role-5",
  "role-6",
] as const;

export type RolePalette = (typeof PALETTES)[number];

export type RoleInfo = {
  readonly id: RoleId;
  readonly name: string;
  readonly palette: RolePalette;
  readonly offeredFirst: boolean;
  readonly pickable: boolean;
  readonly worksIn: RoleWorksIn;
};

export type RoleWorksIn = "folder" | "worktree";

export const roleNameOf = (id: string): string =>
  `${id.slice(0, 1).toUpperCase()}${id.slice(1).replaceAll("-", " ")}`;

export const roleNameIn = (
  roles: readonly { readonly id: string; readonly name: string }[],
  id: string,
): string => roles.find((one) => one.id === id)?.name ?? roleNameOf(id);

export const offeredFirstIn = (
  roles: readonly RoleInfo[],
): readonly RoleInfo[] =>
  roles.filter((role) => role.pickable && role.offeredFirst);

export const roleInfo = struct<RoleInfo>({
  id: RoleId,
  name: text,
  palette: words<RolePalette>(PALETTES),
  offeredFirst: flag,
  pickable: flag,
  worksIn: words<RoleWorksIn>(["folder", "worktree"]),
});

export type MachineRoles = MessageOf<typeof machineRoles>;
export const machineRoles = message({
  machine: text,
  roles: list(roleInfo),
});

export type AwayTo =
  | { readonly kind: "machine"; readonly machine: string }
  | { readonly kind: "unnamed" };

export type HomeAway = { readonly home: TendyId; readonly to: AwayTo };

export const homeAway = struct<HomeAway>({
  home: TendyId,
  to: union<AwayTo>({ machine: { machine: text }, unnamed: {} }),
});

export type Skill = { readonly name: SkillName; readonly body: string };

export const skill = struct<Skill>({ name: SkillName, body: text });

export type ProgramTools = "all" | "none";

export type ResultMark = {
  readonly id: ResultId;
  readonly outcome: string;
  readonly at: At;
};

export const resultMark = struct<ResultMark>({
  id: ResultId,
  outcome: text,
  at,
});

export type TendyResult = {
  readonly id: ResultId;
  readonly outcome: string;
  readonly words: string;
  readonly at: At;
};

export const tendyResult = struct<TendyResult>({
  id: ResultId,
  outcome: text,
  words: text,
  at,
});

export const markOf = (result: TendyResult | null): ResultMark | null =>
  result === null
    ? null
    : { id: result.id, outcome: result.outcome, at: result.at };

export type KeptGarden =
  { readonly kind: "settings" } | { readonly kind: "job"; readonly job: JobId };

export type KeptPlace = { readonly kind: "none" } | KeptGarden;

export const NOT_KEPT: KeptPlace = { kind: "none" };

export const isListed = (one: {
  readonly helping: ToolkitId | null;
  readonly kept: KeptPlace;
}): boolean => one.helping === null && one.kept.kind === "none";

export const keptPlace = union<KeptPlace>({
  none: {},
  settings: {},
  job: { job: JobId },
});

export type TendyLine = MessageOf<typeof tendyLine>;
export const tendyLine = message({
  id: TendyId,
  name: text,
  role: RoleId,
  parent: nullable(TendyId),
  machine: text,
  helping: nullable(ToolkitId),
  kept: keptPlace,
  state: workState,
  turns: whole,
  result: nullable(resultMark),
});

export const NAME_AT_MOST = 64;

export const tidiedName = (name: string): string =>
  name
    .replace(/(?!\s)[\p{Cc}\p{Cf}]/gu, "")
    .trim()
    .replace(/\s+/g, " ");

const KIND_WORD = "Tendy";

const TENDS_WORDS = ["tend", "safety", "settings", "home"];

export type NameHolder = { readonly name: string; readonly ended: boolean };

export const nameRefusal = (
  name: string,
  goesBy: string,
  holder: NameHolder | null,
): string | null => {
  if (name === "")
    return `A name cannot be empty: type the name ${goesBy} should go by.`;
  const length = [...name].length;
  if (length > NAME_AT_MOST)
    return `A name is at most ${NAME_AT_MOST} characters, and this one has ${length}: type a shorter one.`;
  if (name.toLowerCase() === KIND_WORD.toLowerCase())
    return `${name} is the word for what every Tendy is, not a name: type the name ${goesBy} should go by.`;
  if (TENDS_WORDS.includes(name.toLowerCase()))
    return `${name} is a word Tend keeps for its own, not a name: type the name ${goesBy} should go by.`;
  if (holder === null) return null;
  return `${name} is taken by ${holder.name}${holder.ended ? ", which has ended" : ""}: type a name no other Tendy here goes by.`;
};

export type Standing = MessageOf<typeof standing>;
export const standing = variants({ set: { line: text, at }, none: {} });

export const NO_STANDING: Standing = { kind: "none" };

export const STANDING_AT_MOST = 80;

const LETTERS = new Intl.Segmenter("en", { granularity: "grapheme" });

/** As much of the words as a Tendy's line in a list holds. */
export const cutStanding = (words: string): string => {
  if ([...words].length <= STANDING_AT_MOST) return words;
  let kept = "";
  let length = 0;
  for (const { segment } of LETTERS.segment(words)) {
    length += [...segment].length;
    if (length >= STANDING_AT_MOST) break;
    kept += segment;
  }
  return `${kept}…`;
};

export const tidiedStanding = tidiedName;

export const standingRefusal = (line: string): string | null => {
  if (line === "")
    return "A standing cannot be empty: say in one short line where your work stands.";
  const length = [...line].length;
  if (length > STANDING_AT_MOST)
    return `A standing is at most ${STANDING_AT_MOST} characters, so it reads whole on a Tendy's line in a list, and this one has ${length}: say where your work stands in fewer words.`;
  const bare = unnamedReference([line]);
  return bare === null ? null : unnamedWords(bare);
};

export const standingShown = (line: string): string =>
  `"${line}" is shown as your line, with its age, on every board above you, in place of the last one: do not say it again in your reply.`;

export type Deletion = {
  readonly by: TendyId;
  readonly why: string;
  readonly at: At;
};

export const deletion = struct<Deletion>({ by: TendyId, why: text, at });

export type Leaves = MessageOf<typeof leaves>;
export const leaves = variants({
  nothing: {},
  commits: { ref: text },
  changes: { ref: text, commits: nullable(text) },
  checkout: { at: text, why: text },
});

export const THIS_MACHINE = "this machine";

/** Versions before this one pushed the commits an ended Tendy left to refs of this name. */
const ON_THE_REMOTE = "refs/tend/archive/";

export const isOnTheRemote = (ref: string): boolean =>
  ref.startsWith(ON_THE_REMOTE);

export const refPlaceWords = (ref: string, machine: string): string =>
  isOnTheRemote(ref)
    ? `at ${ref} on the remote`
    : `at ${ref} in ${machine === THIS_MACHINE ? "this machine's clone" : `the clone on ${machine}`}`;

export type ArchivedLine = MessageOf<typeof archivedLine>;
export const archivedLine = message({
  id: TendyId,
  name: text,
  role: RoleId,
  parent: nullable(TendyId),
  startedAt: at,
  endedAt: at,
  endedBy: hand,
  why: nullable(text),
  kept: flag,
  machine: text,
  deletion: nullable(deletion),
  leaves,
});

export type HeldFrom =
  | { readonly kind: "role" }
  | { readonly kind: "base" }
  | { readonly kind: "garden"; readonly at: TendyId };

export type HeldToolkit = {
  readonly toolkit: ToolkitId;
  readonly name: string;
  readonly from: readonly HeldFrom[];
};

/** What a listener did that waits for a rest to end: no failure, though it stands where one would, in words every reader knows. */
export const PAUSED = "paused";

export type ListenerFailed = {
  readonly at: At;
  readonly what: string;
  readonly why: string;
};

export type ListenerOf =
  | {
      readonly kind: "toolkit";
      readonly toolkit: ToolkitId;
      readonly id: string;
    }
  | { readonly kind: "role"; readonly id: string }
  | { readonly kind: "written"; readonly id: string };

export type ListenerRan = {
  readonly of: ListenerOf;
  readonly every: number;
  readonly looked: At | null;
  readonly acted: At | null;
  readonly failed: ListenerFailed | null;
};

export type Looking =
  | { readonly kind: "looks" }
  | { readonly kind: "stopped"; readonly garden: TendyId };

export type TendyHolds = {
  readonly toolkits: readonly HeldToolkit[];
  readonly listeners: readonly ListenerRan[];
  readonly looking: Looking;
};

export const HOLDS_NOTHING: TendyHolds = {
  toolkits: [],
  listeners: [],
  looking: { kind: "looks" },
};

const heldFrom = union<HeldFrom>({
  role: {},
  base: {},
  garden: { at: TendyId },
});

const heldToolkit = struct<HeldToolkit>({
  toolkit: ToolkitId,
  name: text,
  from: list(heldFrom),
});

const listenerFailed = struct<ListenerFailed>({ at, what: text, why: text });

const listenerOf = union<ListenerOf>({
  toolkit: { toolkit: ToolkitId, id: text },
  role: { id: text },
  written: { id: text },
});

export const listenerRan = struct<ListenerRan>({
  of: listenerOf,
  every: whole,
  looked: nullable(at),
  acted: nullable(at),
  failed: nullable(listenerFailed),
});

const looking = union<Looking>({ looks: {}, stopped: { garden: TendyId } });

export const tendyHolds = struct<TendyHolds>({
  toolkits: list(heldToolkit),
  listeners: list(listenerRan),
  looking,
});

export const KNOWN_BY = "known-by";

export type KnownBy = {
  readonly tendy: TendyId;
  readonly knownBy: readonly string[];
};

export const knownByLines = list(
  struct<KnownBy>({ tendy: TendyId, knownBy: list(text) }),
);
