import {
  sameRoute,
  type Credential,
  type Route,
} from "../../../../../packages/programs/src/index";
import {
  accountOf,
  freeAt,
  isFree,
  sameAccount,
  type Account,
  type Free,
  type Ledger,
} from "../ledger";
import {
  fencedBy,
  type Fence,
  type Ladder,
  type RoutingEvent,
  type Standing as WalkStanding,
  type Why,
} from "../routing";
import type { KeptRefusal } from "../../../../../packages/protocol/src/index";

type Standing = Omit<WalkStanding, "wanted">;

type Decision =
  | { readonly kind: "stay" }
  | { readonly kind: "move"; readonly to: Route; readonly why: Why }
  | { readonly kind: "hold"; readonly until: Free | null };

type OnRefusal = KeptRefusal<Credential>;

type OnWarning = Ladder["onWarning"];

const refusalRoute = (onRefusal: OnRefusal, current: Route): Route | null => {
  if (onRefusal.credential === null && onRefusal.program !== current.program)
    return null;
  return {
    program: onRefusal.program,
    credential: onRefusal.credential ?? current.credential,
    model: onRefusal.model,
    effort: onRefusal.effort,
  };
};

export type LadderWalk = {
  readonly rungs: readonly Route[];
  readonly onWarning: OnWarning;
  readonly returnOnReset: boolean;
  readonly onRefusal: OnRefusal | null;
  readonly fence: Fence;
};

export const ladderWalkOf = (
  ladder: Ladder,
  fence: Fence,
  has: (account: Account) => boolean,
): LadderWalk => {
  const reachable = (onRefusal: OnRefusal): boolean =>
    onRefusal.credential === null ||
    has({ program: onRefusal.program, credential: onRefusal.credential });
  return {
    rungs: ladder.rungs.filter(
      (rung) => fencedBy(fence, rung) === null && has(accountOf(rung)),
    ),
    onWarning: ladder.onWarning,
    returnOnReset: ladder.returnOnReset,
    onRefusal:
      ladder.onRefusal !== null && reachable(ladder.onRefusal)
        ? ladder.onRefusal
        : null,
    fence,
  };
};

const STAY: Decision = { kind: "stay" };

const earliest = (ends: readonly Free[]): Free | null =>
  ends.reduce<Free | null>(
    (first, end) =>
      first === null || Date.parse(end.at) < Date.parse(first.at) ? end : first,
    null,
  );

const onRefusalRoute = (walk: LadderWalk, current: Route): boolean => {
  const onRefusal = walk.onRefusal;
  if (onRefusal === null || walk.rungs.some((rung) => sameRoute(rung, current)))
    return false;
  return walk.rungs.some((rung) => {
    const refused = refusalRoute(onRefusal, rung);
    return refused !== null && sameRoute(refused, current);
  });
};

export const decideOnLadder = (
  standing: Standing,
  event: RoutingEvent,
  walk: LadderWalk,
  ledger: Ledger,
): Decision => {
  const current = standing.route;
  const here = accountOf(current);
  const free = (route: Route): boolean => isFree(ledger, accountOf(route));
  const warnedOff = (route: Route): boolean =>
    standing.warnedOff !== null &&
    sameAccount(standing.warnedOff, accountOf(route));
  const rankOf = (route: Route): number => {
    const rank = walk.rungs.findIndex((rung) =>
      sameAccount(accountOf(rung), accountOf(route)),
    );
    return rank < 0 ? walk.rungs.length : rank;
  };
  const spentEnds = [...walk.rungs, current]
    .filter((route) => !free(route))
    .map((route) => freeAt(ledger, accountOf(route)))
    .filter((end) => end !== null);
  const hold: Decision = { kind: "hold", until: earliest(spentEnds) };
  const best =
    walk.rungs.find((rung) => free(rung) && !warnedOff(rung)) ?? null;
  const movedUp: Decision =
    best === null ? hold : { kind: "move", to: best, why: { kind: "freed" } };
  const better = best !== null && rankOf(best) < rankOf(current);
  const other =
    walk.rungs.find(
      (rung) => !sameAccount(accountOf(rung), here) && free(rung),
    ) ?? null;
  if (event.kind === "refused") {
    const refused =
      event.refusal.kind === "content-refused" && walk.onRefusal !== null
        ? refusalRoute(walk.onRefusal, current)
        : null;
    if (
      refused !== null &&
      free(refused) &&
      fencedBy(walk.fence, refused) === null
    )
      return {
        kind: "move",
        to: refused,
        why: { kind: "left", refusal: event.refusal },
      };
    if (other !== null)
      return {
        kind: "move",
        to: other,
        why: { kind: "left", refusal: event.refusal },
      };
    return free(current) ? STAY : hold;
  }
  if (event.kind === "warned")
    return walk.onWarning === "handOff" && other !== null && !warnedOff(other)
      ? { kind: "move", to: other, why: { kind: "warned" } }
      : STAY;
  if (event.kind === "pinned") {
    if (best === null) return hold;
    if (free(current) && !better) return STAY;
    return { kind: "move", to: best, why: { kind: "pinned" } };
  }
  const refusedTo = onRefusalRoute(walk, current);
  if (
    refusedTo &&
    walk.onRefusal?.back === "nextMessage" &&
    event.kind === "idle"
  )
    return best === null
      ? STAY
      : { kind: "move", to: best, why: { kind: "returned" } };
  const offLadder = rankOf(current) === walk.rungs.length;
  const climbs =
    better &&
    !standing.startedHere &&
    !refusedTo &&
    (walk.returnOnReset || offLadder);
  if (event.kind === "wake") return !free(current) || climbs ? movedUp : STAY;
  return climbs ? movedUp : STAY;
};
