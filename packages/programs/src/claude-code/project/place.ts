import { folderPathOf, parentFolderOf } from "../../../../protocol/src/index";
import { nameOf, type World } from "../../../../world/src/index";
import { inside } from "../../launch-refusals";
import { parentsOf } from "../../mcp";
import { isThere, plainFile, realOf, TEXT_AT_MOST, under } from "./reading";

type Files = World["files"];

export type Place = {
  readonly cwd: string;
  readonly root: string;
  /** The checkout a worktree is linked from, and the root itself where there is no other. */
  readonly main: string;
  /** Where it was cloned from, or else its folder. A folder can claim any origin, so this only finds what was answered. */
  readonly project: string;
};

const gitText = async (files: Files, path: string): Promise<string | null> => {
  const bytes = await plainFile(
    files,
    await realOf(files, path),
    TEXT_AT_MOST,
  ).catch(() => null);
  return bytes === null ? null : new TextDecoder().decode(bytes);
};

/** Longer ones are no address, and only slow to look at. */
const ADDRESS_AT_MOST = 1_000;

const joined = (folder: string, path: string): string =>
  folderPathOf(path.startsWith("/") ? path : `${folder}/${path}`) ?? path;

/** Where a repository was cloned from, whether that is written for ssh or https. */
const originIn = async (
  files: Files,
  repository: string,
): Promise<string | null> => {
  const config = await gitText(files, `${repository}/config`);
  const url = /\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/.exec(config ?? "");
  if (url === null || url[1]!.length > ADDRESS_AT_MOST) return null;
  const address = url[1]!.replace(/:\/\/[^/]*@/, "://");
  const [, host, path] =
    /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)(?::\d+)?[:/]+(.+?)(?:\.git)?\/*$/i.exec(
      address,
    ) ?? [];
  return host === undefined ? address : `${host.toLowerCase()}/${path}`;
};

const rootOf = async (files: Files, folder: string): Promise<string> => {
  for (const at of parentsOf(folder).reverse())
    if (await isThere(files, under(at, ".git"))) return at;
  return folder;
};

/** The repository a worktree belongs to, by that repository's own word, since any folder may claim one. */
const sharedBy = async (files: Files, root: string): Promise<string | null> => {
  const dotGit = under(root, ".git");
  const [, linked] =
    /^gitdir: (.+)/.exec((await gitText(files, dotGit)) ?? "") ?? [];
  if (linked === undefined) return null;
  const own = joined(root, linked.trim());
  const back = await gitText(files, `${own}/gitdir`);
  const common = await gitText(files, `${own}/commondir`);
  if (back === null || common === null) return null;
  const isTheirs =
    (await realOf(files, back.trim())) === (await realOf(files, dotGit));
  const shared = await realOf(files, joined(own, common.trim()));
  return isTheirs && !inside(shared, root) ? shared : null;
};

export const placeOf = async (files: Files, folder: string): Promise<Place> => {
  const cwd = await realOf(files, folderPathOf(folder) ?? folder);
  const root = await rootOf(files, cwd);
  const shared = await sharedBy(files, root);
  const main =
    shared !== null && nameOf(shared) === ".git"
      ? (parentFolderOf(shared) ?? root)
      : root;
  const repository = shared ?? under(root, ".git");
  return {
    cwd,
    root,
    main,
    project:
      (await originIn(files, repository)) ??
      (shared === null || main !== root ? main : shared),
  };
};
