import {
  hexOf,
  thrownWords,
  type World,
} from "../../../../packages/world/src/index";
import { MACHINE_PART } from "../loader/sdk";
import { reachedFrom } from "../prepare/code";
import { gitFolder } from "./git";
import {
  decoder,
  marked,
  movesDue,
  movesIn,
  movesWords,
  MOVED_IN,
  WHY_MOVED,
  type Moved,
} from "./sdk-moves";

export type Kept =
  | { readonly kind: "committed"; readonly commit: string }
  | {
      readonly kind: "changed";
      readonly commit: string | null;
      readonly changed: readonly string[];
    }
  | { readonly kind: "beside"; readonly why: string }
  | { readonly kind: "outside"; readonly why: string };

type Edit = Pick<Moved, "file" | "moves"> & { readonly digest: string };

export type Brought = {
  readonly folder: string;
  readonly moved: readonly Edit[];
  readonly kept: Kept | { readonly kind: "uncommitted" };
};

export type Told = Brought & { readonly kept: Kept };

type Place = Pick<World, "files" | "processes" | "crypto">;

type Pairs = readonly (readonly [string, string])[];

export const COMMIT_WITHIN_MS = 60_000;

export const BROUGHT_RECORD = `${MACHINE_PART}/brought.json`;

export const broughtSubject = `Bring this folder up to Tend's SDK ${MOVED_IN}`;

const encoder = new TextEncoder();

const recordAt = (folder: string): string => `${folder}/${BROUGHT_RECORD}`;

const isBrought = (read: unknown, folder: string): read is Brought => {
  if (typeof read !== "object" || read === null) return false;
  const one = read as Brought;
  return (
    one.folder === folder &&
    Array.isArray(one.moved) &&
    typeof one.kept === "object" &&
    one.kept !== null &&
    ["committed", "changed", "beside", "outside", "uncommitted"].includes(
      one.kept.kind,
    )
  );
};

export const recordedIn = async (
  files: Place["files"],
  folder: string,
): Promise<Brought | null> => {
  const path = recordAt(folder);
  if ((await files.kind(path)).kind !== "file") return null;
  try {
    const read: unknown = JSON.parse(decoder.decode(await files.read(path)));
    return isBrought(read, folder) ? read : null;
  } catch {
    return null;
  }
};

const recorded = (files: Place["files"], brought: Brought): Promise<void> =>
  files.writeAtomic(
    recordAt(brought.folder),
    encoder.encode(`${JSON.stringify(brought)}\n`),
  );

const keptBefore = async (
  world: Place,
  folder: string,
  reach: () => Pairs,
): Promise<Brought["kept"]> => {
  const before = await gitFolder(world, folder, reach).state();
  if (before.kind === "not-a-repository")
    return { kind: "outside", why: before.why };
  if (before.changed.length > 0)
    return {
      kind: "beside",
      why: `${folder} already had changes that are not committed (${before.changed.join(", ")})`,
    };
  return { kind: "uncommitted" };
};

const digestOf = async (
  world: Pick<World, "crypto">,
  bytes: Uint8Array,
): Promise<string> => hexOf(await world.crypto.digest(bytes));

export const bringUp = async (
  world: Place,
  folder: string,
  reach: () => Pairs,
): Promise<Brought | null> => {
  const { files } = world;
  if ((await files.kind(folder)).kind !== "folder") return null;
  const earlier = await recordedIn(files, folder);
  if (!(await movesDue(files, folder))) {
    await marked(files, folder);
    return earlier;
  }
  const moved = await movesIn(
    files,
    folder,
    (await reachedFrom(files, folder)) ?? [],
  );
  if (moved.length === 0) {
    await marked(files, folder);
    return earlier;
  }
  const brought: Brought = {
    folder,
    moved: [
      ...(earlier?.moved ?? []).filter((one) =>
        moved.every((now) => now.file !== one.file),
      ),
      ...(await Promise.all(
        moved.map(async ({ file, moves, text }) => ({
          file,
          moves,
          digest: await digestOf(world, encoder.encode(text)),
        })),
      )),
    ],
    kept: earlier?.kept ?? (await keptBefore(world, folder, reach)),
  };
  await recorded(files, brought);
  for (const one of moved)
    await files.writeAtomic(`${folder}/${one.file}`, encoder.encode(one.text));
  await marked(files, folder);
  return brought;
};

