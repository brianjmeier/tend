import {
  asItsTendy,
  atRest,
  defineToolkit,
  done,
  doneAll,
  getTendy,
  leasehold,
  placeWordsOf,
  refusal,
  refused,
  refusesNothing,
  tendyAbove,
  text,
  ToolkitId,
  thrownWords as wordsOf,
  treeBelow,
  whole,
  words,
  type Answer,
  type Ending,
  type Decoder,
  type Hand,
  type ItsTendyWords,
  type Json,
  type Offered,
  type Outcome,
  type Refuses,
  type RosterEntry,
  type RowTone,
  type Tend,
  type TendyId,
} from "tend";

import {
  linesFor,
  NO_RECIPE,
  recipeDecoder,
  recipeRefuses,
  seedMissingWords,
  seedNeedsRefusal,
  withBlock,
  withoutBlock,
  type Recipe,
} from "./checkout";
import {
  aheadOf,
  asJson,
  asked,
  claimedToLeave,
  dueToLeave,
  durationWords,
  failedLetter,
  freeBlock,
  heldOf,
  heldWords,
  isWaiting,
  leasesOf,
  MINUTE,
  missingWords,
  needsWords,
  readyLetter,
  released,
  roomLine,
  roomOf,
  sameBuild,
  unremoved,
  withLease,
  type Built,
  type EnvWrite,
  type Held,
  type Lease,
  type Leases,
  type Mend,
} from "./lease";
import {
  isDue,
  recorded,
  sighted,
  sweepsJson,
  sweepsOf,
  SWEEP_GRACE_MS,
  SWEEP_LOOK_MS,
  watchOf,
  withWatch,
  type Swept,
  type Watch,
} from "./sweep";
import {
  ASK_AFTER_MS,
  askedOfThePerson,
  decided,
  gardenerLetter,
  holderLetter,
  keptWords,
  personQuestion,
  releasedWords,
  sparedFor,
} from "./room";
import {
  activity,
  admitLease,
  belongsTo,
  confirmsLegacyLogin,
  confirmsLogin,
  leaseLogin,
  leaseUrl,
  BLOCKS,
  bringUp,
  heldBlocks,
  inspect,
  ourStacks,
  LINKED,
  NEEDS,
  prepare,
  projectOf,
  reblock,
  remove,
  seed,
  serving,
  stopKeeping,
  takeDown,
  throughLink,
  type Connect,
  type Driver,
  type Needs,
  type Up,
} from "./supabase";

const LEASES = "leases";

const SWEEPS = "sweeps";

const SWEPT = "Swept";

const DATABASES = "Databases";

const CLI = "databases.cli";
const MOST = "databases.maxRunning";
const IDLE = "databases.idleLimit";
const CHECKOUT = "databases.checkout";
const AUTOMATIONS = "automations";
const PORT_TRIES = 3;

export const BUILD_LOOK_MS = 5_000;
export const IDLE_LOOK_MS = MINUTE;

export { SWEEP_GRACE_MS, SWEEP_LOOK_MS };

const SETTLED: Outcome = { kind: "settled" };

const NOT_A_TENDY =
  "a database is built for a Tendy, from the worktree it works in: the person and a toolkit's own hand hold none";

const CLOSED = "the call ended before the lease was kept";

const AUTOMATIONS_OFF =
  "automations are off in this garden, so nothing would build a database: the Tendy heading it proposes Automations on with settings.change, so mail it if it is not you";

type Changed<T> =
  { readonly kind: "written"; readonly value: T } | { readonly kind: "closed" };

type Read<T> =
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "refused"; readonly answer: Answer };

const leasesIn = async (tend: Tend): Promise<Leases> =>
  leasesOf(await tend.store.get(LEASES));

const change = async <T>(
  tend: Tend,
  step: (leases: Leases) => readonly [Leases, T],
): Promise<Changed<T>> => {
  const seen: T[] = [];
  const written = await tend.store.update(LEASES, (kept) => {
    const [next, value] = step(leasesOf(kept));
    seen.splice(0, seen.length, value);
    return asJson(next);
  });
  return written.kind === "written"
    ? { kind: "written", value: seen[0] as T }
    : { kind: "closed" };
};

const read = <T>(tend: Tend, id: string, as: Decoder<T>): Read<T> => {
  const setting = tend.setting(id, as);
  return setting.kind === "value"
    ? { kind: "read", value: setting.value }
    : {
        kind: "refused",
        answer: { kind: "refused", refusal: setting.refusal },
      };
};

const settingOf = <T>(tend: Tend, id: string, as: Decoder<T>): T => {
  const setting = read(tend, id, as);
  if (setting.kind === "refused")
    throw new Error(
      setting.answer.kind === "refused"
        ? setting.answer.refusal.why
        : `${id} could not be read`,
    );
  return setting.value;
};

const driverOf = (tend: Tend): Driver => ({
  world: tend.world,
  cli: settingOf(tend, CLI, text).trim(),
  signal: tend.signal,
});

const EXTERNAL_CHECKOUT: Recipe = {
  envFile: "",
  env: [],
  seed: [],
  seedNeeds: "db",
  seedRequires: "",
};

const NO_ENV: EnvWrite = { kind: "none" };

const encoder = new TextEncoder();

const decoder = new TextDecoder();

const isThere = async (tend: Tend, path: string): Promise<boolean> =>
  (await tend.world.files.kind(path)).kind !== "missing";

const envLinesOf = (
  recipe: Recipe,
  connect: Connect,
): readonly (readonly [string, string])[] =>
  recipe.envFile === ""
    ? []
    : linesFor(recipe.env, connect).map(
        (line) => [line.name, line.value] as const,
      );

const envWritten = async (
  tend: Tend,
  worktree: string,
  recipe: Recipe,
  connect: Connect,
): Promise<EnvWrite> => {
  if (recipe.envFile === "") return NO_ENV;
  const path = `${worktree}/${recipe.envFile}`;
  try {
    if (await throughLink(tend.world, worktree, recipe.envFile))
      return { kind: "unwritten", path, why: `it ${LINKED}` };
    const before = (await isThere(tend, path))
      ? decoder.decode(await tend.world.files.read(path))
      : "";
    await tend.world.files.writeAtomic(
      path,
      encoder.encode(withBlock(before, linesFor(recipe.env, connect))),
    );
    return { kind: "written", path };
  } catch (error) {
    return { kind: "unwritten", path, why: wordsOf(error) };
  }
};

const blockCleared = async (
  tend: Tend,
  path: string | null,
): Promise<string | null> => {
  if (path === null) return null;
  try {
    if ((await tend.world.files.kind(path)).kind !== "file") return null;
    const before = decoder.decode(await tend.world.files.read(path));
    const after = withoutBlock(before);
    if (after === before) return null;
    if (after === "") await tend.world.files.remove(path);
    if (after !== "")
      await tend.world.files.writeAtomic(path, encoder.encode(after));
    return null;
  } catch (error) {
    return `${path} could not be written to take the toolkit's lines out: ${wordsOf(error)}`;
  }
};

const NO_SAVED_LOGIN =
  "This lease has no saved login to verify the existing database. Keep it intact until you have backed up any data you need. Use databases.release only when you are ready to discard it and ask for a fresh lease.";

