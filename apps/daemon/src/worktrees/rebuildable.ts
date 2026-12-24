import type { Json, TendyId } from "../../../../packages/protocol/src/index";
import type { Repo } from "../../../../packages/repo/src/index";
import { thrownWords, type Files } from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";
import { faultWords, type Worktrees } from "./index";

const GB = 1e9;

export type Rebuildable = {
  readonly folders: readonly string[];
  readonly freeUnder: number;
};

export type Owned = {
  readonly name: string;
  readonly head: TendyId;
  readonly working: boolean;
  readonly rebuildable: Rebuildable | null;
};

export type Clearing = {
  readonly kept: Pick<Worktrees, "held">;
  readonly repo: Pick<Repo, "ignored">;
  readonly files: Pick<Files, "free" | "remove">;
  readonly owned: (owner: TendyId) => Owned | null;
  readonly tell: (head: TendyId, words: string) => Promise<void>;
  readonly report: Report;
};

type Cleared = {
  readonly at: string;
  readonly name: string;
  readonly paths: readonly string[];
  readonly freed: number;
};

type Told = {
  readonly freeUnder: number;
  readonly free: number;
  readonly cleared: Cleared[];
};

const foldersIn = (value: Json): readonly string[] =>
  typeof value === "string"
    ? value
        .split(",")
        .map((folder) => folder.trim())
        .filter((folder) => folder !== "")
    : [];

const folderRefusal = (folder: string): string | null => {
  const parts = folder.split("/");
  if (folder.startsWith("/"))
    return `${folder} starts at the root of the machine: name a folder inside the worktree, such as .next`;
  if (parts.some((part) => part === "" || part === "." || part === ".."))
    return `${folder} is not a path inside the worktree: name a folder inside it, such as .next or apps/*/.next`;
  if (parts.at(-1) === "*")
    return `${folder} names no folder, only *: end it with the folder's name, such as apps/*/.next`;
  return null;
};

export const foldersRefusal = (value: Json): string | null => {
  if (typeof value !== "string")
    return "the folders are text, joined by commas, such as .next, apps/*/.next";
  return (
    foldersIn(value)
      .map(folderRefusal)
      .find((why) => why !== null) ?? null
  );
};

export const rebuildableOf = (
  folders: Json,
  freeUnderGb: Json,
): Rebuildable | null => {
  const named = foldersIn(folders);
  if (
    named.length === 0 ||
    foldersRefusal(folders) !== null ||
    typeof freeUnderGb !== "number" ||
    freeUnderGb <= 0
  )
    return null;
  return { folders: named, freeUnder: freeUnderGb * GB };
};

const partMatches = (pattern: string, part: string): boolean =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join("[^/]*")}$`,
  ).test(part);

const folderMatches = (folder: string, parts: readonly string[]): boolean => {
  const pattern = folder.split("/");
  if (pattern.length === 1) return partMatches(folder, parts.at(-1) ?? "");
  return (
    pattern.length === parts.length &&
    pattern.every((one, at) => partMatches(one, parts[at]!))
  );
};

const named = (folders: readonly string[], path: string): boolean => {
  const parts = path.split("/");
  return parts.some((_, at) =>
    folders.some((folder) => folderMatches(folder, parts.slice(0, at + 1))),
  );
};

const gbWords = (bytes: number): string =>
  `${Number((bytes / GB).toFixed(1))} GB`;

const toldWords = ({ freeUnder, free, cleared }: Told): string => {
  const freed = cleared.reduce((sum, one) => sum + one.freed, 0);
  const each = cleared
    .map(
      (one) =>
        `${one.name}'s worktree at ${one.at}: ${one.paths.join(", ")}, ${gbWords(one.freed)}`,
    )
    .join("; ");
  return `This machine's disk had ${gbWords(free)} free, under the ${gbWords(freeUnder)} your garden keeps free, so Tend cleared the rebuildable folders your garden names from worktrees of Tendies at rest and freed ${gbWords(freed)}. ${each}. They are built again the next time a Tendy builds there.`;
};

const clearing = async (
  { kept, repo, files, owned, tell, report }: Clearing,
  signal: AbortSignal | null,
): Promise<void> => {
  const all = await kept.held();
  if (all.kind !== "held") {
    report("clearing rebuildable folders", new Error(faultWords(all)));
    return;
  }
  const told = new Map<TendyId, Told>();
  for (const { owner, worktree } of all.held) {
    if (signal?.aborted) break;
    const first = owned(owner);
    const rebuildable = first?.rebuildable ?? null;
    if (first === null || first.working || rebuildable === null) continue;
    const free = await files.free(worktree.at);
    if (free >= rebuildable.freeUnder) continue;
    const listed = await repo.ignored(worktree.at, signal);
    if (listed.kind !== "ignored") {
      report(
        `clearing rebuildable folders from ${worktree.at}`,
        new Error(faultWords(listed)),
      );
      continue;
    }
    const paths = listed.paths.filter((path) =>
      named(rebuildable.folders, path),
    );
    if (paths.length === 0 || owned(owner)?.working !== false) continue;
    for (const path of paths) await files.remove(`${worktree.at}/${path}`);
    const after = await files.free(worktree.at);
    const head = told.get(first.head) ?? {
      freeUnder: rebuildable.freeUnder,
      free,
      cleared: [],
    };
    head.cleared.push({
      at: worktree.at,
      name: first.name,
      paths,
      freed: Math.max(0, after - free),
    });
    told.set(first.head, head);
  }
  for (const [head, words] of told)
    await tell(head, toldWords(words)).catch((error: unknown) =>
      report(`telling ${head} what was cleared`, error),
    );
};

export const clearWhenLow = (
  options: Clearing,
  signal: AbortSignal | null,
): Promise<void> =>
  clearing(options, signal).catch((error: unknown) =>
    options.report(
      "clearing rebuildable folders",
      new Error(thrownWords(error)),
    ),
  );
