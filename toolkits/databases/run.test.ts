import { describe, expect, test } from "bun:test";
import { defineRole, type Answer, type Json, type Tend } from "tend";
import { garden } from "tend/testing";

import { commandJudge, refusing } from "../safety-rules/fixtures";
import resources from "../resources/index";
import databases from "./index";

const worker = defineRole({
  id: "worker",
  tools: ["databases.lease", "databases.release", "databases.run"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const output = (code: number, said: string) => ({
  kind: "ends" as const,
  output: {
    exit: { kind: "code" as const, code },
    stdout: new TextEncoder().encode(said),
    stderr: new Uint8Array(),
  },
});

const settle = async (until: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 5_000 && !until(); turn += 1)
    await Promise.resolve();
};

const fixture = () => {
  type Call = NonNullable<Tend["resources"]>;
  const asked: string[] = [];
  let active = true;
  let projectChanged = false;
  const record = () => ({
    ...(projectChanged ? { projectChanged } : {}),
    id: "l-11223344",
    owner,
    variant: "db",
    state: "ready",
    keep: false,
    position: null,
    reason: null,
    port: 19000,
    outputs: { DATABASE_URL: "postgres://localhost:19000/db" },
  });
  const client: Call = async (name) => {
    if (name === "saved")
      return active
        ? [{ id: "l-11223344", state: "ready", variant: "db", launch: {} }]
        : [];
    asked.push(name);
    if (name === "held") return active ? [record()] : [];
    if (name === "release") {
      active = false;
      return [];
    }
    return record();
  };
  const judge = commandJudge();
  const g = garden({
    toolkits: [resources, databases, judge.toolkit],
    roles: [worker],
    resources: (key) => (key === "databases" ? client : undefined),
  });
  const w = g.wear("worker");
  if (w.caller.who.kind !== "tendy") throw new Error("no owner");
  const owner = w.caller.who.tendy;
  const entry = g.roster.roster().entries.find((one) => one.id === owner)!;
  g.roster.put({ ...entry, worktree: "/work/" + owner });
  const shells = () =>
    g.world.processes
      .ran()
      .filter((one) => one.program === "/bin/sh")
      .map((one) => [one.cwd, ...one.args]);
  return {
    g,
    w,
    owner,
    judge,
    shells,
    held: () => active,
    projectChanges: () => {
      projectChanged = true;
    },
    released: () => asked.filter((name) => name === "release").length,
  };
};

const doneOf = (answer: Answer): Record<string, Json> => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return answer.done as Record<string, Json>;
};

describe("databases.run", () => {
  test("a pass with released gives the database back in the same call and says so", async () => {
    const { g, w, owner, shells, held } = fixture();
    g.world.processes.scriptArgs(
      "/bin/sh",
      ["-c", "bun test 'a b'"],
      output(0, "3 pass\n"),
    );
    const ran = doneOf(
      await w.call("databases.run", {
        command: ["bun", "test", "a b"],
        passed: "released",
      }),
    );
    expect([shells(), ran.exit, ran.stdout, ran.lease, held()]).toEqual([
      [["/work/" + owner, "-c", "bun test 'a b'"]],
      { kind: "code", code: 0 },
      "3 pass\n",
      "released",
      false,
    ]);
  });

  test("a pass with kept keeps the database", async () => {
    const { g, w, held, released } = fixture();
    g.world.processes.scriptArgs(
      "/bin/sh",
      ["-c", "bun test"],
      output(0, "ok\n"),
    );
    const ran = doneOf(
      await w.call("databases.run", {
        command: ["bun", "test"],
        passed: "kept",
      }),
    );
    expect([ran.lease, held(), released()]).toEqual(["kept", true, 0]);
  });

  test("a run says that the project changed since its database was made, whether it failed or passed and whether the database is kept or given back", async () => {
    const answers = async (code: number, passed: "kept" | "released") => {
      const { g, w, projectChanges } = fixture();
      g.world.processes.scriptArgs(
        "/bin/sh",
        ["-c", "bun test"],
        output(code, "done\n"),
      );
      const run = async () =>
        doneOf(
          await w.call("databases.run", { command: ["bun", "test"], passed }),
        );
      const before = code === 0 && passed === "released" ? null : await run();
      projectChanges();
      const after = await run();
      return [
        before?.projectChanged === true,
        after.projectChanged,
        after.lease,
        after.note,
      ];
    };
    const kept = expect.stringContaining("give it back with databases.release");
    expect([
      await answers(1, "kept"),
      await answers(0, "kept"),
      await answers(0, "released"),
    ]).toEqual([
      [false, true, "kept", kept],
      [false, true, "kept", kept],
      [
        false,
        true,
        "released",
        "The project changed since that database was made, so this ran without the newer migrations, seeds and settings. Ask again with databases.lease for a fresh one, and run it there.",
      ],
    ]);
  });

  test("a failure with released keeps the database and says why", async () => {
    const { g, w, held, released } = fixture();
    g.world.processes.scriptArgs(
      "/bin/sh",
      ["-c", "bun test"],
      output(1, "1 fail\n"),
    );
    const ran = doneOf(
      await w.call("databases.run", {
        command: ["bun", "test"],
        passed: "released",
      }),
    );
    expect([
      ran.exit,
      ran.lease,
      String(ran.why).includes("failed"),
      held(),
      released(),
    ]).toEqual([{ kind: "code", code: 1 }, "kept", true, true, 0]);
  });

  test("a command Safety refuses runs nothing, and the database is kept", async () => {
    const { w, judge, shells, held, released } = fixture();
    judge.rules.now = () => refusing("not this one");
    const ran = await w.call("databases.run", {
      command: ["bun", "test"],
      passed: "released",
    });
    expect([
      ran.kind,
      ran.kind === "refused" && ran.refusal.why.includes("is kept"),
      shells(),
      held(),
      released(),
    ]).toEqual(["refused", true, [], true, 0]);
  });

  test("a command that runs past its deadline is stopped, runs nothing more, and the database is kept", async () => {
    const { g, w, shells, held, released } = fixture();
    g.world.processes.scriptArgs("/bin/sh", ["-c", "bun test"], {
      kind: "runs",
    });
    const ran = w.call("databases.run", {
      command: ["bun", "test"],
      passed: "released",
    });
    await settle(() => shells().length > 0);
    g.clock.advance(60_000);
    const answer = await ran;
    expect([answer.kind, shells().length, held(), released()]).toEqual([
      "refused",
      1,
      true,
      0,
    ]);
  });

  test("the command does not inherit a database address from Tend's own environment, so only the lease's env files can point it at one", async () => {
    const { g, w, shells } = fixture();
    g.choose("databases.checkout", {
      envFile: ".env",
      env: { SUPABASE_DB_URL: "{dbUrl}" },
      otherEnvFiles: {
        "apps/web/.env.local": { APP_DATABASE_URL: "{dbUrl:app_user}" },
      },
      seed: [],
      seedNeeds: "db",
      seedRequires: "",
    });
    for (const [name, value] of [
      ["DATABASE_URL", "postgres://shared/db"],
      ["PGHOST", "shared"],
      ["PGPASSWORD", "secret"],
      ["SUPABASE_DB_URL", "postgres://shared/db"],
      ["APP_DATABASE_URL", "postgres://shared/db"],
      ["SUPABASE_SERVICE_ROLE_KEY", "shared"],
      ["HOME", "/home/me"],
    ] as const)
      g.world.env.set(name, value);
    g.world.processes.scriptArgs(
      "/bin/sh",
      ["-c", "bun test"],
      output(0, "ok\n"),
    );
    await w.call("databases.run", { command: ["bun", "test"], passed: "kept" });
    expect([
      shells().length,
      g.world.processes.ran().find((one) => one.program === "/bin/sh")?.env,
    ]).toEqual([1, [["HOME", "/home/me"]]]);
  });

  test("the answer keeps only the end of a long output", async () => {
    const { g, w } = fixture();
    const long = "x".repeat(200_000) + "the end\n";
    g.world.processes.scriptArgs(
      "/bin/sh",
      ["-c", "bun test"],
      output(1, long),
    );
    const ran = doneOf(
      await w.call("databases.run", {
        command: ["bun", "test"],
        passed: "kept",
      }),
    );
    expect([
      String(ran.stdout).endsWith("the end\n"),
      String(ran.stdout).length < long.length,
      ran.cut === null,
    ]).toEqual([true, true, false]);
  });

  test("two runs on one database run one after the other, and a release waits for both", async () => {
    const { g, w, shells, released } = fixture();
    g.world.processes.scriptArgs("/bin/sh", ["-c", "bun test a"], {
      kind: "runs",
    });
    g.world.processes.scriptArgs(
      "/bin/sh",
      ["-c", "bun test b"],
      output(0, "b\n"),
    );
    const first = w.call("databases.run", {
      command: ["bun", "test", "a"],
      passed: "kept",
    });
    const second = w.call("databases.run", {
      command: ["bun", "test", "b"],
      passed: "kept",
    });
    const release = w.call("databases.release", {});
    await settle(() => shells().length > 1);
    const whileFirst = [shells().map((one) => one.at(-1)), released()];
    g.world.processes.scriptArgs(
      "/bin/sh",
      ["-c", "bun test a"],
      output(0, "a\n"),
    );
    const answers = [doneOf(await first), doneOf(await second)];
    await release;
    expect([
      whileFirst,
      shells().map((one) => one.at(-1)),
      answers.map((one) => one.stdout),
      released(),
    ]).toEqual([
      [["bun test a"], 0],
      ["bun test a", "bun test b"],
      ["a\n", "b\n"],
      1,
    ]);
  });

  test("an empty command runs nothing", async () => {
    const { w, shells } = fixture();
    const ran = await w.call("databases.run", { command: [], passed: "kept" });
    expect([ran.kind, shells()]).toEqual(["refused", []]);
  });
});