const heldAnswer = async (
  tend: Tend,
  tendy: string | null,
  intent: "read" | "lease",
): Promise<Answer> => {
  const leases = await leasesIn(tend);
  const held: Held = heldOf(
    tendy === null ? null : (leases[tendy] ?? null),
    leases,
    settingOf(tend, MOST, whole),
    tend.world.clock.now(),
  );
  if (held.kind !== "ready" || tendy === null)
    return done("lease", held as unknown as Json);
  const seen = leases[tendy]!;
  const driver = driverOf(tend);
  const project = projectOf(tendy);
  const live = await serving(driver, project, held.connect);
  if (live.kind === "unknown") return refused("unreachable", live.why);
  if (live.kind === "missing") {
    const counters = await activity(driver, project, held.connect);
    if (!confirmedDown(counters))
      return refused(
        "unreachable",
        "the database was absent from the list but its shutdown could not be confirmed. Do not use the saved address.",
      );
  }
  if (live.kind === "missing" && intent === "read")
    return done("lease", {
      kind: "failed",
      needs: held.needs,
      why: `${live.why}. Ask again with databases.lease.`,
    });
  const login = seen.built?.login ?? null;
  if (login === null) return refused("unreachable", NO_SAVED_LOGIN);
  const upgrade =
    URL.parse(held.connect.dbUrl)?.username.startsWith("tend_") === true;
  if (upgrade && intent === "read")
    return refused(
      "unreachable",
      "Ask again with databases.lease to update the login on this volume.",
    );
  if (live.kind === "missing" || upgrade) {
    const now = tend.world.clock.now();
    const queued = await change(tend, (all) => {
      const own = all[tendy] ?? null;
      if (!sameReady(own, seen) || own.usedAt !== seen.usedAt)
        return [all, null];
      return [
        withLease(all, tendy, {
          ...own,
          state: {
            kind: "asked",
            building: live.kind === "serving",
            since: now,
            lookedAt: now,
            toldStuck: false,
          },
        }),
        null,
      ];
    });
    return queued.kind === "written"
      ? heldAnswer(tend, tendy, "read")
      : refused("gone", CLOSED);
  }
  const matches =
    seen.block !== null &&
    belongsTo(held.connect, seen.block) &&
    leaseUrl(held.connect.dbUrl, login) === held.connect.dbUrl;
  if (
    !matches ||
    !(await confirmsLogin(driver, project, login).catch(() => false))
  )
    return refused(
      "unreachable",
      "the database port is published but the lease login could not be verified. Do not use the saved address. Retry with databases.held.",
    );
  const current = (await leasesIn(tend))[tendy] ?? null;
  if (!sameReady(current, seen) || current.usedAt !== seen.usedAt)
    return refused(
      "unreachable",
      "the lease changed while its ports were checked. Ask again with databases.held.",
    );
  return done("lease", held as unknown as Json);
};

const entryOf = (tend: Tend, tendy: string): RosterEntry | null =>
  getTendy(tend.roster(), tendy as TendyId);

const nameIn = (tend: Tend, tendy: string): string =>
  entryOf(tend, tendy)?.name ?? tendy;

const callerTendy = (tend: Tend): TendyId | null =>
  tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;

const lease = async (tend: Tend, needs: Needs): Promise<Answer> => {
  const tendy = callerTendy(tend);
  if (tendy === null) return refused("denied", NOT_A_TENDY);
  const automations = read(tend, AUTOMATIONS, words(["off", "on"]));
  if (automations.kind === "refused") return automations.answer;
  if (automations.value === "off") return refused("invalid", AUTOMATIONS_OFF);
  return request(tend, tendy, needs, null);
};

const request = async (
  tend: Tend,
  tendy: string,
  needs: Needs,
  workspace: string | null,
): Promise<Answer> => {
  const entry = entryOf(tend, tendy);
  const worktree = workspace ?? entry?.worktree ?? null;
  if (worktree === null)
    return refused(
      "invalid",
      `${entry?.name ?? tendy} works in no worktree on this machine, and a database is built from the supabase folder of the worktree a Tendy works in`,
    );
  if (tend.folder.kind === "refused") return refused("denied", tend.folder.why);
  const recipe =
    workspace === null
      ? read(tend, CHECKOUT, recipeDecoder)
      : { kind: "read" as const, value: EXTERNAL_CHECKOUT };
  if (recipe.kind === "refused") return recipe.answer;
  const short = seedNeedsRefusal(recipe.value, needs);
  if (short !== null) return refused("invalid", short);
  const seeding =
    recipe.value.seed.length > 0 && recipe.value.seedRequires !== "";
  if (
    seeding &&
    !(await isThere(tend, `${worktree}/${recipe.value.seedRequires}`))
  )
    return refused("invalid", seedMissingWords(recipe.value, worktree));
  const inspected = await inspect(tend.world, worktree);
  if (inspected.kind === "refused") return refused("invalid", inspected.why);
  const ask = {
    tendy,
    needs,
    wanted: inspected.digest,
    workdir: `${tend.folder.path}/${tendy}`,
    at: tend.world.clock.now(),
  };
  const changed = await change<Lease | "unverified" | null>(tend, (leases) => {
    if (
      Object.keys(leases).some(
        (other) => other !== tendy && projectOf(other) === projectOf(tendy),
      )
    )
      return [leases, null];
    const previous = leases[tendy] ?? null;
    if (previous !== null && !previous.built?.login) {
      const state = previous.state;
      const resuming =
        state.kind === "failed" &&
        state.resume &&
        previous.built !== null &&
        !previous.built.admission;
      if (
        state.kind === "ready" ||
        state.kind === "stopped" ||
        resuming ||
        (previous.built !== null && previous.wanted === "")
      )
        return [leases, "unverified"];
    }
    const next = asked(previous, ask);
    return [withLease(leases, tendy, next), next];
  });
  if (changed.kind === "closed") return refused("gone", CLOSED);
  if (changed.value === "unverified")
    return refused("unreachable", NO_SAVED_LOGIN);
  if (changed.value === null)
    return refused(
      "denied",
      "another lease owns this database project, so nothing was started",
    );
  return heldAnswer(tend, tendy, "lease");
};

const RELEASED_FOR_THE_PERSON =
  "databases.releaseFor is the person's Release press on a database's row, or the Gardener's answer for a Tendy in its garden; a Tendy gives its own back with databases.release";

const DATABASES_TOOLKIT = ToolkitId.spelled("databases");

const RELEASING: ItsTendyWords = {
  byToolkit: RELEASED_FOR_THE_PERSON,
  undrawn: RELEASED_FOR_THE_PERSON,
};

const releaseFor = (tend: Tend, tendy: string): Promise<Answer> =>
  asItsTendy(tend, RELEASING, DATABASES_TOOLKIT, async (by) => {
    const entry = entryOf(tend, tendy);
    if (
      by.kind === "tendy" &&
      (entry === null || tendyAbove(entry) !== by.tendy)
    )
      return refused("denied", RELEASED_FOR_THE_PERSON);
    if (entry === null && (await leasesIn(tend))[tendy] === undefined)
      return refused(
        "invalid",
        `${tendy} is no Tendy on the roster, so no database was released`,
      );
    return leaving(tend, tendy);
  });

const USING_BY_ITSELF =
  "databases.using is said by the Tendy that holds the database, by the Gardener of the garden it grows in, or by the person's Keep";

