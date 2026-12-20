import {
  folderPathOf,
  parentFolderOf,
  type FolderListing,
} from "../../protocol/src/index";

export type FolderRead =
  | { readonly kind: "reading"; readonly at: string | null }
  | { readonly kind: "read"; readonly listing: FolderListing }
  | {
      readonly kind: "refused";
      readonly at: string | null;
      readonly why: string;
    };

export type FolderAnswer = Exclude<FolderRead, { readonly kind: "reading" }>;

export type FolderAim = { readonly at: string | null; readonly filter: string };

export type FolderRowKind = "known" | "up" | "folder";

export type FolderRow = {
  readonly key: string;
  readonly label: string;
  readonly path: string;
  readonly kind: FolderRowKind;
};

export type FolderGroup =
  | {
      readonly kind: "known";
      readonly label: string;
      readonly rows: readonly FolderRow[];
    }
  | {
      readonly kind: "in";
      readonly label: string;
      readonly at: string;
      readonly rows: readonly FolderRow[];
    };

export type FolderTake = { readonly path: string; readonly label: string };

export type FolderTakes = "folder" | "repository";

export type FolderTone = "working" | "quiet" | "refused";

export type FolderPickerView = {
  readonly hint: string;
  readonly groups: readonly FolderGroup[];
  readonly words: string | null;
  readonly tone: FolderTone;
  readonly take: FolderTake | null;
};

export type FolderPicking = {
  readonly read: FolderRead;
  readonly typed: string;
  readonly where: string;
  readonly takes: FolderTakes;
};

export const NOTHING_CHOSEN: Readonly<Record<FolderTakes, string>> = {
  folder: "No folder",
  repository: "No repository",
};

const HINTS: Readonly<Record<FolderTakes, string>> = {
  folder: "Filter, or type a path from /",
  repository: "Filter, type a path, or paste a git address",
};

const isPath = (typed: string): boolean => typed.startsWith("/");

export const folderAimOf = (shown: string | null, typed: string): FolderAim => {
  if (!isPath(typed)) return { at: shown, filter: typed };
  const cut = typed.lastIndexOf("/");
  return {
    at: folderPathOf(typed.slice(0, cut) || "/"),
    filter: typed.slice(cut + 1),
  };
};

const within = (folder: string, name: string): string =>
  folder === "/" ? `/${name}` : `${folder}/${name}`;

const nameOf = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1) || "/";

const byName = (one: string, other: string): number =>
  one.localeCompare(other, undefined, { sensitivity: "base" });

const matches = (text: string, filter: string): boolean =>
  text.toLocaleLowerCase().includes(filter.toLocaleLowerCase());

const shownNames = (
  folders: readonly string[],
  filter: string,
): readonly string[] =>
  folders
    .filter(
      (name) =>
        (!name.startsWith(".") || filter.startsWith(".")) &&
        matches(name, filter),
    )
    .sort(byName);

const upRows = (at: string): readonly FolderRow[] => {
  const up = parentFolderOf(at);
  return up === null
    ? []
    : [{ key: `up:${up}`, label: `Up to ${nameOf(up)}`, path: up, kind: "up" }];
};

const inGroup = (at: string, rows: readonly FolderRow[]): FolderGroup => ({
  kind: "in",
  label: `In ${at}`,
  at,
  rows,
});

const knownGroup = (
  known: readonly string[],
  shown: string,
  typed: string,
  where: string,
): readonly FolderGroup[] => {
  const rows = known
    .filter((path) => path !== shown && (typed === "" || matches(path, typed)))
    .map((path): FolderRow => ({
      key: `known:${path}`,
      label: path,
      path,
      kind: "known",
    }));
  return rows.length === 0
    ? []
    : [{ kind: "known", label: `Known on ${where}`, rows }];
};

const emptyWords = (
  listing: FolderListing,
  names: readonly string[],
  filter: string,
): string | null => {
  if (names.length > 0) return null;
  if (filter !== "") return `No folder in ${listing.at} matches ${filter}.`;
  return listing.folders.length === 0
    ? `${listing.at} holds no folder.`
    : `${listing.at} holds only folders whose names start with a dot: type . to list them.`;
};

const chosen = (path: string | null): FolderTake | null =>
  path === null ? null : { path, label: `Choose ${nameOf(path)}` };

const takenOf = ({ read, typed, takes }: FolderPicking): FolderTake | null => {
  if (isPath(typed)) return chosen(folderPathOf(typed));
  if (takes === "repository" && typed.trim() !== "")
    return { path: typed.trim(), label: `Choose ${typed.trim()}` };
  return read.kind === "read" ? chosen(read.listing.at) : null;
};

export const folderPickerView = (picking: FolderPicking): FolderPickerView => {
  const { read, typed, where } = picking;
  const take = takenOf(picking);
  const hint = HINTS[picking.takes];
  if (read.kind === "reading")
    return {
      hint,
      groups: [],
      words: `Reading ${read.at ?? "the home folder"} on ${where}.`,
      tone: "working",
      take,
    };
  if (read.kind === "refused")
    return {
      hint,
      groups: read.at === null ? [] : [inGroup(read.at, upRows(read.at))],
      words: read.why,
      tone: "refused",
      take,
    };
  const { listing } = read;
  const filter = folderAimOf(listing.at, typed).filter;
  const names = shownNames(listing.folders, filter);
  const rows = [
    ...(filter === "" ? upRows(listing.at) : []),
    ...names.map((name): FolderRow => ({
      key: `folder:${name}`,
      label: name,
      path: within(listing.at, name),
      kind: "folder",
    })),
  ];
  const here: readonly FolderGroup[] =
    rows.length === 0 ? [] : [inGroup(listing.at, rows)];
  return {
    hint,
    groups: [...knownGroup(listing.known, listing.at, typed, where), ...here],
    words: emptyWords(listing, names, filter),
    tone: "quiet",
    take,
  };
};
