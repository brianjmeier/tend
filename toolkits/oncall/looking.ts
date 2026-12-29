import {
  getTendy,
  treeBelow,
  type RosterEntry,
  type Tend,
  type TendyId,
  type WorkState,
} from "tend";

export const REST_MS = 60_000;

export const BACKGROUND_WORK = "its background work";

const isAtWork = (state: WorkState): boolean => {
  switch (state.kind) {
    case "working":
      return true;
    case "waits":
      return state.forStep === BACKGROUND_WORK;
    case "idle":
    case "missed":
    case "waitingOnYou":
    case "held":
    case "stoppedByDaemon":
    case "moving":
    case "chooses":
      return false;
  }
};

type Looker = {
  readonly tendy: string | null;
  readonly restsSince: number | null;
};

export const entryOf = (tend: Tend, one: Looker): RosterEntry | null =>
  one.tendy === null ? null : getTendy(tend.roster(), one.tendy as TendyId);

export const restsSinceNow = (
  tend: Tend,
  one: Looker,
  now: number,
): number | null => {
  const entry = entryOf(tend, one);
  return entry !== null &&
    [entry, ...treeBelow(tend.roster(), entry.id)].some(
      (each) => isAtWork(each.state) === true,
    )
    ? null
    : (one.restsSince ?? now);
};

export const isLooking = (tend: Tend, one: Looker, now: number): boolean =>
  entryOf(tend, one) !== null &&
  (one.restsSince === null || now - one.restsSince < REST_MS);

export const isUnfinished = (tend: Tend, one: Looker): boolean => {
  const owing = entryOf(tend, one)?.owing;
  return owing === "open" || owing === "reminded";
};