const USING: ItsTendyWords = {
  byToolkit: USING_BY_ITSELF,
  undrawn: USING_BY_ITSELF,
};

const using = (tend: Tend, tendy: string): Promise<Answer> =>
  asItsTendy(tend, USING, DATABASES_TOOLKIT, (by) => usingBy(tend, by, tendy));

const usingBy = async (
  tend: Tend,
  by: Hand,
  tendy: string,
): Promise<Answer> => {
  const entry = entryOf(tend, tendy);
  if (
    entry === null ||
    (by.kind === "tendy" &&
      by.tendy !== tendy &&
      tendyAbove(entry) !== by.tendy)
  )
    return refused("denied", USING_BY_ITSELF);
  const now = tend.world.clock.now();
  const idle = settingOf(tend, IDLE, whole);
  const changed = await change(tend, (leases) => {
    const own = leases[tendy] ?? null;
    if (own === null || own.state.kind !== "ready") return [leases, null];
    const spared = sparedFor(own.askedTimes, idle);
    return [
      withLease(leases, tendy, {
        ...own,
        asking: null,
        sparedUntil: now + spared,
      }),
      spared,
    ];
  });
  if (changed.kind !== "written") return refused("gone", CLOSED);
  if (changed.value === null)
    return refused(
      "invalid",
      `${entry.name} holds no running database, so there is nothing to keep using`,
    );
  return doneAll({ tendy, sparedFor: changed.value });
};

const release = async (tend: Tend): Promise<Answer> => {
  const tendy = callerTendy(tend);
  return tendy === null ? heldAnswer(tend, null, "read") : leaving(tend, tendy);
};

const markedLeaving = (tend: Tend, tendy: string): Promise<Changed<null>> =>
  change(tend, (leases) => {
    const own = leases[tendy] ?? null;
    return [
      own === null ? leases : withLease(leases, tendy, released(own)),
      null,
    ];
  });

const leaving = async (tend: Tend, tendy: string): Promise<Answer> =>
  (await markedLeaving(tend, tendy)).kind === "written"
    ? heldAnswer(tend, tendy, "read")
    : refused("gone", CLOSED);

const ownIn = (tend: Tend, leases: Leases): Lease | null => {
  const tendy = callerTendy(tend);
  return tendy === null ? null : (leases[tendy] ?? null);
};

const toBuild = async (tend: Tend): Promise<Lease | null> => {
  const leases = await leasesIn(tend);
  const own = ownIn(tend, leases);
  const now = tend.world.clock.now();
  if (own !== null && (own.state.kind === "asked" || dueToLeave(own, now)))
    return own;
  const living = new Set<string>(
    tend.roster().entries.map((entry) => entry.id),
  );
  return (
    Object.values(leases).find(
      (one) => dueToLeave(one, now) && !living.has(one.tendy),
    ) ?? null
  );
};

const toWatch = async (tend: Tend): Promise<Lease | null> => {
  const own = ownIn(tend, await leasesIn(tend));
  return own !== null && own.state.kind === "ready" ? own : null;
};

const failedOutcome = (why: string): Outcome => ({
  kind: "failed",
  refusal: refusal("unreachable", why),
});

type Left =
  | { readonly kind: "left alone" }
  | { readonly kind: "unremoved"; readonly words: string }
  | { readonly kind: "removed"; readonly cleared: string | null };

const withProject = async <T>(
  tend: Tend,
  project: string,
  busy: T,
  act: () => Promise<T>,
): Promise<T> => {
  if (tend.folder.kind === "refused") throw new Error(tend.folder.why);
  const name = new Bun.CryptoHasher("sha256").update(project).digest("hex");
  const held = await tend.world.files.lock(
    `${tend.folder.path}/.locks/${name}`,
    project,
  );
  if (held.kind === "held") return busy;
  try {
    return await act();
  } finally {
    await held.lock.release();
  }
};

const left = (tend: Tend, tendy: string): Promise<Left> =>
  withProject<Left>(tend, projectOf(tendy), { kind: "left alone" }, () =>
    removeClaimed(tend, tendy),
  );

const removeClaimed = async (tend: Tend, tendy: string): Promise<Left> => {
  const at = tend.world.clock.now();
  const claimed = await change(tend, (leases) => {
    const now = leases[tendy] ?? null;
    const trying = now === null ? null : claimedToLeave(now, at);
    return [
      trying === null ? leases : withLease(leases, tendy, trying),
      trying,
    ];
  });
  if (claimed.kind !== "written" || claimed.value === null)
    return { kind: "left alone" };
  const own = claimed.value;
  try {
    await remove(driverOf(tend), own.workdir, projectOf(tendy));
  } catch (error) {
    const why = wordsOf(error);
    const failedAt = tend.world.clock.now();
    const failed = await change(tend, (leases) => {
      const now = leases[tendy] ?? null;
      const next = now === null ? null : unremoved(now, failedAt, why);
      return [
        next === null ? leases : withLease(leases, tendy, next.lease),
        next,
      ];
    });
    return {
      kind: "unremoved",
      words:
        failed.kind === "written" && failed.value !== null
          ? failed.value.words
          : `could not be removed: ${why}`,
    };
  }
  const dropped = await change(tend, (leases) => {
    const now = leases[tendy] ?? null;
    if (now === null || now.state.kind === "leaving")
      return [withLease(leases, tendy, null), true];
    return [
      withLease(leases, tendy, { ...now, built: null, block: null }),
      false,
    ];
  });
  return {
    kind: "removed",
    cleared:
      dropped.kind === "written" && dropped.value
        ? await blockCleared(tend, own.envFile)
        : null,
  };
};

const removed = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  const gone = await left(tend, seen.tendy);
  if (gone.kind === "unremoved")
    return failedOutcome(
      `${seen.tendy === callerTendy(tend) ? "your database" : `the database ${seen.tendy} left behind`} ${gone.words}`,
    );
  return gone.kind === "removed" && gone.cleared !== null
    ? failedOutcome(gone.cleared)
    : SETTLED;
};

type Claimed = {
  readonly lease: Lease;
  readonly block: number;
  readonly built: Built;
  readonly reuse: boolean;
};

const claim =
  (tendy: string, most: number, at: number) =>
  (leases: Leases): readonly [Leases, Claimed | null] => {
    const now = leases[tendy] ?? null;
    if (now === null || now.state.kind !== "asked") return [leases, null];
    if (roomOf(leases, now, most, at).standing.kind === "waits")
      return [
        withLease(leases, tendy, {
          ...now,
          state: { ...now.state, lookedAt: at },
        }),
        null,
      ];
    const block = now.block ?? freeBlock(leases, tendy, []);
    if (block === null) return [leases, null];
    const built: Built =
      now.built !== null && sameBuild(now.built, now)
        ? now.built
        : {
            admission: null,
            apiSeed: null,
            login: null,
            digest: now.wanted,
            needs: now.needs,
            seeded: null,
          };
    const next: Lease = {
      ...now,
      block,
      state: { ...now.state, building: true },
    };
    return [
      withLease(leases, tendy, next),
      {
        lease: next,
        block,
        built,
        reuse: now.built !== null && sameBuild(now.built, now),
      },
    ];
  };

