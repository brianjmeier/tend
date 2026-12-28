import {
  appBuildMetadata,
  confOf,
  appName,
  appPlistValue,
  BUILD_KEY,
  type Conf,
} from "../../pack/src/app";
import {
  BuildId,
  isRecord,
  newerBuild,
} from "../../../packages/protocol/src/index";
import {
  folderOf,
  nameOf,
  outputWords,
  succeeded,
  thrownWords,
  type Files,
  type World,
} from "../../../packages/world/src/index";
import {
  installForHome,
  stateDir,
  systemdUnitOf,
} from "../../../packages/world/src/install";
import {
  BEFORE_SLOT,
  OLD_DOCUMENT,
  databasePath,
  moveDatabase,
  readState,
} from "../../daemon/src/state/index";
import { lowered } from "./agent-document";
import { linuxCodeIn } from "./linux";
import {
  answering,
  codeIn,
  launchctl,
  ran,
  ready,
  stopped,
  type Asked,
  type Context,
  type InstallWorld,
  type Tools,
} from "./index";

export type RollbackTools = Tools & {
  readonly osascript: string;
  readonly open: string;
};

export type RollbackAsked = Omit<Asked, "tools"> & {
  readonly tools: RollbackTools;
};

export type Said = (to: "out" | "err", line: string) => void;

export const ROLLBACK = "bun run rollback:local";

const DONE = 0;
const REFUSED = 1;
const USAGE = 2;

class Refusal extends Error {}

type RollbackFiles = Files & {
  exchange(one: string, two: string): Promise<void>;
};

export type RollbackWorld = InstallWorld &
  Pick<World, "databases"> & { readonly files: RollbackFiles };

type Reads = Pick<World, "files" | "databases">;

type Facts = { readonly build: BuildId; readonly revision: number };

type Change = {
  readonly conf: Conf;
  readonly state: string;
  readonly app: string;
  readonly target: BuildId;
  readonly from: BuildId;
  readonly previousApplication: string;
  readonly rolledBackApplication: string;
};

type Plan = Change & {
  readonly current: Facts;
  readonly kept: Facts;
  readonly slot: string;
  readonly aside: string;
};

const byHand = (state: string, slot: string): string =>
  `${slot} holds a state document from before SQLite, which ${ROLLBACK} does not return to. By hand: quit Tend, move ${databasePath(state)} and its -wal and -shm files out of ${state}, and put the previous app back; it reads ${state}/${OLD_DOCUMENT} as it was when the database was made, and everything done since is not in it.`;

const factsOf = async (world: Reads, dir: string): Promise<Facts> => {
  const path = databasePath(dir);
  if ((await world.files.kind(path)).kind === "missing")
    throw new Refusal(`There is no state database at ${path}.`);
  const read = await readState(world, dir);
  if (read === null)
    throw new Refusal(
      `The state database at ${path} does not read as a state database.`,
    );
  if (read.build === null)
    throw new Refusal(
      `The state database at ${path} names no build that wrote it.`,
    );
  return { build: read.build, revision: read.revision };
};

const cycleSuffix = (cycle: number): string =>
  cycle === 1 ? "" : `.~${cycle}~`;

const freeName = async (
  files: Files,
  candidate: (suffix: string) => string,
): Promise<string> => {
  let cycle = 1;
  while ((await files.kind(candidate(cycleSuffix(cycle)))).kind !== "missing")
    cycle += 1;
  return candidate(cycleSuffix(cycle));
};

const slotsIn = async (
  files: Files,
  state: string,
): Promise<readonly string[]> => {
  if ((await files.kind(state)).kind !== "folder") return [];
  return (await files.list(state)).filter((path) =>
    nameOf(path).startsWith(BEFORE_SLOT),
  );
};

