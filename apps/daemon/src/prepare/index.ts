import { SDK_REVIEW } from "../../../../packages/protocol/src/toolkit-help";
import type { BuildId } from "../../../../packages/protocol/src/index";
import { thrownWords, type World } from "../../../../packages/world/src/index";
import { stateDir, installUnder } from "../../../../packages/world/src/install";
import { chosenHere } from "../settings/index";
import { CODE_OWN, ownFoldersOf } from "../settings/tend";
import {
  copiedState,
  lastUsedWith,
  openWriter,
  writtenByNewer,
  type FellBack,
  type Imported,
} from "../state/index";
import { movesDue, movesIn, movesWords, WHY_MOVED } from "../porting/sdk-moves";
import { UPGRADES, upgradedCopy, type Upgrade } from "../upgrades/index";
import {
  checkedCode,
  reachedFrom,
  clipped,
  type Against,
  type Broken,
  type CodeChecked,
  type Compiler,
  type Under,
} from "./code";

export const PREPARE_FLAG = "--prepare";

export type Prepared =
  | { readonly kind: "opens"; readonly said: string }
  | { readonly kind: "refused"; readonly why: string };

export type Preparing = {
  readonly state: string;
  readonly scratch: string;
  readonly build: BuildId;
  readonly compiler: Compiler;
  readonly against: Against;
  readonly upgrades: readonly Upgrade[];
};

type Place = Pick<World, "files" | "clock" | "ids" | "databases" | "processes">;

type Refused = Extract<Prepared, { readonly kind: "refused" }>;

type Opened =
  | {
      readonly kind: "opened";
      readonly folders: readonly string[];
      readonly unfinished: readonly string[];
    }
  | Refused;

const MOST_NAMED = 5;

const MOST_MESSAGE = 160;

const unreadable = (preparing: Preparing): Refused => ({
  kind: "refused",
  why: `${preparing.state} does not read: a start would set its unreadable writes aside`,
});

const lostWords = (
  preparing: Preparing,
  fellBack: FellBack | null,
  imported: Imported | null,
): Refused | null => {
  if (fellBack?.lost.kind === "unreadable") return unreadable(preparing);
  if (fellBack?.lost.kind === "missing")
    return {
      kind: "refused",
      why: `${preparing.state} holds no state document, though it held one before`,
    };
  if (imported?.kind === "unreadable")
    return {
      kind: "refused",
      why: `${preparing.state} holds a state document from before SQLite that does not read: a start would begin empty`,
    };
  return null;
};

const openedCopy = async (
  world: Place,
  preparing: Preparing,
  copy: string,
): Promise<Opened> => {
  const opened = await openWriter(
    world,
    copy,
    `a dry run of build ${preparing.build}`,
  );
  if (opened.kind === "newer")
    return {
      kind: "refused",
      why: writtenByNewer(preparing.state, opened.version),
    };
  if (opened.kind === "newer-build")
    return {
      kind: "refused",
      why: lastUsedWith(opened.build, preparing.build),
    };
  if (opened.kind === "held")
    return {
      kind: "refused",
      why: `the private copy of ${preparing.state} is held by ${opened.holder}`,
    };
  const lost = lostWords(preparing, opened.fellBack, opened.imported);
  const upgraded =
    lost === null
      ? await upgradedCopy(opened.writer, preparing.upgrades)
      : null;
  const folders = ownFoldersOf(chosenHere(opened.writer.doc(), CODE_OWN));
  await opened.writer.close();
  if (lost !== null) return lost;
  if (upgraded?.kind === "refused")
    return {
      kind: "refused",
      why: `${preparing.state} would not finish upgrading under build ${preparing.build}: ${upgraded.why}`,
    };
  return { kind: "opened", folders, unfinished: upgraded?.unfinished ?? [] };
};

