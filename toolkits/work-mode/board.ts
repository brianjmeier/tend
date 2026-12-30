import { own, text, type Json, type Tend, type TendyId } from "tend";

import { summarizeScorecard } from "./rubric";
import {
  decodeState,
  reviewedInputsOf,
  storeKey,
  type RunRecord,
} from "./state";

export const CALIBRATION_SETTING = "work-mode.calibration-every";

export const DEFAULT_CADENCE = 5;

export const WORK_MODE_COMPONENTS = {
  panel: [
    {
      id: "runs",
      title: "Work mode runs",
      component: "bound-columns",
      source: own("work-mode.runs"),
    },
    {
      id: "scorecard",
      title: "Empirical scorecard",
      component: "bound-list",
      source: own("work-mode.scorecard"),
    },
  ],
} as const;

export const cadenceOf = (tend: Tend): number => {
  const read = tend.setting(CALIBRATION_SETTING, text);
  if (read.kind !== "refused" && /^[1-9][0-9]*$/.test(read.value.trim())) {
    const parsed = Number(read.value.trim());
    if (parsed >= 1 && parsed <= 50) return parsed;
  }
  return DEFAULT_CADENCE;
};

const formatDuration = (ms: number | null): string => {
  if (ms === null || ms < 0) return "";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? `${minutes}m`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

const trimLine = (value: string, max: number): string => {
  const flat = value.replace(/\s+/g, " ").trim();
  const chars = [...flat];
  return chars.length <= max ? flat : `${chars.slice(0, max - 3).join("")}...`;
};

const runGroup = (run: RunRecord): "Active" | "Needs retro" | "Reviewed" =>
  run.status === "active"
    ? "Active"
    : run.status === "awaiting-retro"
      ? "Needs retro"
      : "Reviewed";

const runTone = (run: RunRecord): "plain" | "warn" | "ok" => {
  if (run.status === "awaiting-retro") return "warn";
  if (run.status === "reviewed") {
    return run.retro?.fit === "right-mode" ? "ok" : "warn";
  }
  return "plain";
};

const runRow = (run: RunRecord): Json => {
  const overrideTag =
    run.chosen !== run.recommended
      ? [{ word: `override:${run.recommended}->${run.chosen}`, tone: "warn" }]
      : [];
  const duration = formatDuration(run.telemetry?.wallTimeMs ?? null);
  const summary =
    run.retro !== null
      ? `${run.retro.fit} · ${trimLine(run.retro.lesson, 80)}`
      : trimLine(run.hypothesis, 80);

  return {
    id: run.id,
    reference: run.id,
    title: run.title,
    end: duration ? `${duration} · ${summary}` : summary,
    word: run.chosen,
    tone: runTone(run),
    press:
      run.status === "awaiting-retro"
        ? {
            label: "Right mode",
            tool: "work-mode.retro",
            input: {
              run: run.id,
              fit: "right-mode",
              gitCollisions: false,
              lesson: `Confirmed ${run.chosen} fit for [${run.shapeKey}].`,
            },
            open: [],
            glyph: null,
          }
        : run.status === "reviewed" &&
            run.retro !== null &&
            !run.retro.confirmedByPerson
          ? {
              label: "Confirm retro",
              tool: "work-mode.retro",
              input: {
                run: run.id,
                fit: run.retro.fit,
                ...(run.retro.betterMode !== null
                  ? { betterMode: run.retro.betterMode }
                  : {}),
                gitCollisions: run.retro.gitCollisions,
                peerUnblocks: run.retro.peerUnblocks,
                lesson: run.retro.lesson,
              },
              open: [],
              glyph: null,
            }
          : null,
    also: null,
    address: null,
    opens: (run.swarmGarden ?? run.trackedTendies[0] ?? null) as TendyId | null,
    asks: null,
    group: runGroup(run),
    tags: [{ word: run.shape.scope, tone: "plain" }, ...overrideTag],
    progress: null,
  };
};

export const readRuns = async (tend: Tend): Promise<Json> => {
  const garden: TendyId = tend.caller.garden;
  const decoded = decodeState(await tend.store.get(storeKey(garden)));
  const runs =
    decoded.kind === "ok"
      ? decoded.state.runs.filter((run) => run.status !== "cancelled")
      : [];
  return {
    from: "work-mode",
    groups: [
      { name: "Active", waits: false },
      { name: "Needs retro", waits: true },
      { name: "Reviewed", waits: false },
    ],
    items: [...runs].reverse().slice(0, 60).map(runRow),
  };
};

export const readScorecard = async (tend: Tend): Promise<Json> => {
  const garden: TendyId = tend.caller.garden;
  const decoded = decodeState(await tend.store.get(storeKey(garden)));
  const state = decoded.kind === "ok" ? decoded.state : null;
  const reviewed = state === null ? [] : reviewedInputsOf(state);
  const scorecard = summarizeScorecard(
    reviewed,
    state?.lastCalibratedAtSeq ?? 0,
    cadenceOf(tend),
  );

  const items: Json[] = [];

  if (scorecard.calibrationDue) {
    items.push({
      id: "calibration-due",
      reference: "calibrate",
      title: `Calibration retro ready (${scorecard.reviewedSinceCalibration} runs since last check)`,
      end:
        scorecard.driftSignals[0]?.summary ??
        "Review recent lessons and overrides to tune the decision rubric.",
      word: "due",
      tone: "warn",
      press: {
        label: "Mark calibrated",
        tool: "work-mode.calibrate",
        input: { acknowledge: true },
        open: [],
        glyph: null,
      },
      also: null,
      address: null,
      opens: null,
      asks: null,
      group: "Calibration",
      tags: [],
      progress: null,
    });
  }

  for (const [index, signal] of scorecard.driftSignals.entries()) {
    items.push({
      id: `drift-${index}-${signal.ruleId}-${signal.kind}`,
      reference: signal.ruleId,
      title: signal.summary,
      end: signal.shapeKey,
      word: signal.kind === "override-win" ? "override won" : "regrets",
      tone: "warn",
      press: null,
      also: null,
      address: null,
      opens: null,
      asks: null,
      group: "Calibration",
      tags: [],
      progress: null,
    });
  }

  for (const stats of scorecard.byMode) {
    const rate =
      stats.winRatePct === null ? "no retros yet" : `${stats.winRatePct}% fit`;
    const median = formatDuration(stats.medianWallMs);
    const details = [
      `${stats.rightMode}/${stats.reviewed} right`,
      stats.overrides > 0
        ? `overrides ${stats.overrideWins}/${stats.overrides} won`
        : null,
      stats.collisions > 0 ? `${stats.collisions} git collisions` : null,
      median ? `median ${median}` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" · ");

    items.push({
      id: `mode-${stats.mode}`,
      reference: stats.mode,
      title: `${stats.mode}: ${rate}`,
      end:
        stats.reviewed === 0
          ? "Dispatch and retro runs to build evidence."
          : details,
      word: `${stats.reviewed} runs`,
      tone:
        stats.winRatePct === null
          ? "plain"
          : stats.winRatePct >= 75
            ? "ok"
            : "warn",
      press: null,
      also: null,
      address: null,
      opens: null,
      asks: null,
      group: "Scorecard",
      tags: [],
      progress: null,
    });
  }

  for (const [index, lesson] of scorecard.recentLessons.slice(0, 8).entries()) {
    items.push({
      id: `lesson-${index}`,
      reference: null,
      title: trimLine(lesson, 140),
      end: "",
      word: "lesson",
      tone: "plain",
      press: null,
      also: null,
      address: null,
      opens: null,
      asks: null,
      group: "Recent lessons",
      tags: [],
      progress: null,
    });
  }

  return {
    from: "work-mode",
    groups: [
      { name: "Calibration", waits: scorecard.calibrationDue },
      { name: "Scorecard", waits: false },
      { name: "Recent lessons", waits: false },
    ],
    items,
  };
};
