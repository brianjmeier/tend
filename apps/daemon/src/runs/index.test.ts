import { afterAll, describe, expect, test } from "bun:test";
import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import {
  WITHOUT,
  type ProjectRead,
  type ProjectTaken,
  type ProjectUse,
} from "../../../../packages/programs/src/project-settings";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ProgramName,
  ModelId,
  SkillName,
  TendyId,
  type ProgramTools,
} from "../../../../packages/protocol/src/index";
import type { ProgramEntry } from "../../../../packages/programs/src/entries";
import {
  fakeAdapters,
  fakeEntry,
  fakeProgram,
  noJudge,
} from "../../../../packages/programs/src/fake";
import {
  CONVERSATION_HANDED,
  CredentialName,
  NONE,
  prompt,
  resumeToken,
  type LaunchPlan,
  type Program,
  type ProgramEvent,
  type Route,
  type Running,
} from "../../../../packages/programs/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import {
  command,
  type Group,
  type MachineId,
  type World,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import type { HandOffWhy } from "../turns/index";
import { runs, TOKEN_VARIABLE } from "./index";
import { installUnder } from "../../../../packages/world/src/install";

const BUILDER = TendyId.spelled("t-builder");
const OTHER = TendyId.spelled("t-other");
const ONE: Route = {
  program: ProgramName.spelled("stand-in"),
  credential: { kind: "home", name: CredentialName.spelled("one") },
  model: null,
  effort: null,
};
const TWO: Route = {
  ...ONE,
  credential: { kind: "home", name: CredentialName.spelled("two") },
};
const STAND_IN: Route = {
  program: ProgramName.spelled("stand-in"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};
const HELPER = { command: "/opt/bun", args: ["/apps/helper/src/main.ts"] };
const HERE = "local" as MachineId;
const KEPT_SERVER = "tend_00112233445566ff";
const HELD_ON_STAND_IN = (token: string) => ({
  token: resumeToken(token),
  program: ProgramName.spelled("stand-in"),
  server: KEPT_SERVER,
});
const DRAWN = /^tend_[0-9a-f]{16}$/;

type Owed = {
  readonly tendy: TendyId;
  readonly why: HandOffWhy;
  readonly folder: string;
};
const READ: ProjectRead = {
  brings: { kind: "none", at: null },
  notUsed: [],
};
const projectTaken = (use: ProjectUse): ProjectTaken => ({
  read: READ,
  use,
  missed: () => {},
});
const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const composed = (world: World, program: Program, reads: boolean) =>
  listing(world, [program], [fakeEntry(program, HERE)], reads);

const listing = (
  world: World,
  programs: readonly Program[],
  listed: readonly ProgramEntry[],
  reads: boolean,
) => {
  const runtime = createDaemonRuntime();
  const seen: ProgramEvent[] = [];
  const reported: string[] = [];
  const handed: Running[] = [];
  const owed: Owed[] = [];
  const carried: { readonly tendy: TendyId; readonly owedBefore: number }[] =
    [];
  const answers = new Map<TendyId, ProgramTools>();
  const uses: (ProjectUse | null)[] = [];
  let wentOn = 0;
  const read = async (running: Running): Promise<void> => {
    for await (const event of running.events()) seen.push(event);
  };
  const kept = runs({
    withoutMcp: async () => [],
    project: async () => {
      const use = uses.length === 0 ? WITHOUT : uses.shift()!;
      return use === null
        ? {
            goesOn: () => {
              wentOn += 1;
              return projectTaken(WITHOUT);
            },
            project: "acme/shop",
          }
        : projectTaken(use);
    },
    world,
    adapters: fakeAdapters((entry) =>
      programs.find((one) => one.name === entry.name)!,
    ),
    here: {
      machine: HERE,
      words: (one) => one,
      called: (kind) => ADAPTERS[kind].called,
    },
    entries: () => listed,
    spent: () => [],
    scope: runtime.scope("runs"),
    report: (what, error) => reported.push(`${what}: ${String(error)}`),
    under: "/under",
    socket: installUnder("/under").socket,
    helper: HELPER,
    judge: noJudge,
    opened: (tendy, _run, running) => {
      if (tendy !== BUILDER && tendy !== OTHER)
        throw new Error(`opened for ${tendy}`);
      handed.push(running);
      if (reads) void read(running);
    },
    fresh: async (tendy, why, folder) => {
      owed.push({ tendy, why, folder });
    },
    carry: (tendy) => {
      carried.push({ tendy, owedBefore: owed.length });
    },
    answer: (tendy) => answers.get(tendy) ?? "all",
    noSignIn: async () => null,
  });
  return {
    runtime,
    kept,
    seen,
    reported,
    handed,
    owed,
    carried,
    answers,
    uses,
    wentOn: () => wentOn,
  };
};

const settle = async (until: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 200 && !until(); turn += 1)
    await new Promise((resolve) => setTimeout(resolve, 1));
};

