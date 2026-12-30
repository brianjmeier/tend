import {
  decodeWith,
  flag,
  list,
  nullable,
  real,
  struct,
  text,
  type Json,
  type TendyId,
} from "tend";

import {
  FITS,
  MODES,
  OVERLAPS,
  SCOPES,
  shapeKey,
  type FileOverlap,
  type RetroFit,
  type ReviewedInput,
  type WorkMode,
  type WorkScope,
  type WorkShape,
} from "./rubric";

export const RUN_STATUSES = [
  "active",
  "awaiting-retro",
  "reviewed",
  "cancelled",
] as const;

export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUNS_MAX = 200;

export type RunTelemetry = {
  readonly wallTimeMs: number;
  readonly workerCount: number;
  readonly swarmTasksTotal: number | null;
  readonly swarmTasksDone: number | null;
  readonly swarmFeedCount: number | null;
  readonly swarmMentions: number | null;
  readonly swarmAutoReleases: number | null;
};

export type RunRetro = {
  readonly at: number;
  readonly by: string;
  readonly fit: RetroFit;
  readonly betterMode: WorkMode | null;
  readonly gitCollisions: boolean;
  readonly peerUnblocks: number;
  readonly lesson: string;
  readonly confirmedByPerson: boolean;
};

export type RunRecord = {
  readonly id: string;
  readonly seq: number;
  readonly title: string;
  readonly shape: WorkShape;
  readonly shapeKey: string;
  readonly rubricVersion: string;
  readonly recommended: WorkMode;
  readonly ruleId: string;
  readonly chosen: WorkMode;
  readonly overrideWhy: string | null;
  readonly hypothesis: string;
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly status: RunStatus;
  readonly trackedTendies: readonly string[];
  readonly endedTendies: readonly string[];
  readonly bnlKey: string | null;
  readonly swarmGarden: string | null;
  readonly telemetry: RunTelemetry | null;
  readonly retro: RunRetro | null;
};

export type WorkModeState = {
  readonly seq: number;
  readonly lastCalibratedAtSeq: number;
  readonly runs: readonly RunRecord[];
};

export const EMPTY_STATE: WorkModeState = {
  seq: 0,
  lastCalibratedAtSeq: 0,
  runs: [],
};

export const storeKey = (garden: TendyId): string => `work-mode:${garden}`;

const isMode = (value: string): value is WorkMode =>
  (MODES as readonly string[]).includes(value);

const isScope = (value: string): value is WorkScope =>
  (SCOPES as readonly string[]).includes(value);

const isOverlap = (value: string): value is FileOverlap =>
  (OVERLAPS as readonly string[]).includes(value);

const isFit = (value: string): value is RetroFit =>
  (FITS as readonly string[]).includes(value);

const isStatus = (value: string): value is RunStatus =>
  (RUN_STATUSES as readonly string[]).includes(value);

type RawShape = {
  readonly scope: string;
  readonly fileOverlap: string;
  readonly needsLanding: boolean;
  readonly parallelDiscovery: boolean;
  readonly uncertainProduct: boolean;
};

type RawRetro = {
  readonly at: number;
  readonly by: string;
  readonly fit: string;
  readonly betterMode: string | null;
  readonly gitCollisions: boolean;
  readonly peerUnblocks: number;
  readonly lesson: string;
  readonly confirmedByPerson: boolean;
};

type RawRun = Omit<
  RunRecord,
  "shape" | "recommended" | "chosen" | "status" | "retro"
> & {
  readonly shape: RawShape;
  readonly recommended: string;
  readonly chosen: string;
  readonly status: string;
  readonly retro: RawRetro | null;
};

type RawState = {
  readonly seq: number;
  readonly lastCalibratedAtSeq: number;
  readonly runs: readonly RawRun[];
};

const shapeDecoder = struct<RawShape>({
  scope: text,
  fileOverlap: text,
  needsLanding: flag,
  parallelDiscovery: flag,
  uncertainProduct: flag,
});

const telemetryDecoder = struct<RunTelemetry>({
  wallTimeMs: real,
  workerCount: real,
  swarmTasksTotal: nullable(real),
  swarmTasksDone: nullable(real),
  swarmFeedCount: nullable(real),
  swarmMentions: nullable(real),
  swarmAutoReleases: nullable(real),
});

