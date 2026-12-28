import {
  isModelBanned,
  matchModelOffer,
  modelOfTarget,
  sameTarget,
  targetOf,
  type FallbackPool,
  type LadderName,
  type MapApplies,
  type ModelBan,
  type ModelOffer,
  type ModelStep,
  type PoolAccount,
  type ProgramName,
  type RoleId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  sameRoute,
  type Credential,
  type Route,
} from "../../../../packages/programs/src/index";
import {
  accountOf,
  freeAt,
  isFree,
  sameAccount,
  type Account,
  type Free,
  type Ledger,
} from "./ledger";
import {
  fencedBy,
  type BanOn,
  type Decision,
  type Fence,
  type RoutingEvent,
  type Standing,
  type Wanted,
  type Why,
} from "./routing";

export type Pool = FallbackPool<Credential>;

export type PoolAccountLive = {
  readonly account: Account;
  readonly usable: boolean;
  readonly offers: readonly ModelOffer[];
};

export type PoolWalk = {
  readonly name: LadderName | null;
  readonly accounts: readonly PoolAccountLive[];
  readonly models: readonly ModelStep[];
  readonly pinnedModel: ModelStep | null;
  readonly ban: BanOn;
  readonly fence: Fence;
};

/** Judges a route by the bans that reach the set of model defaults it is taken from. */
export const banIn =
  (
    bans: readonly ModelBan<Credential>[],
    set: LadderName | null,
    offers: (program: ProgramName) => readonly ModelOffer[],
  ): BanOn =>
  ({ program, credential, model }) =>
    bans.length === 0
      ? null
      : isModelBanned(bans, model, offers(program), {
          pool: set,
          program,
          credential,
        });

type Want =
  | { readonly kind: "pinned"; readonly step: ModelStep }
  | { readonly kind: "list"; readonly at: number; readonly locked: boolean };

const STAY: Decision = { kind: "stay" };

const DEFAULT_STEP: ModelStep = { target: { kind: "default" }, effort: null };

const earliest = (ends: readonly Free[]): Free | null =>
  ends.reduce<Free | null>(
    (first, end) =>
      first === null || Date.parse(end.at) < Date.parse(first.at) ? end : first,
    null,
  );

const appliesToRole = (applies: MapApplies, role: RoleId): boolean =>
  applies.kind === "roles" && applies.roles.includes(role);

const appliesToEverything = (applies: MapApplies): boolean =>
  applies.kind === "everything";

const appliesToGarden = (applies: MapApplies, garden: TendyId): boolean =>
  applies.kind === "gardens" && applies.gardens.includes(garden);

const nearestPool = (
  pools: readonly Pool[],
  around: readonly TendyId[],
  fits: (pool: Pool) => boolean,
): Pool | null =>
  around.flatMap((garden) =>
    pools.filter((pool) => appliesToGarden(pool.applies, garden) && fits(pool)),
  )[0] ?? null;

export const poolCrossesFence = (pool: Pool, fence: Fence): boolean =>
  pool.accounts.some(
    (step) =>
      fencedBy(fence, {
        program: step.program,
        credential: step.credential,
        model: null,
        effort: null,
      }) !== null,
  );

export type ServingPools = {
  readonly accounts: Pool | null;
  readonly models: Pool | null;
};

export const servingPoolsOf = (
  pools: readonly Pool[],
  role: RoleId,
  around: readonly TendyId[],
  fence: Fence,
): ServingPools => {
  const withAccounts = pools.filter((pool) => pool.accounts.length > 0);
  const withModels = pools.filter((pool) => pool.models.length > 0);
  const uncrossed = (pool: Pool): boolean => !poolCrossesFence(pool, fence);
  return {
    accounts:
      withAccounts.find((pool) => appliesToRole(pool.applies, role)) ??
      nearestPool(withAccounts, around, uncrossed) ??
      withAccounts.find(
        (pool) => appliesToEverything(pool.applies) && uncrossed(pool),
      ) ??
      null,
    models:
      withModels.find((pool) => appliesToRole(pool.applies, role)) ??
      nearestPool(withModels, around, () => true) ??
      withModels.find((pool) => appliesToEverything(pool.applies)) ??
      null,
  };
};

type PoolPart = "accounts" | "models";

type PartOfPool = {
  readonly name: Pool["name"];
  readonly applies: MapApplies;
  readonly steps: Pool[PoolPart];
};

export type Touched = {
  readonly role: RoleId;
  readonly through: "named" | "general";
};

const partsOf = (pools: readonly Pool[], part: PoolPart) =>
  pools.flatMap((pool): readonly PartOfPool[] =>
    pool[part].length === 0
      ? []
      : [{ name: pool.name, applies: pool.applies, steps: pool[part] }],
  );

