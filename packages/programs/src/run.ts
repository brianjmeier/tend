import {
  GRAMMAR,
  idKind,
  passes,
  type At,
  type Hand,
  type Id,
  type TendyId,
} from "../../protocol/src/index";
import type { LaunchPlan, ResumeToken } from "./index";

export type RunId = Id<"RunId">;

export const RunId = idKind<RunId>("RunId", GRAMMAR, passes);

export type RunEnd =
  | { readonly kind: "exited"; readonly code: number | null }
  | { readonly kind: "stopped"; readonly by: Hand }
  | { readonly kind: "replaced"; readonly by: RunId };

export type Run = {
  readonly id: RunId;
  readonly tendy: TendyId;
  readonly plan: LaunchPlan;
  readonly startedAt: At;
  readonly token: ResumeToken | null;
  readonly ended: { readonly at: At; readonly why: RunEnd } | null;
};

export const liveRun = (runs: readonly Run[], tendy: TendyId): Run | null =>
  runs.find((run) => run.tendy === tendy && run.ended === null) ?? null;

export const leftFolders = (runs: readonly Run[]): string[] => {
  const newest = new Map<TendyId, Run>();
  for (const run of runs) newest.set(run.tendy, run);
  const kept = new Set([...newest.values()].map((run) => run.plan.folder));
  return [...new Set(runs.map((run) => run.plan.folder))].filter(
    (folder) => !kept.has(folder),
  );
};