const moveBlock =
  (tendy: string, tried: readonly number[]) =>
  (leases: Leases): readonly [Leases, number | null] => {
    const now = leases[tendy] ?? null;
    const block = freeBlock(leases, tendy, tried);
    if (now === null || block === null) return [leases, null];
    return [withLease(leases, tendy, { ...now, block }), block];
  };

const forgetBuild = async (tend: Tend, held: Lease): Promise<void> => {
  const saved = await change(tend, (all) => {
    const own = all[held.tendy] ?? null;
    if (
      own === null ||
      own.state.kind !== "asked" ||
      own.wanted !== held.wanted ||
      own.needs !== held.needs
    )
      return [all, false];
    return [withLease(all, own.tendy, { ...own, built: null }), true];
  });
  if (saved.kind !== "written" || !saved.value) throw new Error(CLOSED);
};

const upWithin = async (
  tend: Tend,
  driver: Driver,
  held: Lease,
  block: number,
  tried: readonly number[],
  reuse: boolean,
  apiSeed: string | null,
): Promise<Up> => {
  const project = projectOf(held.tendy);
  const up = await bringUp(
    driver,
    held.workdir,
    project,
    held.needs,
    reuse
      ? { kind: "resume", forget: () => forgetBuild(tend, held) }
      : { kind: "fresh" },
    apiSeed,
  );
  if (up.kind === "up" && !belongsTo(up.connect, block))
    return {
      kind: "uncertain",
      retained: up.retained,
      why: "the database address is outside the ports reserved for this lease. No connection was given out.",
    };
  if (up.kind !== "port-taken") return up;
  if (tried.length + 1 >= PORT_TRIES)
    return {
      kind: "failed",
      why: `its ports were taken in ${PORT_TRIES} blocks in a row: ${up.why}`,
    };
  if (reuse) await forgetBuild(tend, held);
  await takeDown(driver, project);
  const moved = await change(
    tend,
    moveBlock(held.tendy, [...tried, block, ...(await heldBlocks(driver))]),
  );
  if (moved.kind !== "written" || moved.value === null)
    return {
      kind: "failed",
      why: `its ports were taken and no other block is free: ${up.why}`,
    };
  await reblock(driver.world, held.workdir, project, moved.value);
  return upWithin(
    tend,
    driver,
    held,
    moved.value,
    [...tried, block],
    false,
    apiSeed,
  );
};

const startedUp = async (
  tend: Tend,
  driver: Driver,
  claimed: Claimed,
  workspace: string | null,
): Promise<Up> => {
  const held = claimed.lease;
  const worktree = workspace ?? entryOf(tend, held.tendy)?.worktree ?? null;
  if (worktree === null)
    return {
      kind: "failed",
      why: "the worktree it is built from is no longer known on this machine",
    };
  try {
    await prepare(
      driver.world,
      worktree,
      held.workdir,
      projectOf(held.tendy),
      claimed.block,
      claimed.built.apiSeed,
    );
    return await upWithin(
      tend,
      driver,
      held,
      claimed.block,
      [],
      claimed.reuse,
      claimed.built.apiSeed,
    );
  } catch (error) {
    if (claimed.reuse)
      return { kind: "uncertain", retained: true, why: wordsOf(error) };
    return { kind: "failed", why: wordsOf(error) };
  }
};

type Settled =
  | { readonly kind: "ready"; readonly letter: string }
  | {
      readonly kind: "failed";
      readonly why: string;
      readonly cleared: string | null;
      readonly mend: Mend;
    }
  | { readonly kind: "changed" }
  | { readonly kind: "leaving" }
  | { readonly kind: "gone"; readonly cleared: string | null };

type CheckedOut = {
  readonly up: Up;
  readonly env: EnvWrite;
  readonly built: Built;
};

const writtenPath = (env: EnvWrite): string | null =>
  env.kind === "written" ? env.path : null;

type Place = { readonly cli: string; readonly machine: string };

type Failure = { readonly why: string; readonly mend: Mend };

const YOURS: Mend = { kind: "yours" };

const failureOf = (
  up: Exclude<Up, { readonly kind: "up" }>,
  place: Place,
): Failure =>
  up.kind === "missing"
    ? {
        why: missingWords(up.missing, place.cli, place.machine),
        mend: { kind: "the person's", machine: place.machine },
      }
    : { why: up.why, mend: YOURS };

const nothingStarted = (up: Up): boolean =>
  up.kind === "missing" && up.missing !== "room";

const settle =
  (
    tendy: string,
    checked: CheckedOut,
    now: number,
    downWhy: string | null,
    place: Place,
  ) =>
  (leases: Leases): readonly [Leases, Settled] => {
    const { up, built } = checked;
    const held = leases[tendy] ?? null;
    const left = downWhy === null ? null : built;
    if (held === null)
      return [leases, { kind: "gone", cleared: writtenPath(checked.env) }];
    if (held.state.kind === "leaving")
      return [
        withLease(leases, tendy, {
          ...held,
          built: up.kind === "up" ? built : left,
        }),
        { kind: "leaving" },
      ];
    if (held.state.kind !== "asked" || !sameBuild(built, held)) {
      const since = held.state.kind === "asked" ? held.state.since : now;
      return [
        withLease(leases, tendy, {
          ...held,
          built: left,
          state: {
            kind: "asked",
            building: false,
            since,
            lookedAt: now,
            toldStuck: false,
          },
        }),
        { kind: "changed" },
      ];
    }
    if (up.kind === "up")
      return [
        withLease(leases, tendy, {
          ...held,
          built,
          usedAt: now,
          touchedAt: now,
          asking: null,
          state: { kind: "ready", connect: up.connect, counted: null },
        }),
        {
          kind: "ready",
          letter: readyLetter(up.connect, checked.env, built.seeded),
        },
      ];
    const failure = failureOf(up, place);
    const why =
      downWhy === null
        ? failure.why
        : `${failure.why}; and what was started could not be taken down: ${downWhy}`;
    return [
      withLease(leases, tendy, {
        ...held,
        built: left,
        envFile: null,
        state: { kind: "failed", why, resume: false },
      }),
      { kind: "failed", why, cleared: held.envFile, mend: failure.mend },
    ];
  };

const tookDown = async (
  driver: Driver,
  held: Lease,
): Promise<string | null> => {
  try {
    await takeDown(driver, projectOf(held.tendy));
    return null;
  } catch (error) {
    return wordsOf(error);
  }
};

const stillWanted = async (tend: Tend, claimed: Claimed): Promise<boolean> => {
  const now = (await leasesIn(tend))[claimed.lease.tendy] ?? null;
  return (
    now !== null && now.state.kind === "asked" && sameBuild(claimed.built, now)
  );
};

const tell = async (tend: Tend, letter: string): Promise<Outcome> => {
  const me = callerTendy(tend);
  if (me === null) return SETTLED;
  const told = await tend.mail(me, letter);
  return told.kind === "refused"
    ? { kind: "failed", refusal: told.refusal }
    : SETTLED;
};

const takenAsItIs = (own: Lease): boolean => {
  if (own.built !== null) return sameBuild(own.built, own);
  return own.state.kind === "asked" && !own.state.building;
};

const takenDownFirst = async (
  tend: Tend,
  driver: Driver,
  own: Lease,
): Promise<Outcome | null> => {
  if (takenAsItIs(own)) return null;
  const left = await tookDown(driver, own);
  if (left !== null)
    return failedOutcome(
      `your old database could not be taken down before the new one is built, and it is tried again on the next look: ${left}`,
    );
  await change(tend, (leases) => {
    const now = leases[own.tendy] ?? null;
    return [
      now === null
        ? leases
        : withLease(leases, own.tendy, { ...now, built: null }),
      null,
    ];
  });
  return null;
};

