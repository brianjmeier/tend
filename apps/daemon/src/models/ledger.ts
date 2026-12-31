import {
  accountQuota,
  programHolds,
  retryableQuota,
  SIGNED_OUT_WINDOW,
  spendingLimit,
  type AccountSpent,
  type At,
  type ProgramName,
  type Until,
} from "../../../../packages/protocol/src/index";
import {
  WindowName,
  olderReset,
  sameRoute,
  type Credential,
  type LimitAllowed,
  type ModelRefusal,
  type Route,
} from "../../../../packages/programs/src/index";
import { stampOf } from "../../../../packages/world/src/index";

export const SHORT_HOLD_MS = 5 * 60_000;
export const RESET_GRACE_MS = 10 * 60_000;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
export const FIRST_GUESS_MS = HOUR_MS;
const LONGEST_GUESS_MS = 7 * DAY_MS;

export type Account = {
  readonly program: ProgramName;
  readonly credential: Credential;
};

export type RunAccount = Account & Pick<Route, "instance">;

export const storedAccount = ({ program, credential }: Account): Account => ({
  program,
  credential,
});

export const accountOf = (route: Route): RunAccount => ({
  ...storedAccount(route),
  ...(route.instance !== undefined && { instance: route.instance }),
});

const nameOf = (credential: Credential): string | null =>
  credential.kind === "own" ? null : credential.name;

export const sameCredential = (a: Credential, b: Credential): boolean =>
  a.kind === b.kind && nameOf(a) === nameOf(b);

export const sameAccount = (a: Account, b: Account): boolean =>
  a.program === b.program && sameCredential(a.credential, b.credential);

export type Reset = {
  readonly window: WindowName;
  readonly at: string;
  readonly zone: string;
};

export type CredentialSetup = {
  readonly instance?: string;
  readonly account: Account;
  readonly resets: readonly Reset[];
  readonly api?: {
    readonly label: string;
    readonly provider: string | null;
    readonly endpoint: string;
    readonly executable: string;
  };
};