const planned = async (
  world: Reads,
  conf: Conf,
  data: string,
  state: string,
  app: string,
): Promise<Plan> => {
  const { files } = world;
  const slots = await slotsIn(files, state);
  if (slots.length > 1)
    throw new Refusal(
      `${state} keeps more than one earlier state document (${slots.map(nameOf).join(", ")}); keep the one to return to.`,
    );
  const [slot] = slots;
  if (slot === undefined)
    throw new Refusal(
      `${state} keeps no state document from an earlier build; there is nothing to roll back to.`,
    );
  const named = BuildId.parse(nameOf(slot).slice(BEFORE_SLOT.length));
  if (named.kind !== "id")
    throw new Refusal(`${slot} does not name the build that kept it.`);
  const target = named.id;
  const current = await factsOf(world, state);
  if (!newerBuild(current.build, target))
    throw new Refusal(
      `The state database was written by ${conf.name} ${current.build}, which is not newer than ${target}; there is nothing to roll back.`,
    );
  if (
    (await files.kind(databasePath(slot))).kind === "missing" &&
    (await files.kind(`${slot}/${OLD_DOCUMENT}`)).kind !== "missing"
  )
    throw new Refusal(byHand(state, slot));
  const kept = await factsOf(world, slot);
  if (kept.build !== target)
    throw new Refusal(
      `${databasePath(slot)} was written by ${conf.name} ${kept.build}, not ${target}.`,
    );
  const previousApplication = `${data}/installs/previous/${appName(conf)}`;
  if ((await files.kind(previousApplication)).kind === "missing")
    throw new Refusal(
      `There is no previous ${conf.name} at ${previousApplication}.`,
    );
  const previousBuild = await appPlistValue(
    files,
    previousApplication,
    BUILD_KEY,
  );
  if (previousBuild !== target)
    throw new Refusal(
      `${previousApplication} is ${conf.name} ${previousBuild ?? "of no stated build"}, not ${target}, which kept the state document.`,
    );
  const from = current.build;
  return {
    conf,
    state,
    app,
    target,
    from,
    current,
    kept,
    slot,
    aside: await freeName(
      files,
      (suffix) => `${state}/rolled-back-${from}${suffix}`,
    ),
    previousApplication,
    rolledBackApplication: await freeName(
      files,
      (suffix) =>
        `${data}/installs/rolled-back/${conf.name}-${from}.app${suffix}`,
    ),
  };
};

// The first Leasehold that keeps a stopped database until its Tendy ends is also the first to pack this file.
const KEEPS_STOPPED = "node_modules/leasehold/src/contracts/leases.ts";

const stoppedIn = async (
  files: Files,
  data: string,
): Promise<number | "unread"> => {
  const path = `${data}/leasehold/state.json`;
  if ((await files.kind(path)).kind === "missing") return 0;
  try {
    const state: unknown = JSON.parse(
      new TextDecoder().decode(await files.read(path)),
    );
    return isRecord(state) && isRecord(state.leases)
      ? Object.values(state.leases).filter(
          (lease) => isRecord(lease) && lease.state === "stopped",
        ).length
      : "unread";
  } catch {
    return "unread";
  }
};

const stoppedLost = async (
  files: Files,
  data: string,
  code: string,
  { conf, target }: Change,
): Promise<readonly string[]> => {
  const stopped = await stoppedIn(files, data);
  if (
    stopped === 0 ||
    (await files.kind(`${code}/${KEEPS_STOPPED}`)).kind !== "missing"
  )
    return [];
  const now =
    stopped === "unread"
      ? "Which databases are stopped now could not be read."
      : stopped === 1
        ? "1 database is stopped now."
        : `${stopped} databases are stopped now.`;
  return [
    `  ${now} ${conf.name} ${target} deletes a stopped database, with its data, a day after it was last used. Start it again under Resources in ${conf.name} and save what you need before you go on.`,
  ];
};

const described = (plan: Plan): readonly string[] => [
  `${ROLLBACK} returns this Mac to ${plan.conf.name} ${plan.target} from ${plan.from}.`,
  `  The state database goes back from revision ${plan.current.revision} to revision ${plan.kept.revision}, written by ${plan.conf.name} ${plan.target}.`,
  `  Conversations and changes made under ${plan.conf.name} ${plan.from} will be lost from the app; they stay on disk in ${plan.aside}.`,
];