const withEnvFile =
  (tendy: string, path: string) =>
  (leases: Leases): readonly [Leases, null] => {
    const now = leases[tendy] ?? null;
    return [
      now === null
        ? leases
        : withLease(leases, tendy, { ...now, envFile: path }),
      null,
    ];
  };

const LOGIN_ATTEMPTS = 3;

const checkedOut = async (
  tend: Tend,
  driver: Driver,
  claimed: Claimed,
  recipe: Recipe,
  raw: Connect,
  workspace: string | null,
): Promise<CheckedOut> => {
  const prior = claimed.built;
  const login = prior.login ?? prior.admission?.login ?? leaseLogin(tend.world);
  const project = projectOf(claimed.lease.tendy);
  const admission = { login, attempts: (prior.admission?.attempts ?? 0) + 1 };
  const waiting = { ...prior, admission };
  const unconfirmed = (why: string, built: Built): CheckedOut => ({
    up: { kind: "uncertain", why, retained: true },
    env: NO_ENV,
    built,
  });
  const recorded = await change(tend, (leases) => {
    const held = leases[claimed.lease.tendy] ?? null;
    if (held === null || held.state.kind !== "asked" || !sameBuild(prior, held))
      return [leases, false];
    return [withLease(leases, held.tendy, { ...held, built: waiting }), true];
  });
  if (recorded.kind !== "written" || !recorded.value)
    return unconfirmed("the lease changed before the login was checked", prior);
  const verify = () => confirmsLogin(driver, project, login).catch(() => false);
  const confirmed =
    (prior.login !== null || prior.admission !== null) && (await verify());
  if (
    !confirmed &&
    prior.login !== null &&
    !(await confirmsLegacyLogin(driver, project, login).catch(() => false))
  ) {
    return unconfirmed(
      "the local Supabase stack could not verify its lease login",
      waiting,
    );
  }
  if (
    !confirmed &&
    !(await admitLease(driver, project, login).catch(() => false))
  ) {
    return unconfirmed(
      "the local Supabase stack could not create its lease login",
      waiting,
    );
  }
  if (!confirmed && !(await verify())) {
    return unconfirmed(
      "the local Supabase stack could not verify its lease login",
      { ...waiting, login },
    );
  }
  const built = { ...prior, login, admission: null };
  const connect = { ...raw, dbUrl: leaseUrl(raw.dbUrl, login) };
  const up: Up = { kind: "up", connect, retained: claimed.reuse };
  const worktree =
    workspace ?? entryOf(tend, claimed.lease.tendy)?.worktree ?? null;
  if (worktree === null)
    return {
      up: {
        kind: "failed",
        why: "the worktree it is built from is no longer known on this machine",
      },
      env: NO_ENV,
      built,
    };
  const env = await envWritten(tend, worktree, recipe, connect);
  if (env.kind === "written")
    await change(tend, withEnvFile(claimed.lease.tendy, env.path));
  if (recipe.seed.length === 0 || built.seeded !== null)
    return { up, env, built };
  await forgetBuild(tend, claimed.lease);
  const seeded = await seed(
    driver,
    worktree,
    recipe.seed,
    envLinesOf(recipe, connect),
  );
  if (seeded.kind === "failed")
    return { up: { kind: "failed", why: seeded.why }, env, built };
  const live = await serving(driver, projectOf(claimed.lease.tendy), connect);
  if (live.kind !== "serving")
    return {
      up: { kind: "uncertain", why: live.why, retained: true },
      env,
      built: { ...built, seeded: recipe.seed },
    };
  const finished = { ...built, seeded: recipe.seed };
  if (!(await verify()))
    return unconfirmed(
      "the local Supabase stack could not verify its lease login after seeding",
      { ...finished, admission: { login, attempts: 1 } },
    );
  return { up, env, built: finished };
};

const failedTold = async (
  tend: Tend,
  why: string,
  path: string | null,
  mend: Mend,
): Promise<Outcome> =>
  tell(tend, failedLetter(why, await blockCleared(tend, path), mend));

const build = async (
  tend: Tend,
  own: Lease,
  workspace: string | null = null,
): Promise<Outcome> => {
  const driver = driverOf(tend);
  const recipe =
    workspace === null
      ? settingOf(tend, CHECKOUT, recipeDecoder)
      : EXTERNAL_CHECKOUT;
  const first = await takenDownFirst(tend, driver, own);
  if (first !== null) return first;
  const claimed = await change(
    tend,
    claim(own.tendy, settingOf(tend, MOST, whole), tend.world.clock.now()),
  );
  if (claimed.kind !== "written" || claimed.value === null) return SETTLED;
  const prior = claimed.value.built;
  const candidate =
    prior.needs === "db" || prior.apiSeed !== null
      ? claimed.value
      : {
          ...claimed.value,
          built: { ...prior, apiSeed: leaseLogin(tend.world) },
        };
  const up = await startedUp(tend, driver, candidate, workspace);
  const replaced =
    (up.kind === "up" || up.kind === "uncertain") && !up.retained;
  const actual = replaced
    ? {
        ...candidate,
        reuse: false,
        built: {
          ...candidate.built,
          admission: null,
          login: null,
          seeded: null,
        },
      }
    : candidate;
  const wanted = up.kind === "up" && (await stillWanted(tend, actual));
  const checked: CheckedOut =
    wanted && up.kind === "up"
      ? await checkedOut(tend, driver, actual, recipe, up.connect, workspace)
      : { up, env: NO_ENV, built: actual.built };
  if (checked.up.kind === "uncertain") {
    const why = checked.up.why;
    const attempts = checked.built.admission?.attempts ?? 0;
    const heldBack = await change<string | null>(tend, (leases) => {
      const held = leases[own.tendy] ?? null;
      if (held === null || held.state.kind !== "asked") return [leases, null];
      const next = { ...held, built: checked.built };
      if (attempts < LOGIN_ATTEMPTS || !sameBuild(checked.built, held))
        return [withLease(leases, own.tendy, next), null];
      const reason = `${why} after ${attempts} attempts. No connection was given out. Your stack and volume are kept. Retry with databases.lease.`;
      return [
        withLease(leases, own.tendy, {
          ...next,
          state: { kind: "failed", why: reason, resume: true },
        }),
        reason,
      ];
    });
    if (heldBack.kind !== "written") return failedOutcome(CLOSED);
    if (heldBack.value !== null) return tell(tend, heldBack.value);
    return attempts > 0 ? SETTLED : failedOutcome(why);
  }
  const stays =
    checked.up.kind === "up" && (await stillWanted(tend, claimed.value));
  const downWhy =
    stays || nothingStarted(checked.up)
      ? null
      : await tookDown(driver, claimed.value.lease);
  const after = await change(
    tend,
    settle(own.tendy, checked, tend.world.clock.now(), downWhy, {
      cli: driver.cli,
      machine: placeWordsOf(tend.machine),
    }),
  );
  if (after.kind !== "written") return SETTLED;
  if (after.value.kind === "gone") {
    await tend.world.files.remove(own.workdir);
    await blockCleared(tend, after.value.cleared);
  }
  if (after.value.kind === "ready") return tell(tend, after.value.letter);
  if (after.value.kind === "failed")
    return failedTold(
      tend,
      after.value.why,
      after.value.cleared,
      after.value.mend,
    );
  return SETTLED;
};

