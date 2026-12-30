import {
  actsFor,
  defineToolkit,
  doneAll,
  getTendy,
  refused,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";

import { validatePost } from "../swarm/state";
import {
  CALIBRATION_SETTING,
  cadenceOf,
  DEFAULT_CADENCE,
  readRuns,
  readScorecard,
  WORK_MODE_COMPONENTS,
} from "./board";
import {
  FITS,
  MODES,
  OVERLAPS,
  recommendMode,
  SCOPES,
  shapeKey,
  summarizeScorecard,
  type RetroFit,
  type WorkMode,
  type WorkShape,
} from "./rubric";
import {
  appendRun,
  decodeState,
  historyForShape,
  reviewedInputsOf,
  storeKey,
  type RunRecord,
  type RunTelemetry,
} from "./state";

const REFRESH_MS = 60_000;

const MAX_SWARM_WORKERS = 6;

const BEFORE_DISPATCH_SKILL = {
  name: "before-dispatch",
  description:
    "Choose empirically between builder, build-and-land, and swarm before starting work, then close the loop with a short retro.",
  body: `Before starting non-trivial work in a garden, classify its shape and dispatch through \`work-mode\`:

1. **Preview when unsure:** call \`work-mode.decide\` with the 5 shape signals (\`scope\`, \`fileOverlap\`, \`needsLanding\`, \`parallelDiscovery\`, \`uncertainProduct\`) to see the rubric recommendation, its rationale, and past empirical win/regret rates for that exact shape.
2. **Dispatch with a hypothesis:** call \`work-mode.dispatch\` to launch \`builder\`, \`build-and-land\`, or \`swarm\` directly and log why you chose it. Overriding the rubric is encouraged when you have a reason—pass \`mode\` plus \`overrideWhy\` so the override is tracked as an empirical experiment.
3. **Close the loop:** when a run finishes, draft a 1-line empirical retro with \`work-mode.retro\` (fit, git collisions, peer unblocks, lesson). The person can confirm or override it in one click on the board.
4. **Calibrate:** when the scorecard flags calibration due, call \`work-mode.calibrate\` and share any rubric drift signals with the person so you both learn from experience and tune the toolkit.`,
} as const;

const SHAPE_INPUT = {
  scope: {
    type: "string",
    enum: SCOPES,
    description:
      "small (1-3 files), multi-module (parallel areas), or exploratory (perf/audit/debug).",
  },
  fileOverlap: {
    type: "string",
    enum: OVERLAPS,
    description:
      "high (workers would edit the same files) or low (clean module boundaries).",
  },
  needsLanding: {
    type: "boolean",
    description:
      "true when the goal is a reviewed/merged PR; false for local-only spikes or answers.",
  },
  parallelDiscovery: {
    type: "boolean",
    description:
      "true when findings or failed hypotheses from one worker will save peers time.",
  },
  uncertainProduct: {
    type: "boolean",
    description:
      "true when frequent human product calls are needed before code makes sense.",
  },
} as const;

const gardenOf = (tend: Tend): TendyId => actsFor(tend.caller);

const actorName = (tend: Tend): string => {
  if (tend.caller.kind === "person") return "Person";
  if (tend.caller.kind === "tendy") {
    const entry = getTendy(tend.roster(), tend.caller.who.tendy);
    return entry?.name ?? tend.caller.who.tendy;
  }
  return "Tend";
};

const decide = async (
  tend: Tend,
  input: { readonly shape: WorkShape },
): Promise<Answer> => {
  const rec = recommendMode(input.shape);
  const key = shapeKey(input.shape);
  const decoded = decodeState(await tend.store.get(storeKey(gardenOf(tend))));
  if (decoded.kind === "corrupt")
    return refused("invalid", "The saved work-mode ledger is unreadable.");
  const history = historyForShape(decoded.state, key);
  const scorecard = summarizeScorecard(
    reviewedInputsOf(decoded.state),
    decoded.state.lastCalibratedAtSeq,
    cadenceOf(tend),
  );
  return doneAll({
    shapeKey: key,
    recommendation: rec as unknown as Json,
    empiricalHistoryForShape: history as unknown as Json,
    calibrationDue: scorecard.calibrationDue,
    driftSignals: scorecard.driftSignals as unknown as Json,
  });
};

type SwarmTaskSeed = {
  readonly id: string;
  readonly text: string;
  readonly title?: string;
};

const validateSeedTasks = (tasks: readonly SwarmTaskSeed[]): string | null => {
  const seen = new Set<string>();
  for (const task of tasks) {
    const wrong = validatePost({
      task: task.id,
      action: "open",
      text: task.text,
      title: task.title,
    });
    if (wrong !== null) return `task "${task.id}": ${wrong}`;
    if (seen.has(task.id))
      return `duplicate task id "${task.id}" in swarm tasks`;
    seen.add(task.id);
  }
  return null;
};

const swarmWorkerBrief = (
  title: string,
  brief: string,
  workerIndex: number,
  workerCount: number,
): string =>
  `${brief}\n\nYou are peer ${workerIndex} of ${workerCount} on the "${title}" Swarm board. Call swarm.read first, claim one open task atomically with swarm.post({ task, action: "claim", text }), share key findings or dead ends via swarm.post, and @mention a peer only when they must wake now.`;

const isolatedSwarmBrief = (
  title: string,
  brief: string,
  workers: number,
  workerRole: string,
): string =>
  `${brief}\n\nInitial tasks are already seeded on your Swarm board. Start ${workers} peer ${workerRole} Tendies inside your garden (each told to call swarm.read, claim tasks with swarm.post, and share findings), set your standing, and then stay quiet while the board updates live.`;

const startedIdOf = (answer: Answer): TendyId | null => {
  if (answer.kind !== "done") return null;
  const done = answer.done as Record<string, Json>;
  const candidate = done.started ?? done.tendy ?? done.builder;
  return typeof candidate === "string" ? (candidate as TendyId) : null;
};

const dispatch = async (
  tend: Tend,
  input: {
    readonly title: string;
    readonly brief: string;
    readonly shape: WorkShape;
    readonly hypothesis: string;
    readonly mode?: WorkMode;
    readonly overrideWhy?: string;
    readonly bnlKey?: string;
    readonly waitsOn?: readonly string[];
    readonly workers?: number;
    readonly workerRole?: string;
    readonly tasks?: readonly SwarmTaskSeed[];
    readonly isolate?: boolean;
  },
): Promise<Answer> => {
  if (tend.caller.kind !== "tendy")
    return refused("denied", "Only a garden's Tendy can dispatch work.");

  const title = input.title.trim();
  const brief = input.brief.trim();
  const hypothesis = input.hypothesis.trim();
  if (title === "") return refused("invalid", "title cannot be blank");
  if (brief === "") return refused("invalid", "brief cannot be blank");
  if (hypothesis === "")
    return refused(
      "invalid",
      "hypothesis cannot be blank: state in one line why this mode should win here",
    );

  const rec = recommendMode(input.shape);
  const chosen: WorkMode = input.mode ?? rec.mode;
  const overrideWhy = input.overrideWhy?.trim() || null;
  if (chosen !== rec.mode && overrideWhy === null) {
    return refused(
      "invalid",
      `rubric recommended "${rec.mode}" (${rec.ruleId}), not "${chosen}": pass overrideWhy so this override is logged as an empirical experiment`,
    );
  }

  const ownId = tend.caller.who.tendy;
  const trackedTendies: TendyId[] = [];
  let bnlKey: string | null = null;
  let swarmGarden: TendyId | null = null;
  let launchDetail: Json = null;

  if (chosen === "builder") {
    const started = await tend.start({
      role: "builder",
      parent: ownId,
      name: title.slice(0, 64),
      brief,
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      reach: "all",
      tells: "starter",
    });
    if (started.kind !== "done") return started;
    const id = startedIdOf(started);
    if (id !== null) trackedTendies.push(id);
    launchDetail = started.done;
  } else if (chosen === "build-and-land") {
    const key =
      input.bnlKey?.trim() ||
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48) ||
      `work-${tend.world.clock.now()}`;
    const started = await tend.call("build-and-land.start", {
      key,
      brief,
      waitsOn: [...(input.waitsOn ?? [])],
    });
    if (started.kind !== "done") return started;
    bnlKey = key;
    const id = startedIdOf(started);
    if (id !== null) trackedTendies.push(id);
    launchDetail = started.done;
  } else {
    const workerCount = input.workers ?? 2;
    if (
      !Number.isInteger(workerCount) ||
      workerCount < 2 ||
      workerCount > MAX_SWARM_WORKERS
    ) {
      return refused(
        "invalid",
        `swarm workers must be a whole number between 2 and ${MAX_SWARM_WORKERS}`,
      );
    }
    const workerRole = input.workerRole?.trim() || "builder";
    const tasks = input.tasks ?? [];
    const badTasks = validateSeedTasks(tasks);
    if (badTasks !== null) return refused("invalid", badTasks);
    const isolate = input.isolate ?? false;

    if (isolate) {
      const container = await tend.start({
        role: "swarm-garden",
        parent: ownId,
        name: title.slice(0, 64),
        brief: isolatedSwarmBrief(title, brief, workerCount, workerRole),
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        reach: "all",
        tells: "starter",
      });
      if (container.kind !== "done") return container;
      const containerId = startedIdOf(container);
      if (containerId !== null) {
        swarmGarden = containerId;
        trackedTendies.push(containerId);
      }
      for (const task of tasks) {
        const seeded = await tend.call("swarm.post", {
          ...(containerId !== null ? { garden: containerId } : {}),
          task: task.id,
          action: "open",
          ...(task.title ? { title: task.title } : {}),
          text: task.text,
        });
        if (seeded.kind !== "done") return seeded;
      }
      launchDetail = { swarmGarden: containerId, seededTasks: tasks.length };
    } else {
      swarmGarden = ownId;
      for (const task of tasks) {
        const seeded = await tend.call("swarm.post", {
          board: "own",
          task: task.id,
          action: "open",
          ...(task.title ? { title: task.title } : {}),
          text: task.text,
        });
        if (seeded.kind !== "done") return seeded;
      }
      const baseName = title.slice(0, 56);
      for (let i = 1; i <= workerCount; i++) {
        const peer = await tend.start({
          role: workerRole,
          parent: ownId,
          name: `${baseName} #${i}`.slice(0, 64),
          brief: swarmWorkerBrief(title, brief, i, workerCount),
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          reach: "all",
          tells: "starter",
        });
        if (peer.kind !== "done") return peer;
        const peerId = startedIdOf(peer);
        if (peerId !== null) trackedTendies.push(peerId);
      }
      launchDetail = {
        swarmGarden: ownId,
        workers: trackedTendies,
        seededTasks: tasks.length,
      };
    }
  }

  const key = storeKey(ownId);
  const now = tend.world.clock.now();
  const saved: { run?: RunRecord; refusal?: Answer } = {};

  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json>();
    const decoded = decodeState(stored.get(key));
    if (decoded.kind === "corrupt") {
      saved.refusal = refused(
        "invalid",
        "The saved work-mode ledger is unreadable.",
      );
      return changes;
    }
    const appended = appendRun(decoded.state, {
      title,
      shape: input.shape,
      rubricVersion: rec.rubricVersion,
      recommended: rec.mode,
      ruleId: rec.ruleId,
      chosen,
      overrideWhy,
      hypothesis,
      startedAt: now,
      endedAt: null,
      status: "active",
      trackedTendies,
      endedTendies: [],
      bnlKey,
      swarmGarden,
      telemetry: null,
      retro: null,
    });
    saved.run = appended.run;
    changes.set(key, appended.state as unknown as Json);
    return changes;
  });

  if (saved.refusal !== undefined) return saved.refusal;
  if (written.kind !== "written")
    return refused(
      "unreachable",
      "Dispatched work, but could not record it in the work-mode ledger.",
    );

  return doneAll({
    run: saved.run as unknown as Json,
    recommendation: rec as unknown as Json,
    launched: launchDetail,
  });
};

