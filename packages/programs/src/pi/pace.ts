export const LAST_REPLY_KEY = "tend:last-reply";

export const RATED_REPLY_MIN_OUTPUT_TOKENS = 50;

export const RATED_REPLY_MIN_WINDOW_MS = 1000;

export type Reply = {
  readonly outputTokens: number;
  readonly responseStartedAt: number;
  readonly endedAt: number;
};

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const isInstant = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

const replyOf = (value: unknown): Reply | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const record = value as Readonly<Record<string, unknown>>;
  if (
    Object.keys(record).sort().join(",") !==
    "endedAt,outputTokens,responseStartedAt"
  )
    return null;
  const { outputTokens, responseStartedAt, endedAt } = record;
  if (
    !isCount(outputTokens) ||
    !isInstant(responseStartedAt) ||
    !isInstant(endedAt) ||
    endedAt < responseStartedAt
  )
    return null;
  return { outputTokens, responseStartedAt, endedAt };
};

export const rateOf = (reply: Reply): number | null => {
  const windowMs = reply.endedAt - reply.responseStartedAt;
  if (
    reply.outputTokens < RATED_REPLY_MIN_OUTPUT_TOKENS ||
    windowMs < RATED_REPLY_MIN_WINDOW_MS
  )
    return null;
  return reply.outputTokens / (windowMs / 1000);
};

export type Paced =
  | { readonly kind: "rated"; readonly rate: number | null }
  | { readonly kind: "unread" };

export const pacedBy = (said: string): Paced => {
  try {
    const reply = replyOf(JSON.parse(said));
    return reply === null
      ? { kind: "unread" }
      : { kind: "rated", rate: rateOf(reply) };
  } catch {
    return { kind: "unread" };
  }
};
