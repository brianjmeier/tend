import {
  asItsTendy,
  done,
  doneAll,
  refused,
  tendyAbove,
  ToolkitId,
  whole,
  words,
  type Answer,
  type Hand,
  type ItsTendyWords,
  type Json,
  type Tend,
} from "tend";

import { recipeDecoder, seedMissingWords, seedNeedsRefusal } from "../checkout";
import { asked, heldOf, withLease, type Held, type Lease } from "../lease";
import { sparedFor } from "../room";
import {
  activity,
  belongsTo,
  confirmsLogin,
  leaseUrl,
  inspect,
  projectOf,
  serving,
  type Needs,
} from "../supabase";

import {
  MOST,
  IDLE,
  CHECKOUT,
  AUTOMATIONS,
  CLOSED,
  leasesIn,
  forOwner,
  change,
  read,
  settingOf,
  driverOf,
  entryOf,
  nameIn,
  callerTendy,
  heldInTree,
} from "./context";
import { EXTERNAL_CHECKOUT, isThere } from "./workspace";
import { confirmedDown, sameReady } from "./watch";
import { markedLeaving } from "./remove";

const NOT_A_TENDY =
  "a database is built for a Tendy, from the worktree it works in: the person and a toolkit's own hand hold none";

const AUTOMATIONS_OFF =
  "automations are off in this garden, so nothing would build a database: the Tendy heading it proposes Automations on with settings.change, so mail it if it is not you";

const NO_SAVED_LOGIN =
  "This lease has no saved login to verify the existing database. Keep it intact until you have backed up any data you need. Use databases.release only when you are ready to discard it and ask for a fresh lease.";

export const heldAnswer = async (
  tend: Tend,
  tendy: string | null,
  intent: "read" | "lease",
): Promise<Answer> => {
  const limit = settingOf(tend, MOST, whole);
  const { records: leases, waits } = await forOwner(tend, tendy, limit);
  const state: Held = heldOf(
    tendy === null ? null : (leases[tendy] ?? null),
    leases,
    limit,
    tend.world.clock.now(),
  );
  const held =
    state.kind === "building" && waits !== undefined
      ? { ...state, waits }
      : state;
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

export const lease = async (tend: Tend, needs: Needs): Promise<Answer> => {
  const tendy = callerTendy(tend);
  if (tendy === null) return refused("denied", NOT_A_TENDY);
  const automations = read(tend, AUTOMATIONS, words(["off", "on"]));
  if (automations.kind === "refused") return automations.answer;
  if (automations.value === "off") return refused("invalid", AUTOMATIONS_OFF);
  return request(tend, tendy, needs, null);
};

export const request = async (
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
  const changed = await change<Lease | "unverified" | null>(
    tend,
    (leases) => {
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
    },
    {
      name: "lease",
      owner: tendy,
      fields: { tendy, needs },
      wanted: ask.wanted,
      workdir: ask.workdir,
    },
  );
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

export const releaseFor = (tend: Tend, tendy: string): Promise<Answer> =>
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

export const using = (tend: Tend, tendy: string): Promise<Answer> =>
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
  const changed = await change(
    tend,
    (leases) => {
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
    },
    { name: "using", owner: tendy, idle },
  );
  if (changed.kind !== "written") return refused("gone", CLOSED);
  if (changed.value === null)
    return refused(
      "invalid",
      `${entry.name} holds no running database, so there is nothing to keep using`,
    );
  return doneAll({ tendy, sparedFor: changed.value });
};

export const release = async (tend: Tend): Promise<Answer> => {
  const tendy = callerTendy(tend);
  return tendy === null ? heldAnswer(tend, null, "read") : leaving(tend, tendy);
};

const leaving = async (tend: Tend, tendy: string): Promise<Answer> =>
  (await markedLeaving(tend, tendy)).kind === "written"
    ? heldAnswer(tend, tendy, "read")
    : refused("gone", CLOSED);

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

export const keep = (
  tend: Tend,
  tendy: string,
  kept: boolean,
): Promise<Answer> =>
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
  const changed = await change(
    tend,
    (leases) => {
      const own = leases[tendy] ?? null;
      return own === null || !seen(tendy)
        ? [leases, false]
        : [withLease(leases, tendy, { ...own, kept }), true];
    },
    { name: "keep", owner: tendy, kept },
  );
  if (changed.kind !== "written") return refused("gone", CLOSED);
  if (changed.value) return doneAll({ tendy, kept });
  const name = nameIn(tend, tendy);
  return refused(
    "invalid",
    `${name} holds no database you can see, so ${kept ? "none was kept" : "there is none to stop keeping"}`,
  );
};
