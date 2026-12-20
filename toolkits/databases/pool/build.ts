import { claimBuild } from "./context";
import { claimedBuild } from "./startup";
import { BLOCKS } from "../supabase";
import {
  placeWordsOf,
  thrownWords as wordsOf,
  whole,
  type Outcome,
  type Tend,
} from "tend";

import { recipeDecoder } from "../checkout";
import {
  dueToLeave,
  failedLetter,
  missingWords,
  readyLetter,
  sameBuild,
  withLease,
  type EnvWrite,
  type Lease,
  type Leases,
  type Mend,
} from "../lease";
import {
  leaseLogin,
  projectOf,
  takeDown,
  type Driver,
  type Up,
} from "../supabase";

import {
  MOST,
  CHECKOUT,
  SETTLED,
  CLOSED,
  leasesIn,
  change,
  settingOf,
  driverOf,
  callerTendy,
  ownIn,
  failedOutcome,
  withProject,
} from "./context";
import { EXTERNAL_CHECKOUT, NO_ENV, blockCleared } from "./workspace";
import { removed } from "./remove";
import { type Claimed, claim, startedUp } from "./startup";
import { type CheckedOut, checkedOut, LOGIN_ATTEMPTS } from "./admission";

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

const failedTold = async (
  tend: Tend,
  why: string,
  path: string | null,
  mend: Mend,
): Promise<Outcome> =>
  tell(tend, failedLetter(why, await blockCleared(tend, path), mend));

export const build = async (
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
  const limit = settingOf(tend, MOST, whole);
  const reserve = async () => {
    if (tend.store.pool) {
      const row = (await claimBuild(tend, own.tendy, limit, BLOCKS, true))?.[
        own.tendy
      ];
      return row && row.block !== null ? claimedBuild(row, row.block) : null;
    }
    const local = await change(
      tend,
      claim(own.tendy, limit, tend.world.clock.now()),
    );
    return local.kind === "written" ? local.value : null;
  };
  const reservation = await reserve();
  if (!reservation) return SETTLED;
  const prior = reservation.built;
  const candidate =
    prior.needs === "db" || prior.apiSeed !== null
      ? reservation
      : {
          ...reservation,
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
    checked.up.kind === "up" && (await stillWanted(tend, reservation));
  const downWhy =
    stays || nothingStarted(checked.up)
      ? null
      : await tookDown(driver, reservation.lease);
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

export const work = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  const own = (await leasesIn(tend))[seen.tendy] ?? null;
  if (own === null) return SETTLED;
  if (own.state.kind === "leaving") return removed(tend, own);
  if (own.state.kind === "asked" && own.tendy === callerTendy(tend))
    return withProject<Outcome>(tend, projectOf(own.tendy), SETTLED, () =>
      build(tend, own),
    );
  return SETTLED;
};

export const toBuild = async (tend: Tend): Promise<Lease | null> => {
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