const reachedIn = (
  parts: readonly PartOfPool[],
  one: PartOfPool,
  role: RoleId,
): Touched["through"] | null => {
  if (appliesToRole(one.applies, role)) return "named";
  if (one.applies.kind === "roles") return null;
  return parts.some((other) => appliesToRole(other.applies, role))
    ? null
    : "general";
};

export const rolesTouched = (
  was: readonly Pool[],
  now: readonly Pool[],
  roles: readonly RoleId[],
): readonly Touched[] => {
  const named = [...was, ...now].flatMap((pool) =>
    pool.applies.kind === "roles" ? pool.applies.roles : [],
  );
  const changes = (["accounts", "models"] as const).flatMap((part) => {
    const before = partsOf(was, part);
    const after = partsOf(now, part);
    const changedIn = (
      parts: readonly PartOfPool[],
      other: readonly PartOfPool[],
    ) =>
      parts
        .filter(
          (one) =>
            !other.some((two) => JSON.stringify(two) === JSON.stringify(one)),
        )
        .map((one) => ({ parts, one }));
    return [...changedIn(before, after), ...changedIn(after, before)];
  });
  return [...new Set([...roles, ...named])].flatMap((role) => {
    const reached = changes
      .map(({ parts, one }) => reachedIn(parts, one, role))
      .filter((one) => one !== null);
    if (reached.length === 0) return [];
    return [{ role, through: reached.includes("named") ? "named" : "general" }];
  });
};

export const poolAccountOf = (step: PoolAccount<Credential>): Account => ({
  program: step.program,
  credential: step.credential,
});

const resolveStepOn = (
  walk: PoolWalk,
  one: PoolAccountLive,
  step: ModelStep,
): Route | null => {
  if (!one.usable) return null;
  if (one.offers.length > 0) {
    const allowedOffers = one.offers.filter((offer) => {
      const route = { ...one.account, model: offer.id, effort: step.effort };
      return walk.ban(route) === null && fencedBy(walk.fence, route) === null;
    });
    if (allowedOffers.length === 0) return null;
    if (step.target.kind === "default") {
      // A default launch sends no model id. Check the program's actual
      // preference before the id is lost, even if another offer is allowed.
      const preferred = one.offers.find((offer) => offer.preferred);
      if (preferred && !allowedOffers.includes(preferred)) return null;
    }
    const matched = matchModelOffer(step.target, step.effort, allowedOffers);
    if (matched === null) return null;
    const route: Route = {
      program: one.account.program,
      credential: one.account.credential,
      model: matched.model,
      effort: matched.effort,
    };
    return fencedBy(walk.fence, route) === null ? route : null;
  }
  const route: Route = {
    program: one.account.program,
    credential: one.account.credential,
    model: modelOfTarget(step.target),
    effort: step.effort,
  };
  return walk.ban(route) === null && fencedBy(walk.fence, route) === null
    ? route
    : null;
};

/** Every route a list may come to run: each of its models, on each of its accounts that runs it. */
export const routesOn = (walk: PoolWalk): readonly Route[] =>
  (walk.models.length === 0 ? [DEFAULT_STEP] : walk.models).flatMap((step) =>
    walk.accounts.flatMap((one) => resolveStepOn(walk, one, step) ?? []),
  );

const wantOf = (walk: PoolWalk, wanted: Wanted | null): Want | null => {
  if (wanted !== null && wanted.locked && wanted.map === walk.name) {
    const kept = walk.models.findIndex(
      (step) =>
        sameTarget(step.target, wanted.target) && step.effort === wanted.effort,
    );
    if (kept >= 0) return { kind: "list", at: kept, locked: true };
  }
  if (walk.pinnedModel !== null)
    return { kind: "pinned", step: walk.pinnedModel };
  if (wanted !== null && wanted.map === walk.name) {
    const kept = walk.models.findIndex(
      (step) =>
        sameTarget(step.target, wanted.target) && step.effort === wanted.effort,
    );
    if (kept >= 0) return { kind: "list", at: kept, locked: wanted.locked };
  }
  return walk.models.length === 0
    ? null
    : { kind: "list", at: 0, locked: false };
};

const wantedOf = (walk: PoolWalk, want: Want | null): Wanted | null => {
  if (want === null || walk.name === null) return null;
  if (want.kind === "pinned") return null;
  const step = walk.models[want.at];
  return step === undefined
    ? null
    : {
        map: walk.name,
        target: step.target,
        effort: step.effort,
        locked: want.locked,
      };
};

