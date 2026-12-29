export const LIMIT_KINDS = ["five-hour", "weekly", "budget", "usage"] as const;

export type LimitKind = (typeof LIMIT_KINDS)[number];

const LIMIT_PATTERNS: readonly (readonly [RegExp, LimitKind])[] = [
  [/(?<![0-9a-z])(?:5|five)[- _]?hours?(?![0-9a-z])/i, "five-hour"],
  [/(?<![0-9a-z])(?:weekly|(?:7|seven)[- _]?days?)(?![0-9a-z])/i, "weekly"],
  [/(?<![0-9a-z])budget(?![0-9a-z])/i, "budget"],
];

export const limitOf = (window: string): LimitKind =>
  LIMIT_PATTERNS.find(([pattern]) => pattern.test(window))?.[1] ?? "usage";

export const LIMITS_REPORTED = {
  "claude-code": ["five-hour", "weekly", "usage"],
  pi: ["budget", "usage"],
  opencode: [],
  antigravity: ["usage"],
} as const satisfies Readonly<Record<string, readonly LimitKind[]>>;

export const limitsReportedBy = (kind: string): readonly LimitKind[] =>
  Object.hasOwn(LIMITS_REPORTED, kind)
    ? LIMITS_REPORTED[kind as keyof typeof LIMITS_REPORTED]
    : [];

export const LIMIT_WORDS: Readonly<Record<LimitKind, string>> = {
  "five-hour": "5h limit",
  weekly: "weekly limit",
  budget: "budget",
  usage: "limit",
};

export const limitLabel = (kind: LimitKind): string =>
  `${LIMIT_WORDS[kind].charAt(0).toUpperCase()}${LIMIT_WORDS[kind].slice(1)}`;
