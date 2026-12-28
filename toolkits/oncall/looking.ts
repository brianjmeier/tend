import {
  getTendy,
  treeBelow,
  type RosterEntry,
  type Tend,
  type TendyId,
  type WorkState,
} from "tend";

/** How long nobody works on an incident before On-call says that nobody looks: longer than a rest between two turns. */
export const REST_MS = 60_000;

/** The daemon's words for what a Tendy waits for while a command of its own runs on. */
export const BACKGROUND_WORK = "its background work";

/** Whether a Tendy in this state is at work now. Each state is named, so that a new one does not compile until it is decided, and is no work where it reaches this unread. */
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
  /** Since when neither it nor a Tendy in its garden is at work, or null while one is. */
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

/** Whether somebody looks at an incident now. */
export const isLooking = (tend: Tend, one: Looker, now: number): boolean =>
  entryOf(tend, one) !== null &&
  (one.restsSince === null || now - one.restsSince < REST_MS);

/** Whether its Agent goes on by itself later, as when a limit that holds it is lifted. */
export const isUnfinished = (tend: Tend, one: Looker): boolean => {
  const owing = entryOf(tend, one)?.owing;
  return owing === "open" || owing === "reminded";
};
