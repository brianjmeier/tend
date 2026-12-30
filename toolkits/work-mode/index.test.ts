import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  defineToolkit,
  done,
  refused,
  type Answer,
  type Json,
  type TendyId,
} from "tend";
import { garden } from "tend/testing";

import swarmGarden from "../../roles/swarm-garden/index";
import swarm from "../swarm/index";
import workMode from "./index";

const REFRESH_MS = 60_000;

const BUILDER = defineRole({
  id: "builder",
  tools: ["swarm.post", "swarm.read", "messages.mail"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: ["swarm"],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const LEAD = defineRole({
  id: "lead",
  tools: [
    "work-mode.decide",
    "work-mode.dispatch",
    "work-mode.retro",
    "work-mode.calibrate",
    "build-and-land.start",
    "swarm.post",
    "swarm.read",
    "messages.mail",
  ],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "work-mode.panel",
  helpers: [],
  carries: ["work-mode", "swarm"],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "role-4",
  offeredFirst: false,
});

const makeFakeBuildAndLand = (options?: {
  failNext?: { value: boolean };
  queueNext?: { value: boolean };
}) =>
  defineToolkit({
    id: "build-and-land",
    name: "Build and land",
    needs: "Test double for build-and-land.start.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      start: {
        says: "Start a Build and land ticket.",
        input: {
          key: "string",
          brief: "string",
          waitsOn: { type: "array", items: "string" },
        },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => {
          if (options?.failNext?.value) {
            options.failNext.value = false;
            return refused("invalid", "duplicate key");
          }
          if (options?.queueNext?.value) {
            options.queueNext.value = false;
            return done("waits", {
              key: input.key,
              on: [...input.waitsOn],
            });
          }
          const started = await tend.start({
            role: "builder",
            parent: actsFor(tend.caller),
            name: input.key,
            brief: input.brief,
            machine: null,
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            reach: "all",
            tells: "starter",
          });
          if (started.kind !== "done") return started;
          return done(
            "started",
            (started.done as unknown as { started: Json }).started,
          );
        },
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const doneOf = (answer: Answer): Record<string, Json> => {
  if (answer.kind !== "done")
    throw new Error(`expected done, got ${JSON.stringify(answer)}`);
  return answer.done as Record<string, Json>;
};

const plant = (options?: {
  failNext?: { value: boolean };
  queueNext?: { value: boolean };
}) => {
  const bnl = makeFakeBuildAndLand(options);
  const g = garden({
    toolkits: [swarm, bnl, workMode],
    roles: [LEAD, BUILDER, swarmGarden],
  });
  const lead = g.wear("lead");
  const leadId = actsFor(lead.caller);
  return { g, lead, leadId };
};

describe("work-mode toolkit: empirical dispatch and retrospective loop", () => {
  test("recommends the right mode across all work shapes", async () => {
    const { lead } = plant();

    const localSpike = doneOf(
      await lead.call("work-mode.decide", {
        shape: {
          scope: "small",
          fileOverlap: "low",
          needsLanding: false,
          parallelDiscovery: false,
          uncertainProduct: false,
        },
      }),
    );
    expect((localSpike.recommendation as { mode: string }).mode).toBe(
      "builder",
    );

    const scopedPr = doneOf(
      await lead.call("work-mode.decide", {
        shape: {
          scope: "small",
          fileOverlap: "low",
          needsLanding: true,
          parallelDiscovery: false,
          uncertainProduct: false,
        },
      }),
    );
    expect((scopedPr.recommendation as { mode: string }).mode).toBe(
      "build-and-land",
    );

    const highOverlap = doneOf(
      await lead.call("work-mode.decide", {
        shape: {
          scope: "multi-module",
          fileOverlap: "high",
          needsLanding: true,
          parallelDiscovery: true,
          uncertainProduct: false,
        },
      }),
    );
    expect(
      highOverlap.recommendation as { mode: string; ruleId: string },
    ).toMatchObject({
      mode: "build-and-land",
      ruleId: "high-overlap",
    });

    const uncertain = doneOf(
      await lead.call("work-mode.decide", {
        shape: {
          scope: "multi-module",
          fileOverlap: "low",
          needsLanding: true,
          parallelDiscovery: true,
          uncertainProduct: true,
        },
      }),
    );
    expect(
      uncertain.recommendation as { mode: string; ruleId: string },
    ).toMatchObject({
      mode: "build-and-land",
      ruleId: "uncertain-product",
    });

    const parallelSwarm = doneOf(
      await lead.call("work-mode.decide", {
        shape: {
          scope: "exploratory",
          fileOverlap: "low",
          needsLanding: false,
          parallelDiscovery: true,
          uncertainProduct: false,
        },
      }),
    );
    expect(
      parallelSwarm.recommendation as { mode: string; ruleId: string },
    ).toMatchObject({
      mode: "swarm",
      ruleId: "parallel-swarm",
    });
  });

  test("dispatches builder and build-and-land directly, avoids phantom runs on refusal, handles queued waits, and captures wall-clock telemetry on end", async () => {
    const failNext = { value: true };
    const queueNext = { value: false };
    const { g, lead } = plant({ failNext, queueNext });

    const prShape = {
      scope: "small" as const,
      fileOverlap: "low" as const,
      needsLanding: true,
      parallelDiscovery: false,
      uncertainProduct: false,
    };

    const refusedLaunch = await lead.call("work-mode.dispatch", {
      title: "Fix flaky query",
      brief: "Tighten index on notifications.",
      shape: prShape,
      hypothesis: "Single scoped PR fits Build and land.",
      bnlKey: "THE-100",
    });
    expect(refusedLaunch.kind).toBe("refused");

    const launched = doneOf(
      await lead.call("work-mode.dispatch", {
        title: "Fix flaky query",
        brief: "Tighten index on notifications.",
        shape: prShape,
        hypothesis: "Single scoped PR fits Build and land.",
        bnlKey: "THE-100",
      }),
    );
    const run = launched.run as {
      id: string;
      chosen: string;
      trackedTendies: string[];
    };
    expect(run.id).toBe("wm-1");
    expect(run.chosen).toBe("build-and-land");
    expect(run.trackedTendies.length).toBe(1);

    await g.advance(90_000);
    await g.leave(run.trackedTendies[0] as TendyId, { kind: "person" });

    queueNext.value = true;
    const queued = doneOf(
      await lead.call("work-mode.dispatch", {
        title: "Follow-up migration",
        brief: "Run after THE-100 lands.",
        shape: prShape,
        hypothesis: "Depends on THE-100 so Build and land queues it.",
        bnlKey: "THE-101",
        waitsOn: ["THE-100"],
      }),
    );
    expect(queued.run).toMatchObject({
      id: "wm-2",
      bnlKey: "THE-101",
      trackedTendies: [],
    });
    expect(queued.launched).toEqual({
      waits: { key: "THE-101", on: ["THE-100"] },
    });

    const builderDispatch = doneOf(
      await lead.call("work-mode.dispatch", {
        title: "Check Postgres plan",
        brief: "Run EXPLAIN ANALYZE locally.",
        shape: {
          scope: "small",
          fileOverlap: "low",
          needsLanding: false,
          parallelDiscovery: false,
          uncertainProduct: false,
        },
        hypothesis: "Local-only check needs no PR.",
      }),
    );
    const builderRun = builderDispatch.run as {
      id: string;
      chosen: string;
      trackedTendies: string[];
    };
    expect(builderRun.id).toBe("wm-3");
    expect(builderRun.chosen).toBe("builder");

    await g.advance(REFRESH_MS);
    const runsBoard = g.reading(actsFor(lead.caller), "work-mode.runs", {});
    expect(runsBoard?.kind).toBe("read");
    if (runsBoard?.kind === "read") {
      const items = (
        runsBoard.value as {
          items: {
            id: string;
            group: string;
            press: { label: string } | null;
          }[];
        }
      ).items;
      expect(items.find((item) => item.id === "wm-1")?.group).toBe(
        "Needs retro",
      );
      expect(items.find((item) => item.id === "wm-1")?.press?.label).toBe(
        "Right mode",
      );
      expect(items.find((item) => item.id === "wm-3")?.group).toBe("Active");
    }
  });

  test("dispatches swarm directly, seeds Swarm board tasks, and auto-captures swarm telemetry on completion", async () => {
    const { g, lead } = plant();

    const dispatched = doneOf(
      await lead.call("work-mode.dispatch", {
        title: "Query perf hunt",
        brief: "Profile and speed up slow GC endpoints.",
        shape: {
          scope: "exploratory",
          fileOverlap: "low",
          needsLanding: true,
          parallelDiscovery: true,
          uncertainProduct: false,
        },
        hypothesis:
          "2 peers testing independent query hotspots will share dead ends fast.",
        workers: 2,
        tasks: [
          { id: "cases-list", text: "Profile /gc/cases list query." },
          { id: "doc-search", text: "Profile document search endpoint." },
        ],
      }),
    );

    const run = dispatched.run as {
      id: string;
      chosen: string;
      trackedTendies: string[];
    };
    expect(run.chosen).toBe("swarm");
    expect(run.trackedTendies.length).toBe(2);

    const peer1 = g.tendOf(run.trackedTendies[0] as TendyId);
    const peer2 = g.tendOf(run.trackedTendies[1] as TendyId);

    await peer1.call("swarm.post", {
      task: "cases-list",
      action: "claim",
      text: "Running EXPLAIN on cases list.",
    });
    await peer2.call("swarm.post", {
      task: "doc-search",
      action: "claim",
      text: "Found seq scan; alerting @Query-perf-hunt-#1.",
      notify: [run.trackedTendies[0]!],
    });
    await peer1.call("swarm.post", {
      task: "cases-list",
      action: "done",
      text: "Added covering index; 5x faster.",
    });
    await peer2.call("swarm.post", {
      task: "doc-search",
      action: "done",
      text: "Rewrote filter join; 3x faster.",
    });

    await g.advance(30_000);
    await g.leave(run.trackedTendies[0] as TendyId, { kind: "person" });
    await g.advance(30_000);
    await g.leave(run.trackedTendies[1] as TendyId, { kind: "person" });

    const retroed = doneOf(
      await lead.call("work-mode.retro", {
        run: run.id,
        fit: "right-mode",
        betterMode: "builder",
        gitCollisions: false,
        peerUnblocks: 1,
        lesson:
          "Parallel profiling saved 20m by catching the shared filter bottleneck early.",
      }),
    );
    const saved = retroed.run as {
      status: string;
      telemetry: {
        wallTimeMs: number;
        workerCount: number;
        swarmTasksTotal: number;
        swarmTasksDone: number;
        swarmFeedCount: number;
        swarmMentions: number;
      };
      retro: { betterMode: string | null; confirmedByPerson: boolean };
    };
    expect(saved.status).toBe("reviewed");
    expect(saved.telemetry.wallTimeMs).toBe(60_000);
    expect(saved.telemetry.workerCount).toBe(2);
    expect(saved.telemetry.swarmTasksTotal).toBe(2);
    expect(saved.telemetry.swarmTasksDone).toBe(2);
    expect(saved.telemetry.swarmFeedCount).toBe(6);
    expect(saved.telemetry.swarmMentions).toBe(1);
    expect(saved.retro.betterMode).toBeNull();
    expect(saved.retro.confirmedByPerson).toBe(false);

    const confirmed = doneOf(
      await g.press(actsFor(lead.caller)).call("work-mode.retro", {
        run: run.id,
        fit: "right-mode",
        gitCollisions: false,
        peerUnblocks: 1,
        lesson:
          "Parallel profiling saved 20m by catching the shared filter bottleneck early.",
      }),
    );
    expect(
      (confirmed.run as { retro: { confirmedByPerson: boolean } }).retro
        .confirmedByPerson,
    ).toBe(true);
  });

  test("tracks deliberate overrides, surfaces unique drift signals across shapes, and resets calibration on acknowledge", async () => {
    const { g, lead, leadId } = plant();

    const smallShape = {
      scope: "small" as const,
      fileOverlap: "low" as const,
      needsLanding: true,
      parallelDiscovery: false,
      uncertainProduct: false,
    };

    const multiShape = {
      scope: "multi-module" as const,
      fileOverlap: "low" as const,
      needsLanding: true,
      parallelDiscovery: false,
      uncertainProduct: false,
    };

    const missingWhy = await lead.call("work-mode.dispatch", {
      title: "Override test",
      brief: "Try swarm anyway.",
      shape: smallShape,
      hypothesis: "Testing override guard.",
      mode: "swarm",
    });
    expect(missingWhy.kind).toBe("refused");

    for (const shape of [smallShape, multiShape]) {
      for (const n of [1, 2]) {
        const d = doneOf(
          await lead.call("work-mode.dispatch", {
            title: `Experiment ${shape.scope} ${n}`,
            brief: `Quick PR experiment ${n}.`,
            shape,
            hypothesis: "Testing direct builder before opening PR.",
            mode: "builder",
            overrideWhy: "Want local verification before B&L overhead.",
          }),
        );
        const id = (d.run as { id: string }).id;
        await lead.call("work-mode.retro", {
          run: id,
          fit: "right-mode",
          gitCollisions: false,
          lesson: `Direct builder was faster on ${shape.scope} experiment ${n}.`,
        });
      }
    }

    const report = doneOf(await lead.call("work-mode.calibrate", {}));
    const scorecard = report.scorecard as {
      calibrationDue: boolean;
      driftSignals: { kind: string; ruleId: string }[];
      byMode: { mode: string; overrides: number; overrideWins: number }[];
    };
    expect(scorecard.calibrationDue).toBe(true);
    expect(scorecard.driftSignals.length).toBe(2);
    expect(scorecard.driftSignals[0]).toMatchObject({
      kind: "override-win",
      ruleId: "scoped-pr",
    });
    expect(scorecard.byMode.find((m) => m.mode === "builder")).toMatchObject({
      overrides: 4,
      overrideWins: 4,
    });

    await g.advance(REFRESH_MS);
    const boardScore = g.reading(leadId, "work-mode.scorecard", {});
    expect(boardScore?.kind).toBe("read");
    if (boardScore?.kind === "read") {
      const items = (boardScore.value as { items: { id: string }[] }).items;
      const ids = items.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toContain("calibration-due");
    }

    const ack = doneOf(
      await lead.call("work-mode.calibrate", { acknowledge: true }),
    );
    expect((ack.scorecard as { calibrationDue: boolean }).calibrationDue).toBe(
      false,
    );
  });

  test("validates swarm seed tasks before starting an isolated swarm-garden and supports isolated dispatch", async () => {
    const { g, lead } = plant();

    const badTask = await lead.call("work-mode.dispatch", {
      title: "Bad Seed",
      brief: "Audit auth policies.",
      shape: {
        scope: "exploratory",
        fileOverlap: "low",
        needsLanding: false,
        parallelDiscovery: true,
        uncertainProduct: false,
      },
      hypothesis: "Should refuse before creating a container.",
      workers: 2,
      isolate: true,
      tasks: [{ id: "BAD ID!", text: "Invalid task id." }],
    });
    expect(badTask.kind).toBe("refused");
    expect(
      lead.roster().entries.filter((entry) => entry.role === "swarm-garden"),
    ).toEqual([]);

    const dispatched = doneOf(
      await lead.call("work-mode.dispatch", {
        title: "Isolated Audit",
        brief: "Audit auth policies.",
        shape: {
          scope: "exploratory",
          fileOverlap: "low",
          needsLanding: false,
          parallelDiscovery: true,
          uncertainProduct: false,
        },
        hypothesis: "Isolated swarm-garden keeps Home clean.",
        workers: 3,
        isolate: true,
        tasks: [{ id: "rls-audit", text: "Audit public table RLS policies." }],
      }),
    );

    const run = dispatched.run as {
      swarmGarden: string;
      trackedTendies: string[];
    };
    expect(run.swarmGarden).toBe(run.trackedTendies[0]!);

    const seeded = doneOf(
      await lead.call("swarm.read", {
        garden: run.swarmGarden,
        since: "all",
        peek: true,
      }),
    );
    expect(
      (seeded.tasks as { open: { id: string }[] }).open.map((t) => t.id),
    ).toEqual(["rls-audit"]);

    await g.leave(run.swarmGarden as TendyId, { kind: "person" });
    const after = doneOf(
      await lead.call("work-mode.retro", {
        run: (dispatched.run as { id: string }).id,
        fit: "overkill",
        betterMode: "builder",
        lesson: "One task did not justify an isolated swarm.",
      }),
    );
    expect(
      (after.run as { retro: { betterMode: string } }).retro.betterMode,
    ).toBe("builder");
  });
});