const returnPreviousApplication = async (
  files: Files,
  plan: Change,
  say: Said,
): Promise<void> => {
  await files.createDirAll(folderOf(plan.rolledBackApplication));
  await files.rename(plan.app, plan.rolledBackApplication);
  try {
    await files.rename(plan.previousApplication, plan.app);
  } catch (error) {
    await files.rename(plan.rolledBackApplication, plan.app);
    throw error;
  }
  say(
    "out",
    `Returned ${plan.conf.name} ${plan.target} to ${plan.app}; ${plan.conf.name} ${plan.from} is at ${plan.rolledBackApplication}.`,
  );
};

const putNewerApplicationBack = async (
  files: Files,
  plan: Change,
  say: Said,
): Promise<void> => {
  await files.rename(plan.app, plan.previousApplication);
  await files.rename(plan.rolledBackApplication, plan.app);
  say("out", `Put ${plan.conf.name} ${plan.from} back at ${plan.app}.`);
};

const restoreKeptDatabase = async (
  files: Files,
  plan: Plan,
  say: Said,
): Promise<void> => {
  const { state, slot, aside } = plan;
  try {
    await moveDatabase(files, state, aside);
  } catch (error) {
    const backup = databasePath(aside);
    if ((await files.size(backup)) === 0)
      say(
        "out",
        `Left an empty file at ${backup}. The live state database did not move.`,
      );
    throw error;
  }
  try {
    await moveDatabase(files, slot, state);
  } catch (error) {
    await moveDatabase(files, aside, state);
    await files.remove(aside);
    throw error;
  }
};

const finishRestore = async (
  files: Files,
  plan: Plan,
  say: Said,
): Promise<void> => {
  const { state, slot, aside } = plan;
  say(
    "out",
    `Restored the state database ${plan.conf.name} ${plan.target} kept; the one ${plan.conf.name} ${plan.from} wrote is beside it in ${aside}.`,
  );
  await files.flushFolder(state);
  await files.remove(slot);
};

const rolledBack = async (
  files: Files,
  plan: Plan | Change,
  say: Said,
): Promise<number> => {
  try {
    await returnPreviousApplication(files, plan, say);
    try {
      if ("slot" in plan) await restoreKeptDatabase(files, plan, say);
    } catch (error) {
      await putNewerApplicationBack(files, plan, say);
      throw error;
    }
    if ("slot" in plan) await finishRestore(files, plan, say);
    return DONE;
  } catch (error) {
    say(
      "err",
      `${ROLLBACK} stopped part way: ${thrownWords(error)}. Only the steps printed above were done; ${plan.conf.name} starts again as it stands.`,
    );
    return REFUSED;
  }
};

const linuxBuild = async (
  files: Files,
  path: string,
  conf: Conf,
): Promise<BuildId> => {
  const metadata = await appBuildMetadata(files, path);
  if (
    !metadata ||
    metadata.identifier !== conf.identifier ||
    metadata.name !== conf.name ||
    (await files.isSymlink(path))
  )
    throw new Refusal(`No matching Tend installation at ${path}.`);
  const read = BuildId.parse(metadata.build);
  if (read.kind !== "id" || !read.id.startsWith(metadata.version + "+"))
    throw new Refusal(`Invalid Tend metadata in ${path}.`);
  for (const bin of ["tend-window", "tend-daemon"]) {
    const file = path + "/bin/" + bin;
    if ((await files.isSymlink(file)) || !(await files.isProgram(file)))
      throw new Refusal(`No runnable ${bin} in ${path}.`);
  }
  return read.id;
};

const linuxPrevious = async (
  files: Files,
  app: string,
  conf: Conf,
): Promise<{ previousApplication: string; target: BuildId }> => {
  const marker = app + "/.tend-rollback-from";
  if ((await files.kind(marker)).kind !== "file")
    throw new Refusal(
      "The installed app does not identify a complete rollback copy.",
    );
  const expected = new TextDecoder().decode(await files.read(marker));
  const incoming = folderOf(app) + "/." + nameOf(app) + ".incoming";
  for (const path of [incoming, app + ".previous"]) {
    const metadata = await appBuildMetadata(files, path);
    if (metadata?.build === expected)
      return {
        previousApplication: path,
        target: await linuxBuild(files, path, conf),
      };
  }
  throw new Refusal("No matching Tend installation for the previous build.");
};

