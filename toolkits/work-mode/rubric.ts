export const MODES = ["builder", "build-and-land", "swarm"] as const;

export type WorkMode = (typeof MODES)[number];

export const SCOPES = ["small", "multi-module", "exploratory"] as const;

export type WorkScope = (typeof SCOPES)[number];

export const OVERLAPS = ["high", "low"] as const;

export type FileOverlap = (typeof OVERLAPS)[number];

export const FITS = [
  "right-mode",
  "overkill",
  "underpowered",
  "wrong-mode",
] as const;

export type RetroFit = (typeof FITS)[number];

export const RUBRIC_VERSION = "v1";

export type WorkShape = {
  readonly scope: WorkScope;
  readonly fileOverlap: FileOverlap;
  readonly needsLanding: boolean;
  readonly parallelDiscovery: boolean;
  readonly uncertainProduct: boolean;
};

export type Recommendation = {
  readonly mode: WorkMode;
  readonly ruleId: string;
  readonly rationale: string;
  readonly cautions: readonly string[];
  readonly rubricVersion: string;
};

export const shapeKey = (shape: WorkShape): string =>
  [
    shape.scope,
    `${shape.fileOverlap}-overlap`,
    shape.needsLanding ? "pr" : "local",
    shape.parallelDiscovery ? "discovery" : "linear",
    ...(shape.uncertainProduct ? ["uncertain"] : []),
  ].join(" · ");

export const recommendMode = (shape: WorkShape): Recommendation => {
  if (
    !shape.needsLanding &&
    !(shape.scope === "exploratory" && shape.parallelDiscovery)
  ) {
    return {
      mode: "builder",
      ruleId: "local-no-pr",
      rationale:
        "Local-only, throwaway, or spike work skips PR review and landing automation overhead.",
      cautions: [],
      rubricVersion: RUBRIC_VERSION,
    };
  }

  if (shape.fileOverlap === "high") {
    return {
      mode: shape.needsLanding ? "build-and-land" : "builder",
      ruleId: "high-overlap",
      rationale:
        "High file overlap across separate git worktrees causes painful rebase collisions; one worker is faster.",
      cautions: shape.parallelDiscovery
        ? [
            "Parallel discovery was flagged, but high file overlap usually hurts swarms—partition files first before overriding to swarm.",
          ]
        : [],
      rubricVersion: RUBRIC_VERSION,
    };
  }

  if (shape.uncertainProduct) {
    return {
      mode: shape.needsLanding ? "build-and-land" : "builder",
      ruleId: "uncertain-product",
      rationale:
        "Frequent human product decisions multiply wasted speculative code if fanned out across parallel peers.",
      cautions: [
        "Settle the key product call first; re-evaluate swarm once module boundaries are stable.",
      ],
      rubricVersion: RUBRIC_VERSION,
    };
  }

  if (
    (shape.scope === "multi-module" || shape.scope === "exploratory") &&
    shape.fileOverlap === "low" &&
    shape.parallelDiscovery
  ) {
    return {
      mode: "swarm",
      ruleId: "parallel-swarm",
      rationale:
        "Low file overlap plus cross-worker discovery lets peers unblock each other and share dead ends in parallel.",
      cautions: [
        "Seed 3–6 module-bounded tasks upfront (or claim task 'plan') and decide whether peers land separate PRs or one integration branch.",
      ],
      rubricVersion: RUBRIC_VERSION,
    };
  }

  if (shape.needsLanding) {
    return {
      mode: "build-and-land",
      ruleId: "scoped-pr",
      rationale:
        "Scoped PR work with predictable stages is cheapest and most reliable through Build and land.",
      cautions: [],
      rubricVersion: RUBRIC_VERSION,
    };
  }

  return {
    mode: "builder",
    ruleId: "default-builder",
    rationale:
      "Single Builder keeps coordination cost near zero for straightforward work.",
    cautions: [],
    rubricVersion: RUBRIC_VERSION,
  };
};

export type ModeStats = {
  readonly mode: WorkMode;
  readonly reviewed: number;
  readonly rightMode: number;
  readonly regrets: number;
  readonly winRatePct: number | null;
  readonly overrides: number;
  readonly overrideWins: number;
  readonly collisions: number;
  readonly medianWallMs: number | null;
};