const work = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  const own = (await leasesIn(tend))[seen.tendy] ?? null;
  if (own === null) return SETTLED;
  if (own.state.kind === "leaving") return removed(tend, own);
  if (own.state.kind === "asked" && own.tendy === callerTendy(tend))
    return withProject<Outcome>(tend, projectOf(own.tendy), SETTLED, () =>
      build(tend, own),
    );
  return SETTLED;
};

const confirmedDown = (read: Awaited<ReturnType<typeof activity>>): boolean =>
  typeof read === "string" &&
  /no (such )?container|container .*not running/i.test(read);

const sameReady = (held: Lease | null, seen: Lease): held is Lease =>
  held !== null &&
  held.state.kind === "ready" &&
  held.built !== null &&
  seen.built !== null &&
  held.built.login === seen.built.login &&
  held.built.needs === seen.built.needs &&
  held.built.digest === seen.built.digest &&
  held.block === seen.block;

const watch = (tend: Tend, seen: Lease): Promise<Outcome> =>
  withProject<Outcome>(tend, projectOf(seen.tendy), SETTLED, () =>
    watchReady(tend, seen),
  );

const restsNow = (tend: Tend, tendy: string): boolean => {
  const entry = entryOf(tend, tendy);
  return entry === null ? leasehold.isGuest(tendy) : atRest(entry.state);
};

const watchReady = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  if (
    seen.state.kind !== "ready" ||
    !sameReady((await leasesIn(tend))[seen.tendy] ?? null, seen)
  )
    return SETTLED;
  const driver = driverOf(tend);
  const counted = seen.state.counted;
  const resting = restsNow(tend, seen.tendy);
  const read = await activity(
    driver,
    projectOf(seen.tendy),
    seen.state.connect,
  );
  const live = await serving(driver, projectOf(seen.tendy), seen.state.connect);
  if (live.kind === "unknown") return SETTLED;
  if (live.kind === "missing") {
    if (!confirmedDown(read)) return SETTLED;
    await change(tend, (leases) => {
      const held = leases[seen.tendy] ?? null;
      if (!sameReady(held, seen) || held.usedAt !== seen.usedAt)
        return [leases, null];
      return [
        withLease(leases, seen.tendy, {
          ...held,
          state: { kind: "failed", why: live.why, resume: true },
        }),
        null,
      ];
    });
    return SETTLED;
  }
  const now = tend.world.clock.now();
  const touched =
    typeof read !== "string" &&
    (read.connections > 0 ||
      (counted !== null && read.transactions !== counted));
  const used = typeof read === "string" || touched || !resting;
  const nowCounted = typeof read === "string" ? counted : read.transactions;
  const usedAt = used ? now : seen.usedAt;
  const touchedAt = touched ? now : seen.touchedAt;
  if (
    leasehold.idleAction(
      "stop",
      seen.kept,
      now - usedAt,
      settingOf(tend, IDLE, whole),
    ) === "stop"
  ) {
    const current = (await leasesIn(tend))[seen.tendy] ?? null;
    if (
      !sameReady(current, seen) ||
      current.kept ||
      current.usedAt !== seen.usedAt ||
      !restsNow(tend, seen.tendy)
    )
      return SETTLED;
    await stopKeeping(driver, seen.workdir);
    await change(tend, (leases) => {
      const held = leases[seen.tendy] ?? null;
      return [
        sameReady(held, seen)
          ? withLease(leases, seen.tendy, {
              ...held,
              state: { kind: "stopped", unusedFor: now - usedAt },
            })
          : leases,
        null,
      ];
    });
    return SETTLED;
  }
  await change(tend, (leases) => {
    const held = leases[seen.tendy] ?? null;
    if (!sameReady(held, seen) || held.state.kind !== "ready")
      return [leases, null];
    return [
      withLease(leases, seen.tendy, {
        ...held,
        usedAt: Math.max(held.usedAt, usedAt),
        touchedAt: Math.max(held.touchedAt, touchedAt),
        state: { ...held.state, counted: nowCounted },
      }),
      null,
    ];
  });
  return SETTLED;
};

const toFree = async (tend: Tend): Promise<Lease | null> => {
  const leases = await leasesIn(tend);
  const own = ownIn(tend, leases);
  const now = tend.world.clock.now();
  if (own === null || !isWaiting(own) || now - own.state.since < ASK_AFTER_MS)
    return null;
  return aheadOf(leases, own, now) === 0 &&
    roomOf(leases, own, settingOf(tend, MOST, whole), now).standing.kind ===
      "waits"
    ? own
    : null;
};

const heldByARole = (tend: Tend): boolean =>
  tend
    .startable()
    .some((one) => one.holds.some((call) => call.startsWith("databases.")));

const releasesFor = (tend: Tend, entry: RosterEntry): boolean =>
  tend
    .startable()
    .some(
      (one) =>
        one.role === entry.role &&
        one.holds.some((call) => call === "databases.releaseFor"),
    );

const gardenerIn = (tend: Tend, tendy: string): string | null => {
  const entry = entryOf(tend, tendy);
  const parent = entry === null ? null : tendyAbove(entry);
  const gardener = parent === null ? null : entryOf(tend, parent);
  return gardener !== null && releasesFor(tend, gardener) ? gardener.id : null;
};

const mailed = async (
  tend: Tend,
  to: string,
  letter: string,
): Promise<Outcome> => {
  const told = await tend.mail(to as TendyId, letter);
  return told.kind === "refused"
    ? { kind: "failed", refusal: told.refusal }
    : SETTLED;
};

const askForRoom = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  const now = tend.world.clock.now();
  const idle = settingOf(tend, IDLE, whole);
  const changed = await change(
    tend,
    decided(seen.tendy, now, idle, (tendy) => gardenerIn(tend, tendy)),
  );
  if (changed.kind !== "written" || changed.value === null) return SETTLED;
  const { step, waiter } = changed.value;
  const named = (tendy: string): string => nameIn(tend, tendy);
  if (step.kind === "ask-gardener")
    return mailed(
      tend,
      step.gardener,
      gardenerLetter(named, waiter, step.holder, now),
    );
  if (step.kind !== "ask-holder") return SETTLED;
  return mailed(
    tend,
    step.holder.tendy,
    holderLetter(
      named,
      waiter,
      step.holder,
      step.gardener,
      now,
      sparedFor(step.holder.askedTimes, idle),
    ),
  );
};

const offeredFor = async (tend: Tend): Promise<readonly Offered[]> => {
  const leases = await leasesIn(tend);
  const own = ownIn(tend, leases);
  if (own === null) return [];
  const idle = settingOf(tend, IDLE, whole);
  const named = (tendy: string): string => nameIn(tend, tendy);
  return askedOfThePerson(leases, own).map((holder) => ({
    question: personQuestion(named, own, holder),
    yes: {
      label: "Release",
      consequence: releasedWords(named, own, holder),
      call: { tool: "databases.releaseFor", input: { tendy: holder.tendy } },
    },
    no: {
      label: "Keep",
      consequence: keptWords(named, holder, sparedFor(holder.askedTimes, idle)),
      call: { tool: "databases.using", input: { tendy: holder.tendy } },
    },
  }));
};