const linuxPlan = async (
  world: Reads,
  conf: Conf,
  state: string,
  app: string,
): Promise<Plan | Change> => {
  const { files } = world;
  const from = await linuxBuild(files, app, conf);
  const { previousApplication, target } = await linuxPrevious(files, app, conf);
  if (!newerBuild(from, target))
    throw new Refusal("There is no earlier Linux build to restore.");
  const rolledBackApplication = await freeName(
    files,
    (suffix) => app + ".rolled-back-" + from + suffix,
  );
  const change = {
    conf,
    app,
    state,
    from,
    target,
    previousApplication,
    rolledBackApplication,
  };
  const current = await factsOf(world, state);
  if (current.build === target) return change;
  if (current.build !== from)
    throw new Refusal("The installed app does not match the current database.");
  const slot = state + "/" + BEFORE_SLOT + target;
  const kept = await factsOf(world, slot);
  if (kept.build !== target)
    throw new Refusal("The previous app does not match the saved database.");
  const aside = await freeName(
    files,
    (suffix) => state + "/rolled-back-" + from + suffix,
  );
  return { ...change, current, kept, slot, aside };
};

const exchangeLinux = async (
  files: RollbackFiles,
  plan: Plan | Change,
  say: Said,
): Promise<number> => {
  const { app, previousApplication, rolledBackApplication } = plan;
  const parent = folderOf(app);
  await files.exchange(app, previousApplication);
  try {
    await files.flushFolder(parent);
    if ("slot" in plan) await restoreKeptDatabase(files, plan, say);
  } catch (error) {
    await files.exchange(app, previousApplication);
    await files.flushFolder(parent);
    throw error;
  }
  if ("slot" in plan) await finishRestore(files, plan, say);
  await files.rename(previousApplication, rolledBackApplication);
  await files.flushFolder(parent);
  say(
    "out",
    `Returned Tend ${plan.target} to ${app}. The displaced build is at ${rolledBackApplication}.`,
  );
  return DONE;
};

const rollbackLinux = async (
  world: RollbackWorld,
  asked: RollbackAsked,
  confirmed: boolean,
  say: Said,
): Promise<number> => {
  const unit = systemdUnitOf(asked.machine.home);
  const execute = (program: string, args: string[]) =>
    world.processes.run(
      { program, args, env: asked.env, cwd: "/", stdin: new Uint8Array() },
      null,
    );
  const service = async (verb: "stop" | "start") => {
    const status = await execute("systemctl", ["--user", verb, unit.name]);
    if (!succeeded(status))
      throw new Refusal(
        `Could not ${verb} ${unit.name}: ${outputWords(status)}`,
      );
  };
  try {
    const conf = await confOf(world.files, asked.repo);
    if (typeof conf === "string") throw new Refusal(conf);
    const placed = installForHome(asked.machine.home, "other");
    if (placed.kind === "refused") throw new Refusal(placed.why);
    const read = () =>
      linuxPlan(world, conf, stateDir(placed.install), unit.appDir);
    const plan = await read();
    say(
      "out",
      `${ROLLBACK} returns Tend on Linux to ${plan.target} from ${plan.from}.`,
    );
    if ("slot" in plan)
      say(
        "out",
        `Changes since that build will leave the app. The newer database stays in ${plan.aside}.`,
      );
    else
      say(
        "out",
        "The database still belongs to the previous build and will stay in place.",
      );
    for (const line of await stoppedLost(
      world.files,
      placed.install.dataDir,
      linuxCodeIn(plan.previousApplication),
      plan,
    ))
      say("out", line);
    if (!confirmed) {
      say("out", `Quit Tend, then run ${ROLLBACK} --yes to go ahead.`);
      return REFUSED;
    }
    const windows = await execute("pgrep", [
      "-u",
      String(asked.machine.uid),
      "-x",
      "tend-window",
    ]);
    if (windows.exit.kind !== "code" || windows.exit.code !== 1)
      throw new Refusal(
        "Could not confirm that Tend is closed. Quit Tend before restoring it.",
      );
    await service("stop");
    let status: number;
    try {
      const checked = await read();
      if (
        checked.from !== plan.from ||
        checked.target !== plan.target ||
        "slot" in checked !== "slot" in plan
      )
        throw new Refusal(
          "The installed builds or database changed during rollback.",
        );
      status = await exchangeLinux(world.files, checked, say);
    } finally {
      await service("start");
    }
    if (status === DONE) {
      const silent = await answering(world, placed.install.socket, plan.target);
      if (silent !== null) throw new Refusal(silent);
    }
    return status;
  } catch (error) {
    say("err", thrownWords(error));
    return REFUSED;
  }
};