type Settling = Pick<World, "files" | "processes" | "clock" | "crypto">;

const changedSince = async (
  world: Settling,
  brought: Brought,
): Promise<readonly string[]> => {
  const changed: string[] = [];
  for (const one of brought.moved) {
    const path = `${brought.folder}/${one.file}`;
    const now =
      (await world.files.kind(path)).kind === "file"
        ? await digestOf(world, await world.files.read(path))
        : null;
    if (now !== one.digest) changed.push(one.file);
  }
  return changed;
};

const committedIn = async (
  world: Settling,
  brought: Brought,
  reach: () => Pairs,
): Promise<Kept> => {
  if (brought.kept.kind !== "uncommitted") return brought.kept;
  const changed = await changedSince(world, brought);
  const kept = brought.moved
    .map((one) => one.file)
    .filter((file) => !changed.includes(file));
  if (kept.length === 0) return { kind: "changed", commit: null, changed };
  const stop = new AbortController();
  const timer = world.clock.setTimeout(() => stop.abort(), COMMIT_WITHIN_MS);
  try {
    const committed = await gitFolder(world, brought.folder, reach).commit(
      broughtSubject,
      kept,
      stop.signal,
    );
    if (committed.kind === "failed")
      return { kind: "beside", why: committed.why };
    return changed.length === 0
      ? { kind: "committed", commit: committed.commit }
      : { kind: "changed", commit: committed.commit, changed };
  } catch (error) {
    return {
      kind: "beside",
      why: stop.signal.aborted
        ? `git commit did not finish within ${COMMIT_WITHIN_MS / 60_000} minute, perhaps waiting on a commit hook or a signing prompt`
        : `git commit failed: ${thrownWords(error)}`,
    };
  } finally {
    world.clock.clearTimeout(timer);
  }
};

export const settle = async (
  world: Settling,
  brought: Brought,
  reach: () => Pairs,
  log: (words: string) => void,
  tell: (told: Told) => Promise<"told" | "waiting">,
): Promise<"told" | "waiting"> => {
  const told: Told = {
    ...brought,
    kept: await committedIn(world, brought, reach),
  };
  await recorded(world.files, told);
  log(broughtWords(told));
  const heard = await tell(told);
  if (heard === "told") await world.files.remove(recordAt(brought.folder));
  return heard;
};

const keptWords = (told: Told): string => {
  const { kept } = told;
  if (kept.kind === "committed")
    return `Tend committed it as ${kept.commit.slice(0, 12)}, "${broughtSubject}": git revert ${kept.commit.slice(0, 12)} undoes it.`;
  if (kept.kind === "changed")
    return [
      ...(kept.commit === null
        ? []
        : [
            `Tend committed the rest as ${kept.commit.slice(0, 12)}, "${broughtSubject}": git revert ${kept.commit.slice(0, 12)} undoes that.`,
          ]),
      `Tend did not commit ${kept.changed.join(", ")}, because you changed ${kept.changed.length === 1 ? "it" : "them"} since Tend edited ${kept.changed.length === 1 ? "it" : "them"}: the lines Tend added stay beside your edits, and deleting them undoes them.`,
    ].join(" ");
  if (kept.kind === "beside")
    return `Tend did not commit it, because ${kept.why}: git diff shows the lines it added, and deleting them undoes it.`;
  return `${kept.why}, so only these words record it: deleting the added text undoes it, and the toolkit is then refused again.`;
};

const OLDER =
  'Tend 0.0.20 and earlier refuse a critical setting that says runs, so before going back to such a build, or handing this folder to a machine still on one, delete each runs: "later" Tend added.';

export const broughtWords = (told: Told): string =>
  [
    `Tend added ${movesWords(told.moved)} in ${told.folder}, so its toolkits load on Tend's SDK ${MOVED_IN}.`,
    WHY_MOVED,
    keptWords(told),
    ...(told.moved.some((one) =>
      one.moves.some((move) => move.about === "runs"),
    )
      ? [OLDER]
      : []),
  ].join(" ");
