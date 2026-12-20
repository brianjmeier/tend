import type { At } from "../../../../packages/protocol/src/index";
import type { ModelRefusal } from "../../../../packages/programs/src/index";
import type { Random } from "../../../../packages/world/src/index";
import { stampOf } from "./ledger";

export const RETRIES_PER_TURN = 4;
export const JITTER_MS = 2 * 60_000;

const OVERLOAD_FIRST_MS = 15_000;
const SERVER_ERROR_FIRST_MS = 60_000;
const RATE_LIMIT_HOLD_MS = 5 * 60_000;

export type Retry =
  | { readonly kind: "at"; readonly at: At }
  | { readonly kind: "never"; readonly why: string };

export type RetryRecord = {
  readonly at: At;
  readonly refusal: ModelRefusal;
  readonly retried: number;
  readonly decision: Retry;
};

export const jitterOf = (random: Random): number => {
  const drawn = new Uint8Array(4);
  random.fill(drawn);
  return new DataView(drawn.buffer).getUint32(0, true) % JITTER_MS;
};

const never = (why: string): Retry => ({ kind: "never", why });

export const retryOf = (
  refusal: ModelRefusal,
  retried: number,
  now: At,
  jitterMs: number,
): Retry => {
  if (retried >= RETRIES_PER_TURN)
    return never(`it was asked again ${RETRIES_PER_TURN} times this turn`);
  const nowMs = Date.parse(now);
  const doubled = (firstMs: number): Retry => ({
    kind: "at",
    at: stampOf(nowMs + firstMs * 2 ** retried),
  });
  const afterReset = (resetMs: number): Retry => ({
    kind: "at",
    at: stampOf(Math.max(resetMs, nowMs) + jitterMs),
  });
  if (refusal.kind === "overloaded") return doubled(OVERLOAD_FIRST_MS);
  if (refusal.kind === "server-error") return doubled(SERVER_ERROR_FIRST_MS);
  if (refusal.kind === "spent" && refusal.resets !== null)
    return afterReset(Date.parse(refusal.resets));
  if (refusal.kind === "rate-limited")
    return afterReset(
      refusal.resets === null
        ? nowMs + RATE_LIMIT_HOLD_MS
        : Date.parse(refusal.resets),
    );
  if (refusal.kind === "spent")
    return never(
      "the provider named no reset, so its fallback map decides where it goes",
    );
  if (refusal.kind === "spend-limit")
    return never("a credit or spend limit never frees by itself");
  if (refusal.kind === "signed-out") return never("it needs a sign-in");
  return never("the model refused the request, so its Models map decides");
};
