import {
  folderPathOf,
  type FolderListing,
  type FolderLooked,
  type ListedSetting,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import {
  nameOf,
  thrownWords,
  type Files,
  type MachineId,
} from "../../../../packages/world/src/index";

export type FolderReading = {
  readonly files: Pick<Files, "list" | "kind" | "canonicalize">;
  readonly home: string | null;
  readonly known: () => readonly string[];
};

export type FolderRead =
  | { readonly kind: "listed"; readonly listing: FolderListing }
  | { readonly kind: "refused"; readonly why: string };

const NO_HOME =
  "this machine's daemon was started with no HOME, so a folder is named from the root, like /Users/you";

const refusedWith = (why: string): FolderRead => ({ kind: "refused", why });

const leadsToFolder = async (
  files: FolderReading["files"],
  path: string,
): Promise<boolean> => {
  const found = await files
    .kind(path)
    .catch(() => ({ kind: "missing" }) as const);
  if (found.kind !== "symlink") return found.kind === "folder";
  const to = await files.canonicalize(path).catch(() => null);
  return (
    to !== null &&
    (await files.kind(to).catch(() => ({ kind: "missing" }) as const)).kind ===
      "folder"
  );
};

const namesIn = async (
  files: FolderReading["files"],
  at: string,
): Promise<readonly string[] | string> => {
  const listed = await files
    .list(at)
    .catch(
      (error: unknown) =>
        `the folders in ${at} could not be read (${thrownWords(error)})`,
    );
  if (typeof listed === "string") return listed;
  const folders = await Promise.all(
    listed.map(async (path) =>
      (await leadsToFolder(files, path)) ? [nameOf(path)] : [],
    ),
  );
  return folders.flat().sort();
};

type Found =
  | { readonly kind: "folder"; readonly at: string }
  | { readonly kind: "refused"; readonly why: string };

const folderFound = async (
  files: FolderReading["files"],
  named: string,
): Promise<Found> => {
  const at = folderPathOf(named);
  if (at === null)
    return {
      kind: "refused",
      why: `a folder is read from the root, like /Users/you, and ${named} does not start at /`,
    };
  if (await leadsToFolder(files, at)) return { kind: "folder", at };
  const found = await files
    .kind(at)
    .catch(() => ({ kind: "missing" }) as const);
  return {
    kind: "refused",
    why:
      found.kind === "missing"
        ? `${at} is not there`
        : `${at} is a file, not a folder`,
  };
};

export const foldersUnder = async (
  reading: FolderReading,
  asked: string | null,
): Promise<FolderRead> => {
  const named = asked ?? reading.home;
  if (named === null) return refusedWith(NO_HOME);
  const found = await folderFound(reading.files, named);
  if (found.kind === "refused") return found;
  const folders = await namesIn(reading.files, found.at);
  if (typeof folders === "string") return refusedWith(folders);
  return {
    kind: "listed",
    listing: { at: found.at, folders, known: reading.known() },
  };
};

const inside = (at: string, name: string): string =>
  `${at === "/" ? "" : at}/${name}`;

export const isRepositoryAt = async (
  standing: (at: string) => Promise<boolean>,
  at: string,
): Promise<boolean> =>
  (await standing(inside(at, ".git"))) ||
  ((await standing(inside(at, "HEAD"))) &&
    (await standing(inside(at, "objects"))));

export type FolderLook =
  | { readonly kind: "looked"; readonly folder: FolderLooked }
  | { readonly kind: "refused"; readonly why: string };

export const folderLooked = async (
  files: FolderReading["files"],
  named: string,
): Promise<FolderLook> => {
  const found = await folderFound(files, named);
  if (found.kind === "refused") return found;
  const standing = async (path: string): Promise<boolean> =>
    (await files.kind(path).catch(() => ({ kind: "missing" }) as const))
      .kind !== "missing";
  return {
    kind: "looked",
    folder: {
      at: found.at,
      kind: (await isRepositoryAt(standing, found.at)) ? "repository" : "plain",
    },
  };
};

const namedFolder = (listed: ListedSetting): readonly string[] => {
  const { control, value } = listed.setting;
  return (control.kind === "folder" || control.kind === "repository") &&
    typeof value === "string" &&
    value.startsWith("/")
    ? [value]
    : [];
};

export type Knowing = {
  readonly machine: MachineId;
  readonly worktrees: string;
  readonly entries: readonly Pick<RosterEntry, "id" | "machine" | "worktree">[];
  readonly here: readonly ListedSetting[];
  readonly listed: (garden: TendyId) => readonly ListedSetting[];
};

const underWorktrees = (path: string, worktrees: string): boolean => {
  const clean = folderPathOf(path);
  const root = folderPathOf(worktrees);
  return (
    clean !== null &&
    root !== null &&
    (clean === root || clean.startsWith(`${root}/`))
  );
};

export const knownFoldersOf = ({
  machine,
  worktrees,
  entries,
  here,
  listed,
}: Knowing): readonly string[] => {
  const kept = entries.filter((entry) => entry.machine === machine);
  const known = [
    ...[...here, ...kept.flatMap((entry) => listed(entry.id))].flatMap(
      namedFolder,
    ),
    ...kept.flatMap((entry) =>
      entry.worktree === null ? [] : [entry.worktree],
    ),
  ];
  return [...new Set(known)]
    .filter((path) => !underWorktrees(path, worktrees))
    .sort();
};