const readSwarmTelemetry = async (
  tend: Tend,
  swarmGarden: string | null,
): Promise<
  Pick<
    RunTelemetry,
    | "swarmTasksTotal"
    | "swarmTasksDone"
    | "swarmFeedCount"
    | "swarmMentions"
    | "swarmAutoReleases"
  >
> => {
  const empty = {
    swarmTasksTotal: null,
    swarmTasksDone: null,
    swarmFeedCount: null,
    swarmMentions: null,
    swarmAutoReleases: null,
  };
  if (swarmGarden === null) return empty;
  const answer = await tend.call("swarm.read", {
    garden: swarmGarden,
    since: "all",
    peek: true,
  });
  if (answer.kind !== "done") return empty;
  const data = answer.done as {
    tasks?: { open?: Json[]; claimed?: Json[]; done?: Json[] };
    entries?: { kind?: string; mentions?: string[] }[];
  };
  const open = data.tasks?.open?.length ?? 0;
  const claimed = data.tasks?.claimed?.length ?? 0;
  const doneCount = data.tasks?.done?.length ?? 0;
  const entries = data.entries ?? [];
  const mentions = entries.reduce(
    (sum, entry) => sum + (entry.mentions?.length ?? 0),
    0,
  );
  const autoReleases = entries.filter(
    (entry) => entry.kind === "released",
  ).length;
  return {
    swarmTasksTotal: open + claimed + doneCount,
    swarmTasksDone: doneCount,
    swarmFeedCount: entries.length,
    swarmMentions: mentions,
    swarmAutoReleases: autoReleases,
  };
};

