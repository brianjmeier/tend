import { message, type MessageOf } from "./message";
import { at, nullable, real, text, union, whole, type At } from "./decode";
import { LIMIT_WORDS, limitOf } from "./fallback-maps";
import { limitThen, untilWords, type LimitThen } from "./landing";

export type Gauge = MessageOf<typeof gauge>;
export const gauge = message({
  used: nullable(whole),
  size: nullable(whole),
  percent: whole,
});

export type Fact = MessageOf<typeof fact>;
export const fact = message({
  id: text,
  label: text,
  value: text,
  gauge: nullable(gauge),
});

export const MODEL_FACT = "model";

export const CONTEXT_FACT = "context";

export const ranModelOf = (facts: readonly Fact[]): string | null =>
  facts.find((one) => one.id === MODEL_FACT)?.value ?? null;

const scaled = (size: number): number =>
  size >= 100 ? Math.round(size) : Number(size.toFixed(1));

export const tokensOf = (count: number): string => {
  if (count < 1000) return String(count);
  const thousands = scaled(count / 1000);
  return thousands < 1000 ? `${thousands}k` : `${scaled(count / 1_000_000)}M`;
};

export type LimitShown = {
  readonly kind: "spent";
  readonly account: string;
  readonly limit: string;
  readonly frees: At | null;
  readonly reason: string | null;
  readonly then: LimitThen;
};

export const limitShown = union<LimitShown>({
  spent: {
    account: text,
    limit: text,
    frees: nullable(at),
    reason: nullable(text),
    then: limitThen,
  },
});

export type UsageReading = MessageOf<typeof usageReading>;
export const usageReading = message({
  window: text,
  utilization: real,
  resets: nullable(at),
});

const INDIVIDUAL_SPEND = /\bindividual spend limit\b/i;
const BUDGET = /\bbudget\b/i;

export const spendingLimit = (window: string, reason: string | null): boolean =>
  limitOf(window) === "budget" ||
  (reason !== null && (INDIVIDUAL_SPEND.test(reason) || BUDGET.test(reason)));

export const accountQuota = (window: string): boolean =>
  window === "five_hour" || window === "seven_day" || window === "weekly";

export const retryableQuota = ({
  window,
  reason,
}: {
  readonly window: string;
  readonly reason: string | null;
}): boolean => {
  if (spendingLimit(window, reason)) return false;
  if (window === "usage" && reason !== null) {
    const kind = limitOf(reason);
    return kind === "weekly" || kind === "five-hour";
  }
  return accountQuota(window);
};

const KINDS: readonly (readonly [RegExp, string])[] = [
  [INDIVIDUAL_SPEND, "individual spend limit"],
  [/\b(?:5|five)[- _]hours?\b/i, "five-hour window"],
  [/\bweekly\b|\b(?:7|seven)[- _]days?\b/i, "weekly limit"],
  [BUDGET, "budget"],
  [/\brate[- _]limit/i, "rate limit"],
];

const kindIn = (said: string): string | null =>
  KINDS.find(([pattern]) => pattern.test(said))?.[1] ?? null;

const windowWords = (window: string): string => window.replaceAll("_", "-");

export const limitKindWords = (window: string, reason: string | null): string =>
  kindIn(reason ?? "") ?? kindIn(window) ?? `${windowWords(window)} limit`;

const thenWords = (then: LimitThen, now: At, zone: string): string => {
  if (then.kind === "moved") return `, and the Tendy moved to ${then.to}`;
  if (then.until.kind === "at")
    return ` and is ${untilWords(then.until, now, zone)}`;
  if (then.until.kind === "signIn")
    return ` and waits ${untilWords(then.until, now, zone)}`;
  return `, with ${untilWords(then.until, now, zone)}`;
};

export const heldLimitWords = (
  limit: LimitShown,
  now: At,
  zone: string,
): string =>
  `${limit.account} reached its ${LIMIT_WORDS[limitOf(limit.limit)]}${thenWords(limit.then, now, zone)}.`;