describe("runs", () => {
  test("a launch waits while the person has yet to say about the project's own settings, and a conversation at work moves on without them", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, uses, wentOn } = composed(fake.world, program, true);
    const launching = {
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    } as const;
    uses.push(null);
    expect([
      (await kept.launch(launching)).kind,
      program.launches(),
      kept.live(BUILDER),
    ]).toEqual(["waits", [], null]);
    expect(wentOn()).toBe(0);
    await kept.launch(launching);
    uses.push(null);
    const moved = await kept.replace(BUILDER, STAND_IN, CONVERSATION_HANDED);
    expect([
      moved.kind,
      program.launches().map((plan) => plan.project?.use.kind),
    ]).toEqual(["launched", ["leftOut", "leftOut"]]);
    expect(wentOn()).toBe(1);
    await runtime.dispose();
  });

  test("a launch being planned as the daemon stops is refused in words, not thrown, and starts no program", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    const launching = kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "build it",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    const stopping = runtime.dispose();
    expect([await launching, program.launches()]).toEqual([
      { kind: "refused", why: "the daemon is stopping" },
      [],
    ]);
    await stopping;
  });

  test("a launch draws the run's credential and folders and starts the helper with the credential in its environment", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    const launched = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "build it",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    if (launched.kind !== "launched") throw new Error(launched.why);
    const plan = program.launches()[0]!;
    const token = plan.mcp.env[TOKEN_VARIABLE]!;
    expect([plan.cwd, plan.folder, plan.mcp.command, plan.mcp.args]).toEqual([
      `/under/work/${BUILDER}`,
      `/under/runs/${launched.run}`,
      "/opt/bun",
      [
        "/apps/helper/src/main.ts",
        "mcp",
        "--socket",
        installUnder("/under").socket,
      ],
    ]);
    expect([
      token.length,
      kept.holder(token),
      plan.guidance.items.at(-1),
      kept.all().map((run) => [run.tendy, run.ended]),
    ]).toEqual([64, BUILDER, "Your brief: build it", [[BUILDER, null]]]);
    expect(plan.mcp.args.some((arg) => arg.includes(token))).toBe(false);
    expect(plan.hook).toBeNull();
    await runtime.dispose();
  });

  test("a Tendy told its worktree is launched in it every time, a move between routes stays in it, and the run's own folder stays under Tend's data with no work folder made", async () => {
    const fake = fakeWorld(FAKE_START);
    const worktree = `/worktrees/${BUILDER}`;
    await fake.world.files.createDirAll(worktree);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    const launched = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    if (launched.kind !== "launched") throw new Error(launched.why);
    await settle(() => kept.live(BUILDER)?.token !== null);
    const moved = await kept.replace(BUILDER, TWO, CONVERSATION_HANDED);
    if (moved.kind !== "launched") throw new Error(moved.why);
    await kept.end(BUILDER, { kind: "tend" });
    const again = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("conversation-id-2"),
      history: "kept",
    });
    if (again.kind !== "launched") throw new Error(again.why);
    expect(program.launches().map((plan) => [plan.cwd, plan.folder])).toEqual([
      [worktree, `/under/runs/${launched.run}`],
      [worktree, `/under/runs/${moved.run}`],
      [worktree, `/under/runs/${again.run}`],
    ]);
    expect((await fake.world.files.kind(`/under/work/${BUILDER}`)).kind).toBe(
      "missing",
    );
    await runtime.dispose();
  });

  test("a program with a blocking hook is launched with the helper's hook job, for that program, carrying the run's credential in its environment", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, blockingHook: true },
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    const launched = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    if (launched.kind !== "launched") throw new Error(launched.why);
    const plan = program.launches()[0]!;
    const token = plan.mcp.env[TOKEN_VARIABLE]!;
    expect(plan.hook).toEqual({
      command: "/opt/bun",
      args: [
        "/apps/helper/src/main.ts",
        "hook",
        "--socket",
        installUnder("/under").socket,
        "--kind",
        "claude-code",
      ],
      env: { [TOKEN_VARIABLE]: token },
    });
    expect(kept.holder(token)).toBe(BUILDER);
    await runtime.dispose();
  });

  test("a role that holds none of its program's own tools is launched with a plan that says so on a program that can hold none, and refused, launching nothing, on one that cannot, at its start and on a move", async () => {
    const fake = fakeWorld(FAKE_START);
    const holding = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, holdsNone: true },
      fake.world,
    );
    const loose = fakeProgram(
      "opencode",
      ProgramName.spelled("loose"),
      NONE,
      fake.world,
    );
    const LOOSE: Route = { ...STAND_IN, program: loose.name };
    const { runtime, kept, answers } = listing(
      fake.world,
      [holding, loose],
      [fakeEntry(holding, HERE), fakeEntry(loose, HERE)],
      true,
    );
    answers.set(BUILDER, "none");
    answers.set(OTHER, "none");
    const launched = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    const moved = await kept.replace(BUILDER, LOOSE, CONVERSATION_HANDED);
    const refused = await kept.launch({
      tendy: OTHER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: LOOSE,
      home: LOOSE,
      resume: null,
      history: "new",
    });
    const words =
      "loose cannot run a Tendy whose role holds none of its program's own tools: not every one of its own tools waits on Tend's gate, and it has no launch that leaves them all out";
    expect([
      launched.kind,
      holding.launches().map((plan) => plan.programTools),
      moved,
      refused,
      loose.launches().length,
    ]).toEqual([
      "launched",
      ["none"],
      { kind: "refused", why: words },
      { kind: "refused", why: words },
      0,
    ]);
    await runtime.dispose();
  });

  test("a role that holds none of its program's own tools is launched with the text of each skill it is handed in its guidance and no skill to open, and a role that holds them is handed its skills to open", async () => {
    const fake = fakeWorld(FAKE_START);
    const holding = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, holdsNone: true },
      fake.world,
    );
    const { runtime, kept, answers } = listing(
      fake.world,
      [holding],
      [fakeEntry(holding, HERE)],
      true,
    );
    answers.set(BUILDER, "none");
    const reading = {
      name: SkillName.spelled("reading"),
      body: '---\nname: reading\ndescription: "How to read."\n---\n\nRead only the lines you are asked about.',
    };
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [reading],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    await kept.launch({
      tendy: OTHER,
      tools: ["files.give"],
      worktree: null,
      skills: [reading],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    const [none, all] = holding.launches();
    expect([
      none!.skills,
      none!.guidance.items.at(-1),
      all!.skills,
      all!.guidance.items.includes(reading.body),
    ]).toEqual([[], reading.body, [reading], false]);
    await runtime.dispose();
  });

  test("file skills travel only as files, while roles without program tools read each skill once in full", async () => {
    const fake = fakeWorld(FAKE_START);
    const holding = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, holdsNone: true },
      fake.world,
    );
    const { runtime, kept, answers } = listing(
      fake.world,
      [holding],
      [fakeEntry(holding, HERE)],
      true,
    );
    const roleless = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const other = composed(fake.world, roleless, true);
    answers.set(BUILDER, "none");
    const role = {
      name: SkillName.spelled("role"),
      body: '---\nname: role\ndescription: "What a Reader is for."\n---\n\nYou are a Reader.',
    };
    const reading = {
      name: SkillName.spelled("reading"),
      body: '---\nname: reading\ndescription: "How to read."\n---\n\nRead only the lines you are asked about.',
    };
    const handed = {
      name: SkillName.spelled("handing-in"),
      body: '---\nname: handing-in\ndescription: "How to hand work in."\n---\n\nHand it in.',
    };
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [role, reading, handed],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    await kept.launch({
      tendy: OTHER,
      tools: ["files.give"],
      worktree: null,
      skills: [role, reading, handed],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    await other.kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [reading],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    const [none, all, alone] = [...holding.launches(), ...roleless.launches()];
    expect([none!.guidance.items, none!.skills]).toEqual([
      ["You are a Reader.", reading.body, handed.body],
      [],
    ]);
    expect([all!.guidance.items, all!.skills]).toEqual([
      ["Read the `role` skill before your first action."],
      [role, reading, handed],
    ]);
    expect([alone!.guidance.items, alone!.skills]).toEqual([[], [reading]]);
    await runtime.dispose();
    await other.runtime.dispose();
  });

  test("a reopen and a move build their plan from what the launch was built from: its role's answer, its skills and its guidance are the launch's", async () => {
    const fake = fakeWorld(FAKE_START);
    const inner = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, holdsNone: true },
      fake.world,
    );
    const program: Program = {
      ...inner,
      launch: async (plan, signal) =>
        plan.resume !== null
          ? { kind: "invalid", why: "no conversation found" }
          : inner.launch(plan, signal),
    };
    const { runtime, kept, answers } = composed(fake.world, program, true);
    answers.set(OTHER, "none");
    answers.set(BUILDER, "none");
    const reading = {
      name: SkillName.spelled("reading"),
      body: "Read only the lines you are asked about.",
    };
    const built = {
      tools: ["files.give"],
      worktree: null,
      skills: [reading],
      brief: "read it",
      route: ONE,
      home: ONE,
      history: "kept",
    } as const;
    await kept.launch({ ...built, tendy: OTHER, resume: null });
    await kept.launch({
      ...built,
      tendy: BUILDER,
      resume: HELD_ON_STAND_IN("lost"),
    });
    const moved = await kept.replace(BUILDER, TWO, CONVERSATION_HANDED);
    const [launched, reopened, onTwo] = inner.launches().map((plan) => ({
      programTools: plan.programTools,
      skills: plan.skills,
      guidance: plan.guidance,
    }));
    expect([
      moved.kind,
      inner.launches().map((plan) => plan.route),
      reopened,
      onTwo,
    ]).toEqual(["launched", [ONE, ONE, TWO], launched, launched]);
    await runtime.dispose();
  });

  test("a move after the role's answer changed builds its plan from the answer now: a role that now holds none moves with none, its skills in words and none to open", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, holdsNone: true },
      fake.world,
    );
    const { runtime, kept, answers } = composed(fake.world, program, true);
    const reading = {
      name: SkillName.spelled("reading"),
      body: "Read only the lines you are asked about.",
    };
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [reading],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    answers.set(BUILDER, "none");
    const moved = await kept.replace(BUILDER, TWO, CONVERSATION_HANDED);
    const plans = program.launches().map((plan) => ({
      programTools: plan.programTools,
      skills: plan.skills,
      said: plan.guidance.items.includes(reading.body),
    }));
    expect([moved.kind, plans]).toEqual([
      "launched",
      [
        { programTools: "all", skills: [reading], said: false },
        { programTools: "none", skills: [], said: true },
      ],
    ]);
    await runtime.dispose();
  });

  test("a Tendy has one live run: a second launch is refused, and exactly one run was launched", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    const both = await Promise.all([
      kept.launch({
        tendy: BUILDER,
        tools: ["files.give"],
        worktree: null,
        skills: [],
        brief: "",
        route: STAND_IN,
        home: STAND_IN,
        resume: null,
        history: "new",
      }),
      kept.launch({
        tendy: BUILDER,
        tools: ["files.give"],
        worktree: null,
        skills: [],
        brief: "",
        route: STAND_IN,
        home: STAND_IN,
        resume: null,
        history: "new",
      }),
    ]);
    expect([
      both.map((one) => one.kind).sort(),
      program.launches().length,
    ]).toEqual([["launched", "refused"], 1]);
    await runtime.dispose();
  });

  test("the run is handed over once, before any event is read: what is delivered through it reaches the program and its one reader hears it all, the resume token kept on the record", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, seen, handed } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    program.play([{ kind: "say", text: "on it" }]);
    expect([handed.length, await handed[0]!.deliver(prompt("go"))]).toEqual([
      1,
      { kind: "taken" },
    ]);
    await settle(() => seen.some((event) => event.kind === "turn-ended"));
    expect(program.deliveries().map((one) => one.text)).toEqual(["go"]);
    expect(seen.map((event) => event.kind)).toEqual([
      "launched",
      "resumable",
      "turn-started",
      "item-opened",
      "text-delta",
      "item-closed",
      "turn-ended",
    ]);
    expect(kept.all()[0]!.token as string | null).toBe("conversation-id-2");
    await runtime.dispose();
  });

  test("a run's credential opens for its Tendy while its program is still launching, and opens nothing once the launch is refused", async () => {
    const fake = fakeWorld(FAKE_START);
    const inner = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const during: (TendyId | null)[] = [];
    const tokens: string[] = [];
    const answers: ("launch" | "refuse")[] = ["launch", "refuse"];
    let kept: ReturnType<typeof composed>["kept"] | null = null;
    const program: Program = {
      ...inner,
      launch: async (plan, signal) => {
        const token = plan.mcp.env[TOKEN_VARIABLE]!;
        tokens.push(token);
        during.push(kept!.holder(token));
        return answers.shift() === "launch"
          ? inner.launch(plan, signal)
          : { kind: "missing", why: "it is not there" };
      },
    };
    const made = composed(fake.world, program, true);
    kept = made.kept;
    const first = await made.kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    const second = await made.kept.launch({
      tendy: OTHER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });

    expect([first.kind, second.kind]).toEqual(["launched", "refused"]);
    expect(during).toEqual([BUILDER, OTHER]);
    expect(tokens.map((token) => made.kept.holder(token))).toEqual([
      BUILDER,
      null,
    ]);
    await made.runtime.dispose();
  });

  test("stopping the daemon stops the run: its record says so, its credential opens nothing and nothing more is delivered", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, handed, seen } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    const token = program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!;
    await runtime.dispose();
    await settle(() => seen.some((event) => event.kind === "exited"));
    expect([
      kept.all()[0]!.ended?.why,
      kept.holder(token),
      await handed[0]!.deliver(prompt("late")),
    ]).toEqual([
      { kind: "stopped", by: { kind: "tend" } },
      null,
      { kind: "gone", beforeSend: true },
    ]);
  });

  test("the run ends when its one reader reads the program's exit, and runs takes no event from that reader", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, handed, seen } = composed(
      fake.world,
      program,
      false,
    );
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    const token = program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!;
    program.play([
      { kind: "say", text: "bye" },
      { kind: "exit", code: 3 },
    ]);
    await handed[0]!.deliver(prompt("go"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const before = kept.all()[0]!.ended;
    for await (const event of handed[0]!.events()) seen.push(event);
    await settle(() => kept.all()[0]!.ended !== null);
    expect(before).toBeNull();
    expect(seen.map((event) => event.kind)).toEqual([
      "launched",
      "resumable",
      "turn-started",
      "item-opened",
      "text-delta",
      "item-closed",
      "exited",
    ]);
    expect([kept.all()[0]!.ended?.why, kept.holder(token)]).toEqual([
      { kind: "exited", code: 3 },
      null,
    ]);
    await runtime.dispose();
  });

  test("a launch runs on the route it was given, and the run records it as where the Tendy was started", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    expect([
      program.launches()[0]!.route,
      kept.live(BUILDER)?.built.home,
      kept.live(BUILDER)?.leftFrom,
    ]).toEqual([ONE, ONE, null]);
    await runtime.dispose();
  });

  test("a launch that names a conversation resumes it on the route it is given, and keeps the home it names and that it left home", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "build it",
      route: TWO,
      home: ONE,
      resume: HELD_ON_STAND_IN("conversation-kept"),
      history: "kept",
    });
    const plan = program.launches()[0]!;
    expect([
      plan.route,
      plan.resume,
      plan.guidance.items.at(-1),
      kept.live(BUILDER)?.built.home,
      kept.live(BUILDER)?.leftFrom,
    ]).toEqual([
      TWO,
      { kind: "continue", token: resumeToken("conversation-kept") },
      "Your brief: build it",
      ONE,
      ONE,
    ]);
    await runtime.dispose();
  });

  test("a conversation keeps one name for Tend's server: a fresh launch draws it, a replacement continuing it keeps it, and a resume and a fork take the one it holds", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, fork: true },
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    await settle(() => kept.live(BUILDER)?.token !== null);
    const tuned = { ...ONE, model: ModelId.spelled("alternate") };
    const moved = await kept.replace(BUILDER, tuned, CONVERSATION_HANDED);
    if (moved.kind !== "launched") throw new Error(moved.why);
    await kept.launch({
      tendy: OTHER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("the-starters"),
      history: "forked",
    });
    const [drawn, replaced, forked] = program
      .launches()
      .map((plan) => plan.server);
    expect([
      DRAWN.test(drawn!),
      replaced === drawn,
      forked,
      kept.live(BUILDER)?.plan.server === drawn,
    ]).toEqual([true, true, KEPT_SERVER, true]);
    await runtime.dispose();
  });

  const namesDrawn = async (
    tellsServer: boolean,
    launches: readonly {
      readonly tools: readonly string[];
      readonly after: number;
    }[],
  ): Promise<readonly string[]> => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, tellsServer },
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    for (const [at, { tools, after }] of launches.entries()) {
      fake.clock.advance(after);
      const launched = await kept.launch({
        tendy: BUILDER,
        tools,
        worktree: null,
        skills: [],
        brief: `job ${at}`,
        route: ONE,
        home: ONE,
        resume: null,
        history: "new",
      });
      expect(launched.kind).toBe("launched");
      await kept.end(BUILDER, { kind: "tend" });
    }
    const names = program.launches().map((plan) => plan.server);
    await runtime.dispose();
    expect(names.every((name) => DRAWN.test(name))).toBe(true);
    return names;
  };

  test("new conversations with the same tools share one name for Tend's server for an hour, and others draw their own", async () => {
    const [first, second, other, late, later] = await namesDrawn(true, [
      { tools: ["files.give"], after: 0 },
      { tools: ["files.give"], after: 60_000 },
      { tools: ["files.give", "files.list"], after: 0 },
      { tools: ["files.give"], after: 60 * 60_000 - 60_001 },
      { tools: ["files.give"], after: 1 },
    ]);
    expect(second).toBe(first!);
    expect(late).toBe(first!);
    expect(new Set([first, other, later]).size).toBe(3);
  });

  test("what a launch takes of a project changes no shared name, and nothing but the name is shared", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, tellsServer: true },
      fake.world,
    );
    const { runtime, kept, uses } = composed(fake.world, program, true);
    const taken: readonly ProjectUse[] = [
      { kind: "agreed", off: [] },
      { kind: "agreed", off: ["notes"] },
      { kind: "leftOut" },
    ];
    uses.push(...taken);
    for (const _ of taken) {
      const launched = await kept.launch({
        tendy: BUILDER,
        tools: ["files.give"],
        worktree: null,
        skills: [],
        brief: "job",
        route: ONE,
        home: ONE,
        resume: null,
        history: "new",
      });
      expect(launched.kind).toBe("launched");
      await kept.end(BUILDER, { kind: "tend" });
    }
    const plans = program.launches();
    await runtime.dispose();
    expect(plans.map((plan) => plan.project?.use)).toEqual([...taken]);
    const apart = (of: (plan: (typeof plans)[number]) => string | undefined) =>
      new Set(plans.map(of)).size;
    expect([
      apart((plan) => plan.server),
      apart((plan) => plan.folder),
      apart((plan) => plan.valuesAt),
      apart((plan) => plan.mcp.env[TOKEN_VARIABLE]),
    ]).toEqual([1, 3, 3, 3]);
  });

  test("a program without that gets a new name each time", async () => {
    const same = { tools: ["files.give"], after: 0 };
    const names = await namesDrawn(false, [same, same]);
    expect(new Set(names).size).toBe(2);
  });

  test("a conversation held with no name for Tend's server, kept before Tend kept one, is resumed under a newly drawn one", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: { ...HELD_ON_STAND_IN("conversation-kept"), server: null },
      history: "kept",
    });
    const plan = program.launches()[0]!;
    expect([plan.resume, DRAWN.test(plan.server)]).toEqual([
      { kind: "continue", token: resumeToken("conversation-kept") },
      true,
    ]);
    await runtime.dispose();
  });

  test("what a run's helpers start with stands with Tend's secrets, and what earlier runs left there goes when the daemon starts", async () => {
    const fake = fakeWorld(FAKE_START);
    const { files } = fake.world;
    const left = ["run-old.env", ".run-old.env.7.1.tmp", "686f757273"];
    for (const name of left)
      await files.writePrivate(`/under/secrets/${name}`, new Uint8Array([1]));
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const written = Promise.withResolvers<void>();
    const slow = {
      ...files,
      list: async (path: string) => {
        await written.promise;
        return files.list(path);
      },
    };
    const { runtime, kept } = composed(
      { ...fake.world, files: slow },
      {
        ...program,
        launch: async (plan, signal) => {
          await files.writePrivate(plan.valuesAt, new Uint8Array([2]));
          written.resolve();
          return program.launch(plan, signal);
        },
      },
      true,
    );
    const launched = await kept.launch({
      tendy: BUILDER,
      tools: [],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    if (launched.kind !== "launched") throw new Error(launched.why);
    const gone = async () =>
      (await files.kind("/under/secrets/run-old.env")).kind === "missing";
    for (let turn = 0; turn < 200 && !(await gone()); turn += 1)
      await new Promise((resolve) => setTimeout(resolve, 1));
    expect([...(await files.list("/under/secrets"))].sort()).toEqual([
      "/under/secrets/686f757273",
      `/under/secrets/${launched.run}.env`,
    ]);
    await runtime.dispose();
  });

  test("what a run's helpers start with goes when the run ends, when its program does not start and when the daemon stops", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const files = fake.world.files;
    const kept = new Set<string>();
    const starts = { it: true };
    const { runtime, kept: made } = composed(
      fake.world,
      {
        ...program,
        launch: async (plan, signal) => {
          const at = plan.valuesAt;
          await files.writePrivate(at, new TextEncoder().encode("ONE=1\n"));
          kept.add(at);
          return starts.it
            ? program.launch(plan, signal)
            : { kind: "missing", why: "not there" };
        },
      },
      true,
    );
    const there = async (): Promise<readonly boolean[]> =>
      Promise.all(
        [...kept].map(async (at) => (await files.kind(at)).kind === "file"),
      );
    const launch = (tendy: TendyId) =>
      made.launch({
        tendy,
        tools: [],
        worktree: null,
        skills: [],
        brief: "",
        route: ONE,
        home: ONE,
        resume: null,
        history: "new",
      });
    await launch(BUILDER);
    expect(await there()).toEqual([true]);
    await made.end(BUILDER, { kind: "tend" });
    expect(await there()).toEqual([false]);
    starts.it = false;
    expect((await launch(BUILDER)).kind).toBe("refused");
    expect(await there()).toEqual([false, false]);
    starts.it = true;
    await launch(OTHER);
    expect(await there()).toEqual([false, false, true]);
    await runtime.dispose();
    expect(await there()).toEqual([false, false, false]);
  });

  test("ending a Tendy's run stops it by the hand that ended it, answers once it has ended, and its credential opens nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    const token = program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!;
    await kept.end(BUILDER, { kind: "person" });
    expect([
      kept.live(BUILDER),
      kept.all()[0]!.ended?.why,
      kept.holder(token),
    ]).toEqual([null, { kind: "stopped", by: { kind: "person" } }, null]);
    await kept.end(BUILDER, { kind: "person" });
    const again = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    expect(again.kind).toBe("launched");
    await runtime.dispose();
  });

  test("two listed programs of different kinds run two Tendies at once, each launched on its own adapter with its own kind's hook", async () => {
    const fake = fakeWorld(FAKE_START);
    const claude = fakeProgram(
      "claude-code",
      ProgramName.spelled("work-claude"),
      { ...NONE, blockingHook: true },
      fake.world,
    );
    const pi = fakeProgram(
      "pi",
      ProgramName.spelled("home-pi"),
      { ...NONE, blockingHook: true },
      fake.world,
    );
    const { runtime, kept } = listing(
      fake.world,
      [claude, pi],
      [fakeEntry(claude, HERE), fakeEntry(pi, HERE)],
      true,
    );
    const other = OTHER;
    const onClaude: Route = { ...STAND_IN, program: claude.name };
    const onPi: Route = { ...STAND_IN, program: pi.name };
    const both = await Promise.all([
      kept.launch({
        tendy: BUILDER,
        tools: ["files.give"],
        worktree: null,
        skills: [],
        brief: "",
        route: onClaude,
        home: onClaude,
        resume: null,
        history: "new",
      }),
      kept.launch({
        tendy: other,
        tools: ["files.give"],
        worktree: null,
        skills: [],
        brief: "",
        route: onPi,
        home: onPi,
        resume: null,
        history: "new",
      }),
    ]);
    expect(both.map((one) => one.kind)).toEqual(["launched", "launched"]);
    expect([
      claude.launches().map((plan) => plan.hook?.args.at(-1)),
      pi.launches().map((plan) => plan.hook?.args.at(-1)),
    ]).toEqual([["claude-code"], ["pi"]]);
    expect(
      kept
        .all()
        .map((run) => [run.tendy, run.plan.route.program, run.ended])
        .sort(),
    ).toEqual([
      [BUILDER, claude.name, null],
      [other, pi.name, null],
    ]);
    await runtime.dispose();
  });

  test("a launch on a program that is not listed, turned off or listed for another machine is refused by the program's name and why, and nothing is launched", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const off = fakeProgram(
      "claude-code",
      ProgramName.spelled("resting"),
      NONE,
      fake.world,
    );
    const far = fakeProgram(
      "pi",
      ProgramName.spelled("devbox-pi"),
      NONE,
      fake.world,
    );
    const listed = [
      fakeEntry(program, HERE),
      { ...fakeEntry(off, HERE), on: false },
      fakeEntry(far, "devbox" as MachineId),
    ];
    const { runtime, kept } = listing(
      fake.world,
      [program, off, far],
      listed,
      true,
    );
    const on = (name: string): Route => ({
      ...ONE,
      program: ProgramName.spelled(name),
    });
    const refused = await Promise.all(
      ["pi", "resting", "devbox-pi"].map((name) =>
        kept.launch({
          tendy: BUILDER,
          tools: ["files.give"],
          worktree: null,
          skills: [],
          brief: "",
          route: on(name),
          home: on(name),
          resume: null,
          history: "new",
        }),
      ),
    );
    expect(refused).toEqual([
      {
        kind: "refused",
        why: "the program pi is not listed: list it under Programs in the garden's settings",
      },
      {
        kind: "refused",
        why: "resting is turned off: turn it on under Programs in the garden's settings",
      },
      {
        kind: "refused",
        why: "Pi is listed for devbox, not for local, where this Tendy runs",
      },
    ]);
    expect([
      program.launches().length,
      off.launches().length,
      far.launches().length,
    ]).toEqual([0, 0, 0]);
    await runtime.dispose();
  });

  test("replacing a Tendy's run launches one on the new route resuming the same conversation, ends the old one as replaced and keeps home and the route it left", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, seen } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "build it",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    await settle(() => kept.live(BUILDER)?.token !== null);
    const first = kept.live(BUILDER)!;
    const oldToken = program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!;
    const tuned = { ...ONE, model: ModelId.spelled("alternate") };
    const moved = await kept.replace(BUILDER, tuned, CONVERSATION_HANDED);
    if (moved.kind !== "launched") throw new Error(moved.why);
    await settle(() => seen.some((event) => event.kind === "exited"));
    const plan = program.launches()[1]!;
    const now = kept.live(BUILDER)!;
    expect([
      plan.route,
      plan.resume,
      plan.cwd,
      plan.guidance.items.at(-1),
    ]).toEqual([
      tuned,
      { kind: "continue", token: first.token! },
      program.launches()[0]!.cwd,
      "Your brief: build it",
    ]);
    expect([
      now.id,
      now.built.home,
      now.leftFrom,
      kept.all().find((run) => run.id === first.id)?.ended?.why,
    ]).toEqual([moved.run, ONE, ONE, { kind: "replaced", by: moved.run }]);
    expect([
      kept.holder(oldToken),
      kept.holder(plan.mcp.env[TOKEN_VARIABLE]!),
    ]).toEqual([null, BUILDER]);
    const back = await kept.replace(BUILDER, ONE, CONVERSATION_HANDED);
    expect([
      back.kind,
      kept.live(BUILDER)?.built.home,
      kept.live(BUILDER)?.leftFrom,
    ]).toEqual(["launched", ONE, null]);
    await runtime.dispose();
  });

  test("a replacement onto its own program once it is turned off is refused, leaves the live run as it was and owes nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    let listed: readonly ProgramEntry[] = [fakeEntry(program, HERE)];
    const owed: Owed[] = [];
    const runtime = createDaemonRuntime();
    const kept = runs({
      withoutMcp: async () => [],
      project: async () => projectTaken(WITHOUT),
      world: fake.world,
      adapters: fakeAdapters(() => program),
      here: {
        machine: HERE,
        words: (one) => one,
        called: (kind) => ADAPTERS[kind].called,
      },
      entries: () => listed,
      spent: () => [],
      scope: runtime.scope("runs"),
      report: () => {},
      under: "/under",
      socket: installUnder("/under").socket,
      helper: HELPER,
      judge: noJudge,
      opened: (_tendy, _run, running) => {
        void (async () => {
          for await (const event of running.events()) void event;
        })();
      },
      fresh: async (tendy, why, folder) => {
        owed.push({ tendy, why, folder });
      },
      carry: () => {},
      answer: () => "all",
      noSignIn: async () => null,
    });
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    await settle(() => kept.live(BUILDER)?.token !== null);
    const before = kept.live(BUILDER)!;
    listed = [{ ...fakeEntry(program, HERE), on: false }];
    const turnedOff = await kept.replace(BUILDER, TWO, CONVERSATION_HANDED);
    expect([
      turnedOff,
      kept.live(BUILDER),
      program.launches().length,
      owed,
    ]).toEqual([
      {
        kind: "refused",
        why: "Claude Code is turned off: turn it on under Programs in the garden's settings",
      },
      before,
      1,
      [],
    ]);
    expect(
      (
        await kept.replace(
          TendyId.spelled("t-nobody"),
          TWO,
          CONVERSATION_HANDED,
        )
      ).kind,
    ).toBe("refused");
    await runtime.dispose();
  });

  test("a replacement onto another listed program launches it with no resume, ends the old run as replaced, and owes a hand-off naming both programs in the new run's folder", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const pi = fakeProgram(
      "pi",
      ProgramName.spelled("home-pi"),
      NONE,
      fake.world,
    );
    const { runtime, kept, owed } = listing(
      fake.world,
      [program, pi],
      [fakeEntry(program, HERE), fakeEntry(pi, HERE)],
      true,
    );
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "build it",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    await settle(() => kept.live(BUILDER)?.token !== null);
    const before = kept.live(BUILDER)!;
    const moved = await kept.replace(
      BUILDER,
      { ...TWO, program: pi.name },
      CONVERSATION_HANDED,
    );
    if (moved.kind !== "launched") throw new Error(moved.why);
    const plan = pi.launches()[0]!;
    expect([
      plan.resume,
      plan.guidance.items.at(-1),
      kept.all().find((run) => run.id === before.id)?.ended?.why,
      owed,
    ]).toEqual([
      null,
      "Your brief: build it",
      { kind: "replaced", by: moved.run },
      [
        {
          tendy: BUILDER,
          why: { kind: "moved", from: program.name, to: pi.name },
          folder: `/under/runs/${moved.run}`,
        },
      ],
    ]);
    await runtime.dispose();
  });

  test("a replacement before the program named its conversation launches fresh, owing a hand-off that says it was not named yet", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, owed } = composed(fake.world, program, false);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    const moved = await kept.replace(BUILDER, TWO, CONVERSATION_HANDED);
    if (moved.kind !== "launched") throw new Error(moved.why);
    expect([program.launches()[1]!.resume, owed]).toEqual([
      null,
      [
        {
          tendy: BUILDER,
          why: { kind: "unnamed", on: program.name },
          folder: `/under/runs/${moved.run}`,
        },
      ],
    ]);
    await runtime.dispose();
  });

  test("a launch holding another program's conversation starts fresh and owes a hand-off; one holding its own program's continues and owes nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, owed } = composed(fake.world, program, true);
    const away = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: {
        token: resumeToken("on-pi"),
        program: ProgramName.spelled("home-pi"),
        server: KEPT_SERVER,
      },
      history: "kept",
    });
    if (away.kind !== "launched") throw new Error(away.why);
    await kept.end(BUILDER, { kind: "tend" });
    const own = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: { ...ONE, model: null, effort: null },
      home: ONE,
      resume: HELD_ON_STAND_IN("on-stand-in"),
      history: "kept",
    });
    if (own.kind !== "launched") throw new Error(own.why);
    expect([program.launches().map((plan) => plan.resume), owed]).toEqual([
      [null, { kind: "continue", token: resumeToken("on-stand-in") }],
      [
        {
          tendy: BUILDER,
          why: {
            kind: "moved",
            from: ProgramName.spelled("home-pi"),
            to: program.name,
          },
          folder: `/under/runs/${away.run}`,
        },
      ],
    ]);
    await runtime.dispose();
  });

  test("a launch after going back to an earlier message starts the program fresh with no resume token, owing a hand-off that says it went back", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, owed } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    await kept.end(BUILDER, { kind: "tend" });
    const again = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "wentBack",
    });
    if (again.kind !== "launched") throw new Error(again.why);
    expect([program.launches()[1]!.resume, owed]).toEqual([
      null,
      [
        {
          tendy: BUILDER,
          why: { kind: "wentBack" },
          folder: `/under/runs/${again.run}`,
        },
      ],
    ]);
    await runtime.dispose();
  });

  test("a forked launch of a conversation on its own program forks it and owes no hand-off; one holding another program's conversation, or none, is refused and launches nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, fork: true },
      fake.world,
    );
    const { runtime, kept, owed } = composed(fake.world, program, true);
    const away = await kept.launch({
      tendy: OTHER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: {
        token: resumeToken("on-pi"),
        program: ProgramName.spelled("home-pi"),
        server: KEPT_SERVER,
      },
      history: "forked",
    });
    const none = await kept.launch({
      tendy: OTHER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "forked",
    });
    const forked = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("the-starters"),
      history: "forked",
    });
    if (forked.kind !== "launched") throw new Error(forked.why);
    expect([
      away,
      none,
      program.launches().map((plan) => plan.resume),
      owed,
    ]).toEqual([
      {
        kind: "refused",
        why: "a conversation is one program's: this one is home-pi's, and the launch runs on stand-in",
      },
      { kind: "refused", why: "there is no conversation to fork" },
      [{ kind: "fork", token: resumeToken("the-starters") }],
      [],
    ]);
    await runtime.dispose();
  });

  test("a forked launch the program refuses is refused in its words, and is not launched again fresh", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, owed } = composed(fake.world, program, true);
    const forked = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("the-starters"),
      history: "forked",
    });
    expect([
      forked,
      program.launches().length,
      kept.live(BUILDER),
      owed,
    ]).toEqual([
      {
        kind: "refused",
        why: "stand-in did not start: stand-in does not fork",
      },
      0,
      null,
      [],
    ]);
    await runtime.dispose();
  });

  test("a launch holding no conversation owes a hand-off only for a Tendy that has a history: a new Tendy owes none, a relaunch one saying its program had not named it", async () => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const { runtime, kept, owed } = composed(fake.world, program, true);
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    const none = [...owed];
    await kept.end(BUILDER, { kind: "tend" });
    const again = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "kept",
    });
    if (again.kind !== "launched") throw new Error(again.why);
    expect([none, owed]).toEqual([
      [],
      [
        {
          tendy: BUILDER,
          why: { kind: "unnamed", on: program.name },
          folder: `/under/runs/${again.run}`,
        },
      ],
    ]);
    await runtime.dispose();
  });

  test("a launch asked to continue that the program refuses is launched once more, fresh, owing a hand-off that says why; refused fresh too, it is refused", async () => {
    const fake = fakeWorld(FAKE_START);
    const inner = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    let freshWorks = true;
    const program: Program = {
      ...inner,
      launch: async (plan, signal) => {
        if (plan.resume !== null)
          return { kind: "invalid", why: "no conversation found" };
        return freshWorks
          ? inner.launch(plan, signal)
          : { kind: "invalid", why: "not today" };
      },
    };
    const { runtime, kept, owed } = composed(fake.world, program, true);
    const launched = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("lost"),
      history: "kept",
    });
    if (launched.kind !== "launched") throw new Error(launched.why);
    expect([inner.launches().map((plan) => plan.resume), owed]).toEqual([
      [null],
      [
        {
          tendy: BUILDER,
          why: {
            kind: "unreopened",
            on: inner.name,
            why: "no conversation found",
          },
          folder: `/under/runs/${launched.run}`,
        },
      ],
    ]);
    await kept.end(BUILDER, { kind: "tend" });
    freshWorks = false;
    const refused = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("lost"),
      history: "kept",
    });
    expect([refused, inner.launches().length, owed.length]).toEqual([
      { kind: "refused", why: "stand-in did not start: not today" },
      1,
      1,
    ]);
    await runtime.dispose();
  });

  for (const [how, answer, opensNew] of [
    ["says its conversation is lost", "lost", true],
    ["does not start for another reason", "missing", false],
    ["ends before its first turn", "ends", true],
  ] as const)
    test(`where a program tells a lost conversation from any other failure, one that ${how} ${opensNew ? "is launched once more, fresh" : "keeps its conversation for another try"}`, async () => {
      const fake = fakeWorld(FAKE_START);
      const inner = fakeProgram(
        "claude-code",
        ProgramName.spelled("stand-in"),
        { ...NONE, tellsLost: true },
        fake.world,
      );
      const ends: Running = {
        deliver: async () => ({ kind: "gone" }),
        stop: async () => ({ kind: "nothing-running" }),
        answer: async () => ({ kind: "not-waiting", why: "it asks nothing" }),
        recheckBackground: async () => {},
        compact: async () => ({ kind: "gone" }),
        events: async function* () {
          yield { kind: "exited", code: 1 };
        },
      };
      const program: Program = {
        ...inner,
        launch: async (plan, signal) => {
          if (plan.resume === null) return inner.launch(plan, signal);
          return answer === "ends"
            ? { kind: "running", running: ends }
            : { kind: answer, why: "its own words" };
        },
      };
      const { runtime, kept, owed, uses, wentOn } = composed(
        fake.world,
        program,
        true,
      );
      uses.push(WITHOUT, null);
      const first = await kept.launch({
        tendy: BUILDER,
        tools: ["files.give"],
        worktree: null,
        skills: [],
        brief: "",
        route: ONE,
        home: ONE,
        resume: HELD_ON_STAND_IN("kept"),
        history: "kept",
      });
      await settle(() => false);
      expect([
        inner.launches().map((plan) => plan.resume),
        owed.length,
        wentOn(),
        first.kind === "refused" && first.why,
      ]).toEqual([
        opensNew ? [null] : [],
        opensNew ? 1 : 0,
        opensNew ? 1 : 0,
        answer === "missing" && "stand-in did not start: its own words",
      ]);
      await runtime.dispose();
    });

  test("a run asked to continue that exits before its first turn is launched once more, fresh, owing a hand-off; a fresh run that exits so is not", async () => {
    const fake = fakeWorld(FAKE_START);
    const inner = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    let before: readonly ProgramEvent[] = [];
    const dying = (plan: LaunchPlan): Running => ({
      deliver: async () => ({ kind: "gone" }),
      stop: async () => ({ kind: "nothing-running" }),
      answer: async () => ({
        kind: "not-waiting",
        why: "stand-in asks nothing",
      }),
      recheckBackground: async () => {},
      compact: async () => ({ kind: "gone" }),
      events: async function* () {
        yield {
          kind: "launched",
          launched: {
            guidance: "",
            toolsAt: "",
            mcp: plan.mcp,
            hook: plan.hook,
          },
        };
        yield* before;
        yield { kind: "exited", code: 1 };
      },
    });
    let fresh: "dies" | "lives" = "lives";
    const program: Program = {
      ...inner,
      launch: async (plan, signal) => {
        if (plan.resume !== null || fresh === "dies")
          return { kind: "running", running: dying(plan) };
        return inner.launch(plan, signal);
      },
    };
    const { runtime, kept, owed } = composed(fake.world, program, true);
    const first = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("lost"),
      history: "kept",
    });
    if (first.kind !== "launched") throw new Error(first.why);
    await settle(
      () => kept.live(BUILDER) !== null && kept.live(BUILDER)!.id !== first.run,
    );
    const now = kept.live(BUILDER)!;
    expect([
      kept.all().find((run) => run.id === first.run)?.ended?.why,
      now.plan.resume,
      owed,
    ]).toEqual([
      { kind: "exited", code: 1 },
      null,
      [
        {
          tendy: BUILDER,
          why: {
            kind: "unreopened",
            on: inner.name,
            why: "it ended before its first turn",
          },
          folder: `/under/runs/${now.id}`,
        },
      ],
    ]);
    await kept.end(BUILDER, { kind: "tend" });
    fresh = "dies";
    const plain = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    if (plain.kind !== "launched") throw new Error(plain.why);
    await settle(() => kept.live(BUILDER) === null);
    await settle(() => false);
    expect([kept.all().length, kept.live(BUILDER), owed.length]).toEqual([
      3,
      null,
      1,
    ]);
    before = [{ kind: "own-turn-started" }];
    const turned = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("found"),
      history: "kept",
    });
    if (turned.kind !== "launched") throw new Error(turned.why);
    await settle(() => kept.live(BUILDER) === null);
    await settle(() => false);
    expect([kept.all().length, owed.length]).toEqual([4, 1]);
    await runtime.dispose();
  });

  test("the fresh conversation a failed reopen starts is carried once its hand-off is owed, so the words that waited for it go", async () => {
    const fake = fakeWorld(FAKE_START);
    const inner = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const dying = (plan: LaunchPlan): Running => ({
      deliver: async () => ({ kind: "gone" }),
      stop: async () => ({ kind: "nothing-running" }),
      answer: async () => ({
        kind: "not-waiting",
        why: "stand-in asks nothing",
      }),
      recheckBackground: async () => {},
      compact: async () => ({ kind: "gone" }),
      events: async function* () {
        yield {
          kind: "launched",
          launched: {
            guidance: "",
            toolsAt: "",
            mcp: plan.mcp,
            hook: plan.hook,
          },
        };
        yield { kind: "exited", code: 1 };
      },
    });
    const program: Program = {
      ...inner,
      launch: async (plan, signal) =>
        plan.resume !== null
          ? { kind: "running", running: dying(plan) }
          : inner.launch(plan, signal),
    };
    const { runtime, kept, carried } = composed(fake.world, program, true);
    const first = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("lost"),
      history: "kept",
    });
    if (first.kind !== "launched") throw new Error(first.why);
    await settle(() => carried.length > 0);
    expect(carried).toEqual([{ tendy: BUILDER, owedBefore: 1 }]);
    await runtime.dispose();
  });

  test("a run asked to continue is being launched again from the moment its program is seen to exit before its first turn, so words that come then wait for the new conversation", async () => {
    const fake = fakeWorld(FAKE_START);
    const inner = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const closing = Promise.withResolvers<void>();
    const dying = (plan: LaunchPlan): Running => ({
      deliver: async () => ({ kind: "gone" }),
      stop: async () => ({ kind: "nothing-running" }),
      answer: async () => ({
        kind: "not-waiting",
        why: "stand-in asks nothing",
      }),
      recheckBackground: async () => {},
      compact: async () => ({ kind: "gone" }),
      events: async function* () {
        yield {
          kind: "launched",
          launched: {
            guidance: "",
            toolsAt: "",
            mcp: plan.mcp,
            hook: plan.hook,
          },
        };
        yield { kind: "exited", code: 1 };
        await closing.promise;
      },
    });
    const program: Program = {
      ...inner,
      launch: async (plan, signal) =>
        plan.resume !== null
          ? { kind: "running", running: dying(plan) }
          : inner.launch(plan, signal),
    };
    const { runtime, kept, handed } = composed(fake.world, program, false);
    const first = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("lost"),
      history: "kept",
    });
    if (first.kind !== "launched") throw new Error(first.why);
    const events = handed[0]!.events()[Symbol.asyncIterator]();
    const seen = [
      (await events.next()).value?.kind,
      (await events.next()).value?.kind,
    ];
    const launching = kept.launching(BUILDER);
    closing.resolve();
    await events.next();
    if (launching !== null) await launching;
    expect([
      seen,
      launching !== null,
      kept.live(BUILDER)?.id !== first.run,
      kept.live(BUILDER)?.plan.resume,
    ]).toEqual([["launched", "exited"], true, true, null]);
    await runtime.dispose();
  });

  test("a run asked to continue is being launched again from the moment its program refuses words as gone before its first turn, though its exit is not yet seen", async () => {
    const fake = fakeWorld(FAKE_START);
    const inner = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      fake.world,
    );
    const exiting = Promise.withResolvers<void>();
    const dying = (plan: LaunchPlan): Running => ({
      deliver: async () => ({ kind: "gone" }),
      stop: async () => ({ kind: "nothing-running" }),
      answer: async () => ({
        kind: "not-waiting",
        why: "stand-in asks nothing",
      }),
      recheckBackground: async () => {},
      compact: async () => ({ kind: "gone" }),
      events: async function* () {
        yield {
          kind: "launched",
          launched: {
            guidance: "",
            toolsAt: "",
            mcp: plan.mcp,
            hook: plan.hook,
          },
        };
        await exiting.promise;
        yield { kind: "exited", code: 1 };
      },
    });
    const program: Program = {
      ...inner,
      launch: async (plan, signal) =>
        plan.resume !== null
          ? { kind: "running", running: dying(plan) }
          : inner.launch(plan, signal),
    };
    const { runtime, kept, handed } = composed(fake.world, program, false);
    const first = await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: HELD_ON_STAND_IN("lost"),
      history: "kept",
    });
    if (first.kind !== "launched") throw new Error(first.why);
    const events = handed[0]!.events()[Symbol.asyncIterator]();
    const seen = [(await events.next()).value?.kind];
    const before = kept.launching(BUILDER);
    const refused = await handed[0]!.deliver({
      text: "on b",
      mode: "prompt",
      attachments: [],
      pointed: [],
    });
    const launching = kept.launching(BUILDER);
    exiting.resolve();
    await events.next();
    await events.next();
    if (launching !== null) await launching;
    expect([
      seen,
      before,
      refused,
      launching !== null,
      kept.live(BUILDER)?.id !== first.run,
      kept.live(BUILDER)?.plan.resume,
    ]).toEqual([["launched"], null, { kind: "gone" }, true, true, null]);
    await runtime.dispose();
  });

  test("a program in its own process group is ended with the daemon (R-637)", async () => {
    const world = realWorld();
    const under = await mkdtemp(join(tmpdir(), "tend-runs-"));
    folders.push(under);
    const groups: Group[] = [];
    const sleeper: Program = {
      ...fakeProgram(
        "claude-code",
        ProgramName.spelled("sleeper"),
        NONE,
        world,
      ),
      launch: async (plan, signal) => {
        const started = await world.processes.group(
          command(Bun.which("sleep") ?? "/bin/sleep", ["600"], plan.cwd),
        );
        if (started.kind !== "started")
          return { kind: "missing", why: started.kind };
        groups.push(started.group);
        const ended = new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        );
        return {
          kind: "running",
          running: {
            deliver: async () => ({ kind: "taken" }),
            stop: async () => ({ kind: "nothing-running" }),
            answer: async () => ({
              kind: "not-waiting",
              why: "sleeper asks nothing",
            }),
            recheckBackground: async () => {},
            compact: async () => ({ kind: "gone" }),
            events: async function* () {
              await ended;
              await started.group.kill();
            },
          },
        };
      },
    };
    const runtime = createDaemonRuntime();
    const kept = runs({
      withoutMcp: async () => [],
      project: async () => projectTaken(WITHOUT),
      world,
      adapters: fakeAdapters(() => sleeper),
      here: {
        machine: HERE,
        words: (one) => one,
        called: (kind) => ADAPTERS[kind].called,
      },
      entries: () => [fakeEntry(sleeper, HERE)],
      spent: () => [],
      scope: runtime.scope("runs"),
      report: () => {},
      under,
      socket: installUnder(under).socket,
      helper: HELPER,
      judge: noJudge,
      opened: (_tendy, _run, running) => {
        void (async () => {
          for await (const event of running.events()) void event;
        })();
      },
      fresh: async () => {},
      carry: () => {},
      answer: () => "all",
      noSignIn: async () => null,
    });
    await kept.launch({
      tendy: BUILDER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: { ...STAND_IN, program: ProgramName.spelled("sleeper") },
      home: { ...STAND_IN, program: ProgramName.spelled("sleeper") },
      resume: null,
      history: "new",
    });
    const pgid = groups[0]!.id.pgid;
    const aliveBefore = (() => {
      try {
        return process.kill(-pgid, 0);
      } catch {
        return false;
      }
    })();
    await runtime.dispose();
    const exit = await groups[0]!.wait();
    expect([aliveBefore, exit]).toEqual([true, { kind: "signal", signal: 9 }]);
  });
});