const triedSteps = (
  walk: PoolWalk,
  want: Want | null,
): readonly ModelStep[] => {
  if (want === null) return [DEFAULT_STEP];
  if (want.kind === "pinned") return [want.step];
  if (want.locked) return walk.models.slice(want.at);
  const first = walk.models[want.at];
  if (first === undefined) return [DEFAULT_STEP];
  return [first, ...walk.models.filter((_, at) => at !== want.at)];
};

// A limit belongs to an account. Keep its best compatible model, then
// exhaust every account for that model before considering the next one.
const ordered = (walk: PoolWalk, want: Want | null): readonly Route[] => {
  const routes: Route[] = [];
  const placed = new Set<PoolAccountLive>();
  for (const step of triedSteps(walk, want)) {
    for (const one of walk.accounts) {
      if (placed.has(one)) continue;
      const route = resolveStepOn(walk, one, step);
      if (route !== null) {
        placed.add(one);
        routes.push(route);
      }
    }
  }
  return routes;
};

export const orderOnPool = (
  walk: PoolWalk,
  wanted: Wanted | null,
): readonly Route[] => ordered(walk, wantOf(walk, wanted));

const runningAt = (walk: PoolWalk, route: Route): number | null => {
  const target = targetOf(route.model);
  const exact = walk.models.findIndex(
    (step) => sameTarget(step.target, target) && step.effort === route.effort,
  );
  if (exact >= 0) return exact;
  // An alias or a translated effort may differ from the running route.
  // Resolve against this account before guessing from the requested step.
  const here = walk.accounts.find((one) =>
    sameAccount(one.account, accountOf(route)),
  );
  if (here) {
    const matched = walk.models.findIndex((step) => {
      const candidate = resolveStepOn(walk, here, step);
      return candidate !== null && sameRoute(candidate, route);
    });
    if (matched >= 0) return matched;
  }
  const near = walk.models.findIndex((step) => sameTarget(step.target, target));
  return near >= 0 ? near : null;
};

const nextAfterBlock = (
  walk: PoolWalk,
  current: Route,
  want: Want | null,
): Want | null => {
  if (walk.models.length === 0) return null;
  const at = runningAt(walk, current);
  if (at !== null)
    return at + 1 < walk.models.length
      ? { kind: "list", at: at + 1, locked: true }
      : null;
  if (want !== null && want.kind === "list")
    return want.at + 1 < walk.models.length
      ? { kind: "list", at: want.at + 1, locked: true }
      : null;
  return { kind: "list", at: 0, locked: true };
};

export const decideOnPool = (
  standing: Standing,
  event: RoutingEvent,
  walk: PoolWalk,
  ledger: Ledger,
): Decision => {
  const current = standing.route;
  const here = accountOf(current);
  const want = wantOf(walk, standing.wanted);
  const freed = (route: Route): boolean => isFree(ledger, accountOf(route));
  const isHere = (route: Route): boolean => sameAccount(accountOf(route), here);
  const routes = ordered(walk, want);
  const mine = routes.findIndex(isHere);
  const others = routes.filter((route) => !isHere(route));
  const spentEnds = [...routes, current]
    .filter((route) => !freed(route))
    .map((route) => freeAt(ledger, accountOf(route)))
    .filter((end) => end !== null);
  const hold: Decision = { kind: "hold", until: earliest(spentEnds) };
  const move = (to: Route, why: Why, wanting: Want | null): Decision => ({
    kind: "move",
    to,
    wanted: wantedOf(walk, wanting),
    why,
  });

  if (event.kind === "warned") return STAY;

  if (event.kind === "refused") {
    const why: Why = { kind: "left", refusal: event.refusal };
    if (event.refusal.kind === "content-refused") {
      const below = nextAfterBlock(walk, current, want);
      if (below !== null) {
        const onward = ordered(walk, below).find(
          (route) => freed(route) && !sameRoute(route, current),
        );
        if (onward !== undefined) return move(onward, why, below);
      }
      return { kind: "hold", until: null };
    }
    const other = others.find(freed) ?? null;
    if (other !== null) return move(other, why, want);
    return freed(current) ? STAY : hold;
  }

  // A pick may have waited on a limit. When it frees, even the same
  // account may need a different model or effort before work resumes.
  if (event.kind === "pinned" || event.kind === "wake") {
    const best = routes.find(freed);
    if (!best) return hold;
    return sameRoute(best, current)
      ? STAY
      : move(
          best,
          { kind: event.kind === "pinned" ? "pinned" : "freed" },
          want,
        );
  }

  const best = routes.find(freed) ?? null;
  if (mine < 0)
    return best !== null && !standing.startedHere
      ? move(best, { kind: "freed" }, want)
      : STAY;
  const back = routes.slice(0, mine).find(freed) ?? null;
  return back === null ? STAY : move(back, { kind: "freed" }, want);
};