const compilerWords = (message: string): string => {
  if (message.length <= MOST_MESSAGE) return message;
  const reason = message.slice(message.lastIndexOf("\n") + 1).trimStart();
  return clipped(reason, MOST_MESSAGE);
};

const brokenWords = (broken: Broken): string =>
  `${clipped(broken.file, MOST_MESSAGE)} (${errorsWords(broken.count)}, first ${broken.first.code} at ${broken.first.at}: ${compilerWords(broken.first.message)})`;

const moreWords = (broken: readonly Broken[]): string =>
  broken.length > MOST_NAMED
    ? `; and ${broken.length - MOST_NAMED} more files`
    : "";

const errorsWords = (count: number): string =>
  `${count} ${count === 1 ? "error" : "errors"}`;

const breaksWords = (
  preparing: Preparing,
  folder: string,
  broken: readonly Broken[],
  under: Under,
): string => {
  const named = `${broken.slice(0, MOST_NAMED).map(brokenWords).join("; ")}${moreWords(broken)}`;
  const doesNot = `the code in ${folder} does not type-check against the SDK build ${preparing.build} carries, so the current build keeps running: ${named}.`;
  if (under.kind === "compared")
    return `the code in ${folder} has type errors under the SDK build ${preparing.build} carries that it does not have under the running build, so the current build keeps running: ${named}. ${SDK_REVIEW}`;
  return `${doesNot} Whether the running build has these errors too is unknown (${under.why}), so they all count. ${SDK_REVIEW}`;
};

const codeWords = (
  preparing: Preparing,
  folder: string,
  checked: CodeChecked,
): Prepared => {
  const opens = `${preparing.state} opens under build ${preparing.build} as it is`;
  if (checked.kind === "fits")
    return {
      kind: "opens",
      said: `${opens}, and the code in ${folder} type-checks against the SDK it carries.`,
    };
  if (checked.kind === "kept")
    return {
      kind: "opens",
      said: `${opens}, and the code in ${folder} gains no type error under the SDK it carries; it already has ${errorsWords(checked.kept)} under the running build.`,
    };
  if (checked.kind === "empty")
    return {
      kind: "opens",
      said: `${opens}, and ${folder} holds no code Tend loads: no toolkit or role entry is in it.`,
    };
  if (checked.kind === "unknown")
    return {
      kind: "refused",
      why: `whether the code in ${folder} works under build ${preparing.build} is unknown: ${checked.why}. The current build keeps running; ask Home to look at ${folder} with you, then try the update again.`,
    };
  return {
    kind: "refused",
    why: breaksWords(preparing, folder, checked.broken, checked.under),
  };
};

const WORK_PREFIX = "tend-prepare-";

export const DEAD_WORK_MS = 15 * 60_000;

const sweptDeadWork = async (world: Place, scratch: string): Promise<void> => {
  if ((await world.files.kind(scratch)).kind !== "folder") return;
  const before = world.clock.now() - DEAD_WORK_MS;
  for (const path of await world.files.list(scratch)) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const began = Number(name.slice(WORK_PREFIX.length).split("-")[0]);
    if (
      name.startsWith(WORK_PREFIX) &&
      Number.isSafeInteger(began) &&
      began < before
    )
      await world.files.remove(path);
  }
};

export const prepare = async (
  world: Place,
  preparing: Preparing,
): Promise<Prepared> => {
  await sweptDeadWork(world, preparing.scratch);
  if ((await world.files.kind(preparing.state)).kind !== "folder")
    return {
      kind: "opens",
      said: `No kept state in ${preparing.state}; nothing to open.`,
    };
  const work = `${preparing.scratch}/${WORK_PREFIX}${world.clock.now()}-${world.ids.mint()}`;
  const copy = `${work}/state`;
  try {
    const copied = await copiedState(world, preparing.state, copy);
    if (copied.kind === "unreadable") return unreadable(preparing);
    if (copied.files === 0)
      return {
        kind: "opens",
        said: `No kept state in ${preparing.state}; nothing to open.`,
      };
    const opened = await openedCopy(world, preparing, copy);
    if (opened.kind === "refused") return opened;
    return withUnfinished(
      preparing,
      await checkedFolders(world, preparing, opened.folders, work),
      opened.unfinished,
    );
  } finally {
    await world.files.remove(work);
  }
};