const retroDecoder = struct<RawRetro>({
  at: real,
  by: text,
  fit: text,
  betterMode: nullable(text),
  gitCollisions: flag,
  peerUnblocks: real,
  lesson: text,
  confirmedByPerson: flag,
});

const runDecoder = struct<RawRun>({
  id: text,
  seq: real,
  title: text,
  shape: shapeDecoder,
  shapeKey: text,
  rubricVersion: text,
  recommended: text,
  ruleId: text,
  chosen: text,
  overrideWhy: nullable(text),
  hypothesis: text,
  startedAt: real,
  endedAt: nullable(real),
  status: text,
  trackedTendies: list(text),
  endedTendies: list(text),
  bnlKey: nullable(text),
  swarmGarden: nullable(text),
  telemetry: nullable(telemetryDecoder),
  retro: nullable(retroDecoder),
});

const stateDecoder = struct<RawState>({
  seq: real,
  lastCalibratedAtSeq: real,
  runs: list(runDecoder),
});

const validRun = (run: RawRun): boolean =>
  isScope(run.shape.scope) &&
  isOverlap(run.shape.fileOverlap) &&
  isMode(run.recommended) &&
  isMode(run.chosen) &&
  isStatus(run.status) &&
  (run.retro === null ||
    (isFit(run.retro.fit) &&
      (run.retro.betterMode === null || isMode(run.retro.betterMode))));

export const decodeState = (
  raw: Json | null,
):
  | { readonly kind: "ok"; readonly state: WorkModeState }
  | { readonly kind: "corrupt" } => {
  if (raw === null) return { kind: "ok", state: EMPTY_STATE };
  const parsed = decodeWith(stateDecoder, raw);
  if (parsed.kind !== "decoded") return { kind: "corrupt" };
  if (!parsed.value.runs.every(validRun)) return { kind: "corrupt" };
  return {
    kind: "ok",
    state: parsed.value as unknown as WorkModeState,
  };
};

export const appendRun = (
  state: WorkModeState,
  draft: Omit<RunRecord, "id" | "seq" | "shapeKey">,
): { readonly state: WorkModeState; readonly run: RunRecord } => {
  const seq = state.seq + 1;
  const run: RunRecord = {
    ...draft,
    id: `wm-${seq}`,
    seq,
    shapeKey: shapeKey(draft.shape),
  };
  const runs = [...state.runs, run];
  return {
    run,
    state: {
      ...state,
      seq,
      runs: runs.length <= RUNS_MAX ? runs : runs.slice(runs.length - RUNS_MAX),
    },
  };
};

export const reviewedInputsOf = (
  state: WorkModeState,
): readonly ReviewedInput[] =>
  state.runs
    .filter(
      (run): run is RunRecord & { readonly retro: RunRetro } =>
        run.status === "reviewed" && run.retro !== null,
    )
    .map((run) => ({
      seq: run.seq,
      ruleId: run.ruleId,
      shapeKey: run.shapeKey,
      recommended: run.recommended,
      chosen: run.chosen,
      wallTimeMs: run.telemetry?.wallTimeMs ?? null,
      fit: run.retro.fit,
      betterMode: run.retro.betterMode,
      gitCollisions: run.retro.gitCollisions,
      lesson: run.retro.lesson,
    }));

export const historyForShape = (
  state: WorkModeState,
  key: string,
): {
  readonly total: number;
  readonly byMode: Readonly<
    Record<string, { readonly runs: number; readonly rightMode: number }>
  >;
  readonly recentLessons: readonly string[];
} => {
  const matching = state.runs.filter(
    (run) =>
      run.shapeKey === key && run.status === "reviewed" && run.retro !== null,
  );
  const byMode: Record<string, { runs: number; rightMode: number }> = {};
  for (const run of matching) {
    const slot = byMode[run.chosen] ?? { runs: 0, rightMode: 0 };
    slot.runs += 1;
    if (run.retro!.fit === "right-mode") slot.rightMode += 1;
    byMode[run.chosen] = slot;
  }
  return {
    total: matching.length,
    byMode,
    recentLessons: matching
      .slice(-5)
      .reverse()
      .map((run) => `[${run.chosen} · ${run.retro!.fit}] ${run.retro!.lesson}`),
  };
};