const retro = async (
  tend: Tend,
  input: {
    readonly run: string;
    readonly fit: RetroFit;
    readonly betterMode?: WorkMode;
    readonly gitCollisions?: boolean;
    readonly peerUnblocks?: number;
    readonly lesson: string;
  },
): Promise<Answer> => {
  const lesson = input.lesson.trim();
  if (lesson === "")
    return refused(
      "invalid",
      "lesson cannot be blank: write one plain takeaway",
    );
  if (input.fit !== "right-mode" && input.betterMode === undefined) {
    return refused(
      "invalid",
      `when fit is "${input.fit}", pass betterMode so the empirical scorecard knows which mode would have fit better`,
    );
  }
  const peerUnblocks = input.peerUnblocks ?? 0;
  if (!Number.isInteger(peerUnblocks) || peerUnblocks < 0)
    return refused("invalid", "peerUnblocks must be a non-negative integer");

  const garden = gardenOf(tend);
  const key = storeKey(garden);
  const now = tend.world.clock.now();
  const by = actorName(tend);
  const isPerson = tend.caller.kind === "person";

  const preview = decodeState(await tend.store.get(key));
  if (preview.kind === "corrupt")
    return refused("invalid", "The saved work-mode ledger is unreadable.");
  const target = preview.state.runs.find((item) => item.id === input.run);
  if (target === undefined)
    return refused(
      { kind: "unknown", closest: [] },
      `no work-mode run is called ${input.run}`,
    );

  const swarmStats =
    target.telemetry === null && target.chosen === "swarm"
      ? await readSwarmTelemetry(tend, target.swarmGarden)
      : null;

  const outcome: {
    refusal?: Answer;
    updated?: RunRecord;
    scorecard?: Json;
  } = {};

  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json>();
    const decoded = decodeState(stored.get(key));
    if (decoded.kind === "corrupt") {
      outcome.refusal = refused(
        "invalid",
        "The saved work-mode ledger is unreadable.",
      );
      return changes;
    }
    const existing = decoded.state.runs.find((item) => item.id === input.run);
    if (existing === undefined) {
      outcome.refusal = refused(
        { kind: "unknown", closest: [] },
        `no work-mode run is called ${input.run}`,
      );
      return changes;
    }
    const endedAt = existing.endedAt ?? now;
    const telemetry: RunTelemetry = existing.telemetry ?? {
      wallTimeMs: Math.max(0, endedAt - existing.startedAt),
      workerCount: Math.max(1, existing.trackedTendies.length),
      swarmTasksTotal: swarmStats?.swarmTasksTotal ?? null,
      swarmTasksDone: swarmStats?.swarmTasksDone ?? null,
      swarmFeedCount: swarmStats?.swarmFeedCount ?? null,
      swarmMentions: swarmStats?.swarmMentions ?? null,
      swarmAutoReleases: swarmStats?.swarmAutoReleases ?? null,
    };
    const nextRun: RunRecord = {
      ...existing,
      endedAt,
      status: "reviewed",
      telemetry,
      retro: {
        at: now,
        by,
        fit: input.fit,
        betterMode:
          input.fit === "right-mode" ? null : (input.betterMode ?? null),
        gitCollisions: input.gitCollisions ?? false,
        peerUnblocks,
        lesson,
        confirmedByPerson: isPerson,
      },
    };
    const nextState = {
      ...decoded.state,
      runs: decoded.state.runs.map((item) =>
        item.id === input.run ? nextRun : item,
      ),
    };
    changes.set(key, nextState as unknown as Json);
    outcome.updated = nextRun;
    outcome.scorecard = summarizeScorecard(
      reviewedInputsOf(nextState),
      nextState.lastCalibratedAtSeq,
      cadenceOf(tend),
    ) as unknown as Json;
    return changes;
  });

  if (outcome.refusal !== undefined) return outcome.refusal;
  if (written.kind !== "written")
    return refused("unreachable", "Could not save the retrospective.");

  return doneAll({
    run: outcome.updated as unknown as Json,
    scorecard: outcome.scorecard ?? null,
  });
};