const withUnfinished = (
  preparing: Preparing,
  prepared: Prepared,
  unfinished: readonly string[],
): Prepared =>
  prepared.kind === "opens" && unfinished.length > 0
    ? {
        kind: "opens",
        said: `${prepared.said} Build ${preparing.build} will start with these upgrades unfinished, and try them again at each start: ${unfinished.join("; ")}.`,
      }
    : prepared;

const checkedFolders = async (
  world: Place,
  preparing: Preparing,
  folders: readonly string[],
  work: string,
): Promise<Prepared> => {
  const [folder] = folders;
  if (folder === undefined)
    return {
      kind: "opens",
      said: `${preparing.state} opens under build ${preparing.build} as it is.`,
    };
  const checking = {
    moves: "none" as const,
    compiler: preparing.compiler,
    against: preparing.against,
    build: preparing.build,
    folder,
  };
  const asIs = await checkedCode(world, { ...checking, work });
  if (asIs.kind !== "breaks") return codeWords(preparing, folder, asIs);
  const moved = (await movesDue(world.files, folder))
    ? await movesIn(
        world.files,
        folder,
        (await reachedFrom(world.files, folder)) ?? [],
      )
    : [];
  if (moved.length === 0) return codeWords(preparing, folder, asIs);
  const whenMoved = await checkedCode(world, {
    ...checking,
    moves: "apply",
    work: `${work}/moved`,
  });
  return whenMoved.kind === "breaks" || whenMoved.kind === "unknown"
    ? codeWords(preparing, folder, asIs)
    : {
        kind: "opens",
        said: `${preparing.state} opens under build ${preparing.build} as it is, and the code in ${folder} type-checks against the SDK it carries once build ${preparing.build} adds, when it starts, ${movesWords(moved)}. ${WHY_MOVED}`,
      };
};

export const AGAINST_FLAG = "--against";

export type Asked = { readonly under: string; readonly against: Against };

const isAbsolute = (path: string | undefined): path is string =>
  path !== undefined && path.startsWith("/");

export const prepareArgs = (args: readonly string[]): Asked | string => {
  const [flag, under, againstFlag, against] = args;
  if (flag !== "--under" || !isAbsolute(under))
    return `tend-daemon ${PREPARE_FLAG} needs an absolute --under <data folder>, not ${args.join(" ") || "nothing"}`;
  if (args.length === 2) return { under, against: { kind: "previous", under } };
  if (args.length === 4 && againstFlag === AGAINST_FLAG && isAbsolute(against))
    return { under, against: { kind: "against", code: against } };
  return `tend-daemon ${PREPARE_FLAG} accepts ${AGAINST_FLAG} <absolute path to the running SDK> after the data folder, not ${args.slice(2).join(" ")}`;
};

export type Say = (to: "out" | "err", text: string) => void;

export const runPrepare = async (
  world: Place,
  args: readonly string[],
  build: BuildId,
  compiler: Compiler,
  scratch: string,
  say: Say,
): Promise<number> => {
  const asked = prepareArgs(args);
  if (typeof asked === "string") {
    say("err", `${asked}\n`);
    return 2;
  }
  try {
    const prepared = await prepare(world, {
      state: stateDir(installUnder(asked.under)),
      scratch,
      build,
      compiler,
      against: asked.against,
      upgrades: UPGRADES,
    });
    if (prepared.kind === "refused") {
      say("err", `${prepared.why}\n`);
      return 1;
    }
    say("out", `${prepared.said}\n`);
    return 0;
  } catch (error) {
    say("err", `${thrownWords(error)}\n`);
    return 1;
  }
};
