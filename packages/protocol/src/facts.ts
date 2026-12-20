import {
  at,
  nullable,
  real,
  struct,
  text,
  union,
  whole,
  type At,
} from "./decode";
import { LIMIT_WORDS, limitOf } from "./fallback-maps";
import { limitThen, untilWords, type LimitThen } from "./landing";

export type Gauge = {
  readonly used: number | null;
  readonly size: number | null;
  readonly percent: number;
};

export const gauge = struct<Gauge>({
  used: nullable(whole),
  size: nullable(whole),
  percent: whole,
});

export type Fact = {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly gauge: Gauge | null;
};

export const fact = struct<Fact>({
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

export type UsageReading = {
  readonly window: string;
  readonly utilization: number;
  readonly resets: At | null;
};

export const usageReading = struct<UsageReading>({
  window: text,
  utilization: real,
  resets: nullable(at),
});

const KINDS: readonly (readonly [RegExp, string])[] = [
  [/\bindividual spend limit\b/i, "individual spend limit"],
  [/\b(?:5|five)[- _]hours?\b/i, "five-hour window"],
  [/\bweekly\b|\b(?:7|seven)[- _]days?\b/i, "weekly limit"],
  [/\bbudget\b/i, "budget"],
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