const sameOffers = (
  one: readonly Offered[],
  other: readonly Offered[],
): boolean => JSON.stringify(one) === JSON.stringify(other);

const toOffer = async (tend: Tend): Promise<readonly Offered[] | null> => {
  const choices = await offeredFor(tend);
  return sameOffers(choices, tend.offered()) ? null : choices;
};

const offerRoom = async (
  tend: Tend,
  choices: readonly Offered[],
): Promise<Outcome> => {
  const offered = await tend.offer(choices);
  return offered.kind === "refused"
    ? { kind: "failed", refusal: offered.refusal }
    : SETTLED;
};

const toSweep = async (tend: Tend): Promise<true | null> =>
  isDue(
    watchOf(sweepsOf(await tend.store.get(SWEEPS)), tend.machine),
    tend.world.clock.now(),
  )
    ? true
    : null;

const sweep = async (tend: Tend): Promise<Outcome> => {
  const now = tend.world.clock.now();
  const machine = tend.machine;
  const won: { unnamed: Watch["unnamed"] | null } = { unnamed: null };
  const claimed = await tend.store.update(SWEEPS, (kept) => {
    const sweeps = sweepsOf(kept);
    const watch = watchOf(sweeps, machine);
    won.unnamed = isDue(watch, now) ? watch.unnamed : null;
    return sweepsJson(
      won.unnamed === null
        ? sweeps
        : withWatch(sweeps, machine, { ...watch, lookedAt: now }),
    );
  });
  if (claimed.kind !== "written" || won.unnamed === null) return SETTLED;
  const driver = driverOf(tend);
  const listed = await ourStacks(driver).catch((error: unknown) =>
    wordsOf(error),
  );
  if (typeof listed === "string")
    return failedOutcome(
      `the stacks on ${placeWordsOf(machine)} could not be listed to sweep those no lease names: ${listed}`,
    );
  const named = new Set(
    Object.values(await leasesIn(tend)).map((one) => projectOf(one.tendy)),
  );
  const seen = sighted(listed, named, won.unnamed, now);
  const swept: Swept[] = [];
  const failures: string[] = [];
  for (const project of seen.due) {
    try {
      await withProject(tend, project, undefined, async () => {
        if (
          Object.values(await leasesIn(tend)).some(
            (lease) => projectOf(lease.tendy) === project,
          )
        )
          return;
        await takeDown(driver, project);
        swept.push({
          project,
          machine,
          at: now,
          unnamedFor: now - seen.unnamed[project]!,
        });
      });
    } catch (error) {
      failures.push(`${project} could not be taken down: ${wordsOf(error)}`);
    }
  }
  await tend.store.update(SWEEPS, (kept) =>
    sweepsJson(recorded(sweepsOf(kept), machine, seen.unnamed, swept)),
  );
  return failures.length === 0 ? SETTLED : failedOutcome(failures.join("; "));
};

const sweptRow = (one: Swept): Json => ({
  id: `swept:${one.machine}:${one.project}:${one.at}`,
  title: one.project,
  end: placeWordsOf(one.machine),
  word: `taken down: no lease named it for ${durationWords(one.unnamedFor)}`,
  tone: "plain",
  address: null,
  opens: null,
  asks: null,
  press: null,
  also: null,
  group: SWEPT,
  tags: [],
  progress: null,
});

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  await markedLeaving(tend, tendy);
  const gone = await left(tend, tendy);
  if (gone.kind === "removed" && gone.cleared !== null)
    throw new Error(gone.cleared);
};

const toneOf = (held: Held): RowTone => {
  if (held.kind === "ready") return "ok";
  if (held.kind === "building" && held.waits !== null) return "waits";
  return held.kind === "failed" ? "warn" : "plain";
};

const addressOf = (held: Held): string | null => {
  if (held.kind !== "ready") return null;
  try {
    return new URL(held.connect.dbUrl).host;
  } catch {
    return null;
  }
};

const leftWords = (kept: boolean): string =>
  kept
    ? "it was not kept: the person keeps any database with Keep"
    : "it is kept as it was: the person stops keeping any database with Stop keeping";

const notOwnWords = (
  tend: Tend,
  by: string,
  tendy: string,
  kept: boolean,
): string =>
  `${nameIn(tend, by)} keeps only its own database, and ${nameIn(tend, tendy)}'s is not its own, so ${leftWords(kept)} on its row in Databases.`;

const keepingWords = (kept: boolean): ItsTendyWords => ({
  byToolkit: `A toolkit's own code keeps no database, so ${leftWords(kept)} on its row in Databases.`,
  undrawn: `A press keeps a database only as the Tendy that drew it or on the database's own row, and no Tendy drew this one, so ${leftWords(kept)} on its row in Databases.`,
});

const keep = (tend: Tend, tendy: string, kept: boolean): Promise<Answer> =>
  asItsTendy(tend, keepingWords(kept), DATABASES_TOOLKIT, (by) =>
    keptBy(tend, by, tendy, kept),
  );

const keptBy = async (
  tend: Tend,
  by: Hand,
  tendy: string,
  kept: boolean,
): Promise<Answer> => {
  if (by.kind === "tendy" && by.tendy !== tendy)
    return refused("denied", notOwnWords(tend, by.tendy, tendy, kept));
  const seen = heldInTree(tend);
  const changed = await change(tend, (leases) => {
    const own = leases[tendy] ?? null;
    return own === null || !seen(tendy)
      ? [leases, false]
      : [withLease(leases, tendy, { ...own, kept }), true];
  });
  if (changed.kind !== "written") return refused("gone", CLOSED);
  if (changed.value) return doneAll({ tendy, kept });
  const name = nameIn(tend, tendy);
  return refused(
    "invalid",
    `${name} holds no database you can see, so ${kept ? "none was kept" : "there is none to stop keeping"}`,
  );
};

const KEPT_WORDS = "kept, so it is not stopped when unused";

const keepPress = (tendy: string, kept: boolean): Json =>
  kept
    ? {
        label: "Stop keeping",
        tool: "databases.keep",
        input: { tendy, kept: false },
        open: [],
        glyph: "off",
      }
    : {
        label: "Keep",
        tool: "databases.keep",
        input: { tendy, kept: true },
        open: [],
        glyph: "on",
      };

const releaseAsked = (name: string): Json => ({
  question: `Release ${name}'s database?`,
  says: `It is stopped and removed with all its data, and nothing of it is left. ${name} is not told; it asks for a new one when it needs one.`,
});

const isHome = (tend: Tend): boolean =>
  getTendy(tend.roster(), tend.caller.garden)?.parent === null;

const heldInTree = (tend: Tend): ((tendy: string) => boolean) => {
  const roster = tend.roster();
  const garden = tend.caller.garden;
  if (isHome(tend)) return () => true;
  const tree = new Set<string>([
    garden,
    ...treeBelow(roster, garden).map((entry) => entry.id),
  ]);
  return (tendy) => tree.has(tendy);
};