const calibrate = async (
  tend: Tend,
  input: { readonly acknowledge?: boolean },
): Promise<Answer> => {
  const garden = gardenOf(tend);
  const key = storeKey(garden);
  const cadence = cadenceOf(tend);
  const acknowledge = input.acknowledge ?? false;

  const outcome: {
    refusal?: Answer;
    scorecard?: Json;
    acknowledged?: boolean;
  } = {};

  if (!acknowledge) {
    const decoded = decodeState(await tend.store.get(key));
    if (decoded.kind === "corrupt")
      return refused("invalid", "The saved work-mode ledger is unreadable.");
    return doneAll({
      acknowledged: false,
      scorecard: summarizeScorecard(
        reviewedInputsOf(decoded.state),
        decoded.state.lastCalibratedAtSeq,
        cadence,
      ) as unknown as Json,
    });
  }

  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json>();
    const decoded = decodeState(stored.get(key));
    if (decoded.kind === "corrupt") {
      outcome.refusal = refused(
        "invalid",
        "The saved work-mode ledger is unreadable.",
      );
      return changes;
    }
    const nextState = {
      ...decoded.state,
      lastCalibratedAtSeq: decoded.state.seq,
    };
    changes.set(key, nextState as unknown as Json);
    outcome.acknowledged = true;
    outcome.scorecard = summarizeScorecard(
      reviewedInputsOf(nextState),
      nextState.lastCalibratedAtSeq,
      cadence,
    ) as unknown as Json;
    return changes;
  });

  if (outcome.refusal !== undefined) return outcome.refusal;
  if (written.kind !== "written")
    return refused("unreachable", "Could not record calibration.");

  return doneAll({
    acknowledged: true,
    scorecard: outcome.scorecard ?? null,
  });
};