const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const isZone = (zone: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

export type ParsedReset =
  | { readonly kind: "reset"; readonly reset: Reset }
  | { readonly kind: "refused"; readonly why: string };

export const parseReset = (
  window: string,
  at: string,
  zone: string,
): ParsedReset => {
  const name = WindowName.parse(window);
  if (name.kind === "refused")
    return {
      kind: "refused",
      why: `The window ${JSON.stringify(window)} must be ${WindowName.grammar}.`,
    };
  if (!HH_MM.test(at))
    return {
      kind: "refused",
      why: `The reset time ${JSON.stringify(at)} must be HH:MM, 00:00 to 23:59.`,
    };
  if (!isZone(zone))
    return {
      kind: "refused",
      why: `${JSON.stringify(zone)} is not a time zone.`,
    };
  return { kind: "reset", reset: { window: name.id, at, zone } };
};

export type Ending = "known" | "guessed";

export type Mark = {
  readonly account: Account;
  readonly window: WindowName;
  readonly until: At | null;
  readonly end: Ending;
  readonly reason: string | null;
};

export type RetryHold = { readonly route: Route; readonly until: At };
export type Ledger = {
  readonly at: At;
  readonly marks: readonly Mark[];
  readonly retries?: readonly RetryHold[];
};

export type Free = { readonly at: At; readonly end: Ending };

export { stampOf };

const msOf = (at: At): number => Date.parse(at);

export const withMark = (
  marks: readonly Mark[],
  mark: Mark,
): readonly Mark[] => [
  ...marks.filter(
    (kept) =>
      !(sameAccount(kept.account, mark.account) && kept.window === mark.window),
  ),
  mark,
];

export const marksHolding = (
  marks: readonly Mark[],
  account: Account,
): readonly Mark[] =>
  marks.filter(
    (mark) =>
      sameAccount(mark.account, account) ||
      (mark.account.program === account.program &&
        mark.account.credential.kind === "own" &&
        programHolds(account.credential)),
  );

export const freeAt = (ledger: Ledger, account: Account): Free | null => {
  const held = marksHolding(ledger.marks, account);
  const ends = held.flatMap((mark) =>
    mark.until === null ? [] : [{ at: msOf(mark.until), end: mark.end }],
  );
  if (ends.length < held.length) return null;
  if (ledger.retries && "model" in account && "effort" in account) {
    for (const retry of ledger.retries)
      if (sameRoute(retry.route, account as Route))
        ends.push({ at: msOf(retry.until), end: "known" });
  }
  const last = Math.max(...ends.map((one) => one.at));
  const end: Ending = ends.some(
    (one) => one.at === last && one.end === "guessed",
  )
    ? "guessed"
    : "known";
  return { at: stampOf(Math.max(msOf(ledger.at), last)), end };
};

export const untilOf = (
  free: Free | null,
  signedOut: boolean,
  account: string,
): Until => {
  if (free !== null && free.end === "known") return { kind: "at", at: free.at };
  return signedOut ? { kind: "signIn", account } : { kind: "checking" };
};

export const isFree = (ledger: Ledger, account: Account): boolean => {
  const free = freeAt(ledger, account);
  return free !== null && msOf(free.at) <= msOf(ledger.at);
};

const wallIn = (zone: string): ((instant: number) => number) => {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  return (instant) => {
    const parts = Object.fromEntries(
      format
        .formatToParts(instant)
        .map((part) => [part.type, Number(part.value)]),
    );
    return Date.UTC(
      parts.year!,
      parts.month! - 1,
      parts.day!,
      parts.hour!,
      parts.minute!,
      parts.second!,
    );
  };
};

const declaredEnd = (
  window: WindowName,
  now: number,
  resets: readonly Reset[],
): number | null => {
  const rule = resets.find((reset) => reset.window === window);
  if (rule === undefined) return null;
  const [, hour = "0", minute = "0"] = HH_MM.exec(rule.at) ?? [];
  const wall = wallIn(rule.zone);
  const instantOf = (local: number): number => {
    const guess = local - (wall(local) - local);
    return local - (wall(guess) - guess);
  };
  const resetOn = (dayStart: number): number =>
    instantOf(dayStart + Number(hour) * HOUR_MS + Number(minute) * MINUTE_MS);
  const dayOf = (instant: number): number =>
    Math.floor(wall(instant) / DAY_MS) * DAY_MS;
  const today = resetOn(dayOf(now));
  const last = today <= now ? today : resetOn(dayOf(now) - DAY_MS);
  if (now - last < RESET_GRACE_MS) return now + SHORT_HOLD_MS;
  return resetOn(dayOf(last) + DAY_MS);
};

export const SIGNED_OUT = WindowName.spelled(SIGNED_OUT_WINDOW);
const RATE_LIMITED = WindowName.spelled("rate_limited");
const SPEND_LIMIT = WindowName.spelled("spend_limit");

export const budgetWindow = (refusal: ModelRefusal): WindowName | null =>
  refusal.kind === "spent"
    ? refusal.window
    : refusal.kind === "spend-limit"
      ? SPEND_LIMIT
      : null;

export type Evidence =
  | "signedIn"
  | "answered"
  | LimitAllowed
  | { readonly kind: "retry"; readonly spent: AccountSpent };

export const endedBy =
  (evidence: Evidence, account: Account) =>
  (mark: Mark): boolean => {
    if (!sameAccount(mark.account, account)) return false;
    if (evidence === "signedIn") return mark.window === SIGNED_OUT;
    if (typeof evidence === "object" && evidence.kind === "retry") {
      const { spent } = evidence;
      return (
        retryableQuota(mark) &&
        mark.window === spent.window &&
        (mark.end === "guessed" ? null : mark.until) === spent.until &&
        mark.reason === spent.reason
      );
    }
    if (mark.until === null || spendingLimit(mark.window, mark.reason))
      return false;
    if (evidence === "answered")
      return (
        (mark.end === "guessed" && mark.window === "usage") ||
        accountQuota(mark.window) ||
        mark.window === RATE_LIMITED
      );
    return (
      evidence.window === mark.window &&
      (mark.end === "guessed" || !olderReset(evidence.resets, mark.until))
    );
  };

export const guessAfter = (
  previous: Mark | null,
  last: number,
  now: At,
): number => {
  const recent =
    previous !== null &&
    previous.end === "guessed" &&
    previous.until !== null &&
    msOf(now) - msOf(previous.until) < last;
  return recent ? Math.min(2 * last, LONGEST_GUESS_MS) : FIRST_GUESS_MS;
};

export const markOf = (
  account: Account,
  refusal: ModelRefusal,
  now: At,
  resets: readonly Reset[],
  guessMs: number,
): Mark | null => {
  const nowMs = msOf(now);
  const ahead = (end: number): At =>
    stampOf(end <= nowMs ? nowMs + SHORT_HOLD_MS : end);
  const reason = refusal.kind === "spent" ? refusal.reason : null;
  const marked = (
    window: WindowName,
    until: number | null,
    end: Ending,
  ): Mark => ({
    account: storedAccount(account),
    window,
    until: until === null ? null : ahead(until),
    end,
    reason,
  });
  if (refusal.kind === "spent" && refusal.resets !== null)
    return marked(refusal.window, msOf(refusal.resets), "known");
  const window = budgetWindow(refusal);
  if (window !== null) {
    const declared = declaredEnd(window, nowMs, resets);
    return declared === null
      ? marked(window, nowMs + guessMs, "guessed")
      : marked(window, declared, "known");
  }
  if (refusal.kind === "rate-limited")
    return marked(
      RATE_LIMITED,
      refusal.resets === null ? nowMs + SHORT_HOLD_MS : msOf(refusal.resets),
      "known",
    );
  if (refusal.kind === "signed-out") return marked(SIGNED_OUT, null, "known");
  return null;
};