const published = async (tend: Tend): Promise<Json> => {
  const leases = await leasesIn(tend);
  const most = settingOf(tend, MOST, whole);
  const inTree = heldInTree(tend);
  const items = Object.values(leases)
    .filter((one) => inTree(one.tendy))
    .sort((left, right) => left.tendy.localeCompare(right.tendy))
    .map((one) => {
      const now = tend.world.clock.now();
      const held = heldOf(one, leases, most, now);
      const name = leasehold.isGuest(one.tendy)
        ? "MCP client " + one.tendy.slice(-6)
        : nameIn(tend, one.tendy);
      return {
        id: one.tendy,
        title: name,
        end: one.kept
          ? `${needsWords(one.needs)}; ${KEPT_WORDS}`
          : needsWords(one.needs),
        word: heldWords(held, roomLine(roomOf(leases, one, most, now), now)),
        tone: toneOf(held),
        address: addressOf(held),
        opens: leasehold.isGuest(one.tendy) ? null : one.tendy,
        asks: releaseAsked(name),
        press: {
          label: "Release",
          tool: "databases.releaseFor",
          input: { tendy: one.tendy },
          open: [],
          glyph: "trash",
        },
        also:
          held.kind === "ready" || held.kind === "stopped"
            ? keepPress(one.tendy, one.kept)
            : null,
        group: DATABASES,
        tags: [],
        progress: null,
      };
    });
  const swept = isHome(tend)
    ? sweepsOf(await tend.store.get(SWEEPS)).swept.map(sweptRow)
    : [];
  if (
    items.length === 0 &&
    (!isHome(tend) || (swept.length === 0 && !heldByARole(tend)))
  )
    return { from: DATABASES, kind: "not here" };
  return {
    from: DATABASES,
    groups: [
      { name: DATABASES, waits: false },
      ...(swept.length === 0 ? [] : [{ name: SWEPT, waits: false }]),
    ],
    items: [...items, ...swept],
  };
};

const cliRefuses: Refuses = (value) =>
  typeof value === "string" && value.trim() !== ""
    ? null
    : "the Supabase program is a name found on the PATH, such as supabase, or a path to it; it cannot be empty";

// An external client supplies its Supabase checkout, never a Tendy's seed command.
export const guests = leasehold.guestPool<Lease>({
  variants: NEEDS,
  read: leasesIn,
  inspect: (tend, owner) => heldAnswer(tend, owner, "read"),
  needs: (one) => one.needs,
  request: (tend, guest, needs) =>
    request(tend, guest.owner, needs as Needs, guest.workspace),
  idle: (tend) => settingOf(tend, IDLE, whole),
  change,
  build: (tend, one, workspace) =>
    withProject(tend, projectOf(one.tendy), SETTLED, () =>
      build(tend, one, workspace),
    ),
  watch,
  remove: removed,
});

export default defineToolkit({
  id: "databases",
  name: DATABASES,
  needs:
    "Carried by a role that works in a worktree of a repository holding a supabase/config.toml; builds nothing until Automations is on in the garden.",
  settings: [
    {
      shownOn: "page",
      id: CLI,
      label: "The Supabase program that builds each database",
      default: "supabase",
      control: { kind: "text", trims: true },
      refuses: cliRefuses,
      critical: { why: "it names the program run to build each database" },
    },
    {
      shownOn: "page",
      id: MOST,
      label:
        "The most databases running or being built at once on this machine",
      default: 8,
      control: { kind: "count", least: 1, most: BLOCKS },
      refuses: refusesNothing,
      critical: null,
    },
    {
      shownOn: "page",
      id: IDLE,
      label:
        "Stop a database, keeping its data, once it and its Tendy sit unused this long",
      default: 7_200_000,
      control: { kind: "duration", least: MINUTE },
      refuses: refusesNothing,
      critical: null,
    },
    {
      shownOn: "agent",
      id: CHECKOUT,
      label:
        "How a checkout is pointed at its database and seeded: the env file and its lines, and the seed command with what it needs",
      default: NO_RECIPE,
      control: { kind: "json" },
      refuses: recipeRefuses,
      critical: { why: "it names the command run to seed each database" },
    },
  ],
  secrets: [],
  tools: {
    lease: {
      says: "Asks Tend for a database of your own, built from the supabase/config.toml of your worktree on the machine you run on: db is the database alone, auth adds the API and sign-in, full adds realtime. It answers at once with the lease as it stands, builds the database in the background and mails you when it is ready. Where your worktree holds a supabase/config.toml, this is the only way you get a database: never start, stop or reconfigure a database stack any other way, and never connect to one you did not lease, the repository's shared one included, since other Tendies and the person work on them. You hold one database: run suites against it one at a time, and for a clean one between them give it back with databases.release and ask again, which builds it fresh and seeds it again. If it fails because the machine lacks something, ask the person with messages.ask, and never install or start that thing yourself. Asking again after your migrations, seeds or functions changed builds it again; asking again for a stopped one starts it with its data kept. Where your worktree holds no supabase/config.toml, Tend builds no database and you never add one: follow the repository's own test instructions, and ask the person with messages.ask before you start, stop or change anything another Tendy on this machine would share, such as a fixed port or a named stack.",
      input: { needs: { type: "string", enum: NEEDS } },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => lease(tend, input.needs),
    },
    held: {
      says: "Your database as it stands: none, being built (and whether it waits for room), ready with what connects to it, stopped after sitting unused, or failed with why.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: (tend) => heldAnswer(tend, callerTendy(tend), "read"),
    },
    release: {
      says: "Gives your database back: it is stopped and removed with its data, and nothing of it is left.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: release,
    },
    keep: {
      says: "Keeps your own database from the idle stop, naming yourself as the tendy: with kept true it is not stopped however long it sits unused, and with kept false it is stopped again once it sits unused for the idle limit. It is also the person's Keep and Stop keeping on any database's row.",
      input: { tendy: "string", kept: "boolean" },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => keep(tend, input.tendy, input.kept),
    },
    using: {
      says: "Says a database is still in use when you are asked whether it can be given back, naming the Tendy that holds it: yourself, or a Tendy in your garden when you are its Gardener. It is not asked again for a while, longer each time it is asked. Say it only when the work still needs that database; when the work is done, give it back instead.",
      input: { tendy: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => using(tend, input.tendy),
    },
    releaseFor: {
      says: "Gives back the database of the Tendy it names, as that Tendy's own release would, and tells it nothing: the person's Release press on a database's row, and the Gardener's answer when it is asked whether a Tendy in its garden still needs its database. Refused to anyone else.",
      input: { tendy: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => releaseFor(tend, input.tendy),
    },
  },
  listens: [
    { id: "build", every: BUILD_LOOK_MS, when: toBuild, then: work },
    { id: "take-back", every: IDLE_LOOK_MS, when: toWatch, then: watch },
    { id: "ask-for-room", every: IDLE_LOOK_MS, when: toFree, then: askForRoom },
    { id: "offer-room", every: IDLE_LOOK_MS, when: toOffer, then: offerRoom },
    { id: "sweep", every: SWEEP_LOOK_MS, when: toSweep, then: sweep },
  ],
  words: {},
  publishes: {
    leases: { shape: "list", every: MINUTE, params: [], read: published },
  },
  base: false,
  supervises: null,
  skills: [
    {
      name: "databases",
      description:
        "Read this before a test, a seed or a run that needs a database.",
      body: "When a test, a seed or a run needs a database, read what `databases.lease` says first, and do as it says.",
    },
  ],
  components: {},
  results: [],
  ended,
});