export const rollback = async (
  world: RollbackWorld,
  asked: RollbackAsked,
  args: readonly string[],
  say: Said,
): Promise<number> => {
  const unknown = args.find((arg) => arg !== "--yes");
  if (unknown !== undefined) {
    say("err", `${ROLLBACK} takes only --yes, not ${unknown}.`);
    return USAGE;
  }
  if (asked.machine.platform === "linux")
    return rollbackLinux(world, asked, args.includes("--yes"), say);
  if (asked.machine.platform !== "darwin") {
    say(
      "err",
      `${ROLLBACK} runs on macOS or Linux, and this machine is ${asked.machine.platform} on ${asked.machine.arch}.`,
    );
    return USAGE;
  }
  const got = await ready(world, asked, (line) => say("out", line));
  if (got.kind === "refused") {
    say("err", got.why);
    return REFUSED;
  }
  const { context, conf, install, dest } = got;
  let plan: Plan;
  try {
    plan = await planned(world, conf, install.dataDir, stateDir(install), dest);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    say("err", error.message);
    return REFUSED;
  }
  const lost = await stoppedLost(
    world.files,
    install.dataDir,
    codeIn(plan.previousApplication),
    plan,
  );
  for (const line of [...described(plan), ...lost]) say("out", line);
  if (!args.includes("--yes")) {
    say("out", `Run ${ROLLBACK} --yes to go ahead.`);
    return REFUSED;
  }
  return actOn(context, asked, plan, say);
};

// An earlier build starts its agents at whatever priority the daemon has, so it gets the one it was made for.
const throttledAgain = async (
  files: Files,
  plist: string,
): Promise<string | null> => {
  if ((await files.kind(plist)).kind === "missing") return null;
  try {
    const agent = new TextDecoder().decode(await files.read(plist));
    const fitting = lowered(agent);
    if (fitting !== agent)
      await files.writeAtomic(plist, new TextEncoder().encode(fitting));
    return null;
  } catch (error) {
    return `${plist} could not be set for the earlier Tend, so nothing was moved: ${thrownWords(error)}`;
  }
};

const actOn = async (
  context: Context,
  asked: RollbackAsked,
  plan: Plan,
  say: Said,
): Promise<number> => {
  const { conf } = plan;
  const unset = await throttledAgain(context.world.files, context.agent.plist);
  if (unset !== null) {
    say("err", unset);
    return REFUSED;
  }
  await ran(context, asked.tools.osascript, [
    "-e",
    `if application id "${conf.identifier}" is running then tell application id "${conf.identifier}" to quit`,
  ]);
  const stuck = await stopped(context, "nothing was moved");
  if (stuck !== null) {
    say("err", `${stuck} Run ${ROLLBACK} --yes again.`);
    return REFUSED;
  }
  const status = await rolledBack(context.world.files, plan, say);
  const domain = `gui/${asked.machine.uid}`;
  const booted = await launchctl(context, [
    "bootstrap",
    domain,
    context.agent.plist,
  ]);
  if (!succeeded(booted))
    say(
      "err",
      `launchd did not take ${context.agent.plist} back: ${outputWords(booted)}. Start it with launchctl bootstrap ${domain} ${context.agent.plist}.`,
    );
  await ran(context, asked.tools.open, [plan.app]);
  return status;
};