const ROLE = {
  name: SkillName.spelled("role"),
  body: '---\nname: role\ndescription: "You are a Gardener."\n---\n\nYou are a Gardener: start a Tendy for each piece of work.',
};

describe("the first words a launch plan carries", () => {
  const firstOf = async (
    answer: ProgramTools,
    skills: readonly (typeof ROLE)[],
  ) => {
    const fake = fakeWorld(FAKE_START);
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      { ...NONE, holdsNone: true },
      fake.world,
    );
    const { runtime, kept, answers } = composed(fake.world, program, true);
    answers.set(BUILDER, answer);
    await kept.launch({
      tendy: BUILDER,
      tools: [],
      worktree: null,
      skills,
      brief: "",
      route: STAND_IN,
      home: STAND_IN,
      resume: null,
      history: "new",
    });
    await runtime.dispose();
    return program.launches()[0]!;
  };

  test("a role file gets one instruction to read it and no second copy of its rules", async () => {
    const plan = await firstOf("all", [ROLE]);
    expect([plan.guidance.items, plan.skills]).toEqual([
      ["Read the `role` skill before your first action."],
      [ROLE],
    ]);
  });

  test("no opening and no brief means no launch instructions", async () => {
    expect((await firstOf("all", [])).guidance.items).toEqual([]);
  });

  test("a role without program tools gets the opening itself, with no pointer or file", async () => {
    const plan = await firstOf("none", [ROLE]);
    expect([plan.guidance.items, plan.skills]).toEqual([
      ["You are a Gardener: start a Tendy for each piece of work."],
      [],
    ]);
  });
});

test("switching to an API key on the same program hands off without resuming the subscription session", async () => {
  const fake = fakeWorld(FAKE_START);
  const program = fakeProgram("claude-code", ONE.program, NONE, fake.world);
  const { runtime, kept } = composed(fake.world, program, true);
  try {
    const launched = await kept.launch({
      tendy: BUILDER,
      tools: [],
      worktree: null,
      skills: [],
      brief: "",
      route: ONE,
      home: ONE,
      resume: null,
      history: "new",
    });
    expect(launched.kind).toBe("launched");
    await settle(() => kept.live(BUILDER)?.token !== null);
    const moved = await kept.replace(
      BUILDER,
      {
        ...ONE,
        credential: { kind: "tag", name: CredentialName.spelled("api.eu") },
      },
      CONVERSATION_HANDED,
    );
    expect(moved.kind).toBe("launched");
    expect(program.launches()[1]?.resume).toBeNull();
  } finally {
    await kept.end(BUILDER, { kind: "tend" });
    await runtime.dispose();
  }
});
