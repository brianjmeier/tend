import { type Tend } from "tend";

import { type Recipe } from "../checkout";
import {
  sameBuild,
  withLease,
  type Built,
  type EnvWrite,
  type Leases,
} from "../lease";
import {
  admitLease,
  confirmsLegacyLogin,
  confirmsLogin,
  leaseLogin,
  leaseUrl,
  projectOf,
  seed,
  serving,
  type Connect,
  type Driver,
  type Up,
} from "../supabase";

import { change, entryOf } from "./context";
import { NO_ENV, envLinesOf, envWritten } from "./workspace";
import { type Claimed, forgetBuild } from "./startup";

export type CheckedOut = {
  readonly up: Up;
  readonly env: EnvWrite;
  readonly built: Built;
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

export const LOGIN_ATTEMPTS = 3;

export const checkedOut = async (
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