export default defineToolkit({
  id: "work-mode",
  name: "Work mode",
  needs:
    "Carried by a Gardener beside Build and land and Swarm board to choose empirically between builder, build-and-land, and swarm, launch directly, and track retrospectives.",
  jobs: [],
  settings: [
    {
      id: CALIBRATION_SETTING,
      job: "gardens",
      shownOn: "page",
      label: "Runs between work-mode calibration checks",
      default: String(DEFAULT_CADENCE),
      control: { kind: "text", trims: true },
      refuses: (value) =>
        typeof value === "string" &&
        /^[1-9][0-9]*$/.test(value.trim()) &&
        Number(value.trim()) >= 1 &&
        Number(value.trim()) <= 50
          ? null
          : "Enter a whole number from 1 to 50.",
      critical: null,
    },
  ],
  secrets: [],
  tools: {
    decide: {
      says: "Evaluate the 5 work-shape signals against the decision rubric and return the recommended mode (builder, build-and-land, or swarm), educational rationale, and empirical win/regret history for that exact shape.",
      input: {
        shape: { type: "object", properties: SHAPE_INPUT },
      },
      onlyReads: true,
      calledBy: "anyone",
      call: decide,
    },
    dispatch: {
      says: "Log a work-shape hypothesis and launch builder, build-and-land, or swarm directly. Defaults to the rubric's recommended mode; pass mode + overrideWhy to run a deliberate empirical override.",
      input: {
        title: {
          type: "string",
          description: "Short work title (used for Tendy name and board card).",
        },
        brief: {
          type: "string",
          description:
            "The work brief handed to the Builder(s) or Build and land.",
        },
        shape: { type: "object", properties: SHAPE_INPUT },
        hypothesis: {
          type: "string",
          description:
            "One plain line saying why this mode should fit this work.",
        },
        mode: {
          type: "string",
          enum: MODES,
          optional: true,
          description:
            "Optional override of the rubric pick (requires overrideWhy).",
        },
        overrideWhy: {
          type: "string",
          optional: true,
          description:
            "Required when mode differs from the rubric recommendation.",
        },
        bnlKey: {
          type: "string",
          optional: true,
          description: "Optional ticket key for build-and-land.start.",
        },
        waitsOn: {
          type: "array",
          items: "string",
          optional: true,
          description: "Optional build-and-land keys this ticket waits on.",
        },
        workers: {
          type: "number",
          optional: true,
          description: "For swarm: number of peer workers (2–6, default 2).",
        },
        workerRole: {
          type: "string",
          optional: true,
          description: 'For swarm: worker role (default "builder").',
        },
        tasks: {
          type: "array",
          optional: true,
          description:
            "For swarm: initial open tasks seeded onto the Swarm board.",
          items: {
            type: "object",
            properties: {
              id: "string",
              text: "string",
              title: { type: "string", optional: true },
            },
          },
        },
        isolate: {
          type: "boolean",
          optional: true,
          description:
            "For swarm: true starts a child swarm-garden container; false (default) starts peers directly on this garden's Swarm board.",
        },
      },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: dispatch,
    },
    retro: {
      says: "Record or confirm an empirical retrospective for a completed work-mode run (fit, betterMode on regret, gitCollisions, peerUnblocks, and one plain lesson).",
      input: {
        run: { type: "string", description: 'Run id (e.g. "wm-1").' },
        fit: {
          type: "string",
          enum: FITS,
          description: "right-mode, overkill, underpowered, or wrong-mode.",
        },
        betterMode: {
          type: "string",
          enum: MODES,
          optional: true,
          description: "Required when fit is not right-mode.",
        },
        gitCollisions: {
          type: "boolean",
          optional: true,
          description:
            "true if parallel worktrees hit rebase/merge collisions.",
        },
        peerUnblocks: {
          type: "number",
          optional: true,
          description:
            "Count of times peer findings saved another worker time.",
        },
        lesson: {
          type: "string",
          description: "One plain sentence capturing what we learned.",
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: retro,
    },
    calibrate: {
      says: "Read the empirical scorecard across builder, build-and-land, and swarm, including override win rates, rubric drift signals, and recent lessons. Pass acknowledge=true after reviewing to clear the calibration alert.",
      input: {
        acknowledge: {
          type: "boolean",
          optional: true,
          description: "Mark calibration complete up to the current run.",
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: calibrate,
    },
  },
  listens: [],
  words: {},
  publishes: {
    runs: {
      shape: "list",
      every: REFRESH_MS,
      params: [],
      read: readRuns,
    },
    scorecard: {
      shape: "list",
      every: REFRESH_MS,
      params: [],
      read: readScorecard,
    },
  },
  base: false,
  supervises: null,
  skills: [BEFORE_DISPATCH_SKILL],
  components: WORK_MODE_COMPONENTS,
  results: [],
  ended: async (tend, ending) => {
    const entry = getTendy(tend.roster(), ending.tendy);
    const parent = entry?.parent ?? tend.caller.garden;
    const key = storeKey(parent);
    const preview = decodeState(await tend.store.get(key));
    if (preview.kind !== "ok") return;

    const affected = preview.state.runs.filter(
      (run) =>
        run.status === "active" && run.trackedTendies.includes(ending.tendy),
    );
    if (affected.length === 0) return;

    const now = tend.world.clock.now();
    const swarmStatsByRun = new Map<
      string,
      Awaited<ReturnType<typeof readSwarmTelemetry>>
    >();
    for (const run of affected) {
      const nextEnded = new Set([...run.endedTendies, ending.tendy]);
      const allEnded = run.trackedTendies.every((id) => nextEnded.has(id));
      if (allEnded && run.chosen === "swarm") {
        swarmStatsByRun.set(
          run.id,
          await readSwarmTelemetry(tend, run.swarmGarden),
        );
      }
    }

    await tend.store.transact((stored) => {
      const changes = new Map<string, Json>();
      const decoded = decodeState(stored.get(key));
      if (decoded.kind !== "ok") return changes;
      let changed = false;
      const runs = decoded.state.runs.map((run) => {
        if (
          run.status !== "active" ||
          !run.trackedTendies.includes(ending.tendy)
        )
          return run;
        changed = true;
        const endedTendies = run.endedTendies.includes(ending.tendy)
          ? run.endedTendies
          : [...run.endedTendies, ending.tendy];
        const allEnded = run.trackedTendies.every((id) =>
          endedTendies.includes(id),
        );
        if (!allEnded) return { ...run, endedTendies };
        const sw = swarmStatsByRun.get(run.id);
        return {
          ...run,
          endedTendies,
          endedAt: now,
          status: "awaiting-retro" as const,
          telemetry: {
            wallTimeMs: Math.max(0, now - run.startedAt),
            workerCount: Math.max(1, run.trackedTendies.length),
            swarmTasksTotal: sw?.swarmTasksTotal ?? null,
            swarmTasksDone: sw?.swarmTasksDone ?? null,
            swarmFeedCount: sw?.swarmFeedCount ?? null,
            swarmMentions: sw?.swarmMentions ?? null,
            swarmAutoReleases: sw?.swarmAutoReleases ?? null,
          },
        };
      });
      if (!changed) return changes;
      changes.set(key, { ...decoded.state, runs } as unknown as Json);
      return changes;
    });
  },
});
