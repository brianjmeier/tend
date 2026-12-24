import { describe, expect, test } from "bun:test";
import { defineRole, type Answer, type Json, type Tend } from "tend";
import { garden } from "tend/testing";

import { commandJudge } from "../safety-rules/fixtures";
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
  const record = () => ({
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
    toolkits: [databases, judge.toolkit],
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
    shells,
    held: () => active,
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

  test("the answer keeps only the end of a long output", async () => {
    const { g, w } = fixture();
    const long = "x".repeat(20_000) + "the end\n";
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