export type DriftSignal = {
  readonly kind: "regret-cluster" | "override-win";
  readonly ruleId: string;
  readonly shapeKey: string;
  readonly summary: string;
};

export type ReviewedInput = {
  readonly seq: number;
  readonly ruleId: string;
  readonly shapeKey: string;
  readonly recommended: WorkMode;
  readonly chosen: WorkMode;
  readonly wallTimeMs: number | null;
  readonly fit: RetroFit;
  readonly betterMode: WorkMode | null;
  readonly gitCollisions: boolean;
  readonly lesson: string;
};

export type Scorecard = {
  readonly reviewedTotal: number;
  readonly reviewedSinceCalibration: number;
  readonly cadence: number;
  readonly calibrationDue: boolean;
  readonly byMode: readonly ModeStats[];
  readonly driftSignals: readonly DriftSignal[];
  readonly recentLessons: readonly string[];
};

const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
};

export const summarizeScorecard = (
  reviewed: readonly ReviewedInput[],
  lastCalibratedAtSeq: number,
  cadence: number,
): Scorecard => {
  const byMode: ModeStats[] = MODES.map((mode) => {
    const matching = reviewed.filter((run) => run.chosen === mode);
    const rightMode = matching.filter((run) => run.fit === "right-mode").length;
    const regrets = matching.length - rightMode;
    const overrides = matching.filter((run) => run.chosen !== run.recommended);
    const overrideWins = overrides.filter(
      (run) => run.fit === "right-mode",
    ).length;
    const collisions = matching.filter((run) => run.gitCollisions).length;
    const times = matching
      .map((run) => run.wallTimeMs)
      .filter((ms): ms is number => ms !== null && ms >= 0);
    return {
      mode,
      reviewed: matching.length,
      rightMode,
      regrets,
      winRatePct:
        matching.length === 0
          ? null
          : Math.round((rightMode / matching.length) * 100),
      overrides: overrides.length,
      overrideWins,
      collisions,
      medianWallMs: median(times),
    };
  });

  const since = reviewed.filter((run) => run.seq > lastCalibratedAtSeq);
  const driftSignals: DriftSignal[] = [];

  const buckets = new Map<string, ReviewedInput[]>();
  for (const run of since) {
    const key = `${run.ruleId}::${run.shapeKey}`;
    const list = buckets.get(key) ?? [];
    list.push(run);
    buckets.set(key, list);
  }

  for (const group of buckets.values()) {
    const sample = group[0]!;
    const followedRegrets = group.filter(
      (run) => run.chosen === run.recommended && run.fit !== "right-mode",
    );
    if (followedRegrets.length >= 2) {
      const preferred = followedRegrets
        .map((run) => run.betterMode)
        .find((mode): mode is WorkMode => mode !== null);
      driftSignals.push({
        kind: "regret-cluster",
        ruleId: sample.ruleId,
        shapeKey: sample.shapeKey,
        summary: `Rule "${sample.ruleId}" had ${followedRegrets.length}/${group.length} regrets on [${sample.shapeKey}]${preferred ? ` (retros preferred ${preferred})` : ""}.`,
      });
    }

    const wonOverrides = group.filter(
      (run) => run.chosen !== run.recommended && run.fit === "right-mode",
    );
    if (wonOverrides.length >= 2) {
      const chosen = wonOverrides[0]!.chosen;
      driftSignals.push({
        kind: "override-win",
        ruleId: sample.ruleId,
        shapeKey: sample.shapeKey,
        summary: `Overrides from "${sample.ruleId}" to ${chosen} succeeded ${wonOverrides.length} times on [${sample.shapeKey}]—consider updating the rubric.`,
      });
    }
  }

  const calibrationDue = since.length >= cadence || driftSignals.length > 0;
  const recentLessons = [...reviewed]
    .slice(-10)
    .reverse()
    .map((run) => `[${run.chosen} · ${run.fit}] ${run.lesson}`);

  return {
    reviewedTotal: reviewed.length,
    reviewedSinceCalibration: since.length,
    cadence,
    calibrationDue,
    byMode,
    driftSignals,
    recentLessons,
  };
};
