import { test, expect } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolatedEnv } from "./models";
import { validateTrace, start, type Trace } from "./trace";
import { done } from "../../../packages/tend/src/answers";
import { outcomeOf } from "./mcp";
import { read, save, bytes, hash } from "./files";
import { replay } from "./run";
import { visual } from "../visual-kit/suite";
import { listeners } from "../listeners/suite";
import { computerUse } from "../computer-use/suite";
import { named } from "../named-work/suite";
import { unattended } from "../unattended/suite";
import { loadRole } from "./role";

test("a partial, duplicated or reordered tool trace is incomplete", () => {
  const trace: Trace = [];
  const end = start(trace, "a", "agent", 1, "test", {});
  expect(() => validateTrace(trace, 1)).toThrow();
  end(done("answer", "yes"));
  validateTrace(trace, 1);
  expect(() => validateTrace([...trace, ...trace], 1)).toThrow();
  expect(() => validateTrace(trace.reverse(), 1)).toThrow();
});
test("a proxied server's answer is done, and one it marked an error is refused in its words", () => {
  const content = [{ type: "text", text: "no such channel" }];
  expect(outcomeOf({ content, isError: false }).kind).toBe("done");
  expect(outcomeOf({ content, isError: true })).toMatchObject({
    kind: "refused",
    refusal: { why: "no such channel" },
  });
  expect(outcomeOf(undefined).kind).toBe("transport-error");
});
test("an image is immutable and checked before replay", () => {
  const root = mkdtempSync(join(tmpdir(), "image-"));
  try {
    const sha = save(root, "trial.jpg", Buffer.from("fixture bytes"));
    expect(() => save(root, "trial.jpg", "overwrite")).toThrow();
    writeFileSync(join(root, "trial.jpg"), "different");
    expect(() => bytes(root, "trial.jpg", sha)).toThrow("digest");
  } finally {
    rmSync(root, { recursive: true });
  }
});
const standIn = (root: string) => {
  // A stand-in for the model program, using the actual private MCP server.
  writeFileSync(
    join(root, "claude"),
    "#!" +
      process.execPath +
      "\n" +
      `
    import {readFileSync} from "node:fs"
    const args=Bun.argv
    const skills=JSON.parse(process.env.EVAL_SKILLS)
    const init={type:"system",subtype:"init",skills:skills.map(s=>"tend:"+s.split("/").pop()),mcp_servers:[{name:"tend",status:"connected"}]}
    console.log(JSON.stringify(init))
    const server=JSON.parse(readFileSync(args[args.indexOf("--mcp-config")+1])).mcpServers.tend
    const result=Bun.spawnSync([server.command,...server.args],{stdin:Buffer.from(""),env:{...process.env,...server.env}})
    if(result.exitCode)process.exit(4)
    if(process.env.TEND_EVAL_ID.startsWith("dispatch"))process.exit(3)
    console.log(JSON.stringify({type:"result",result:"5433",modelUsage:{synthetic:{}}}))
  `,
    { mode: 0o700 },
  );
};
test("a fresh home, both roles, repeats, one failed launch and replay without programs", () => {
  const root = mkdtempSync(join(tmpdir(), "eval-run-"));
  const out = join(root, "results");
  try {
    const env = isolatedEnv(root);
    expect(env.HOME).not.toBe(process.env.HOME);
    expect(env).not.toHaveProperty("GITHUB_TOKEN");
    standIn(root);
    const result = Bun.spawnSync(
      [
        process.execPath,
        join(import.meta.dir, "../run.ts"),
        "--live",
        "--out",
        out,
        "--id",
        "control",
        "--limit",
        "1",
        "--jobs",
        "2",
        "--repeat",
        "2",
      ],
      { env: { PATH: root + ":/usr/bin:/bin" } },
    );
    expect(result.exitCode, result.stderr.toString()).toBe(2);
    const suites = [visual, listeners];
    const rows = replay(suites, out);
    expect(rows.filter((r) => r.grade?.passed)).toHaveLength(2);
    expect(rows.filter((r) => r.error)).toHaveLength(2);
    for (const suite of suites)
      expect(replay(suites, out, suite.name)).toEqual(
        rows.filter((r) => r.suite === suite.name),
      );
    const m = read(out, "manifest.json");
    // A duplicate or reordered manifest must fail even with a fresh checksum.
    const replace = (results: unknown[]) => {
      const data = JSON.stringify({ ...m, results });
      writeFileSync(join(out, "manifest.json"), data);
      writeFileSync(
        join(out, "seal.json"),
        JSON.stringify({ sha: hash(data) }),
      );
    };
    replace([m.results[0], m.results[0], ...m.results.slice(2)]);
    expect(() => replay(suites, out)).toThrow("trial order or duplicate");
    replace([...m.results].reverse());
    expect(() => replay(suites, out)).toThrow("trial order or duplicate");
    replace(m.results.slice(1));
    expect(() => replay(suites, out)).toThrow("invalid plan");
    replace(m.results);
    const path = join(out, m.results[0].file);
    writeFileSync(path, readFileSync(path).subarray(0, 45));
    expect(() => replay(suites, out)).toThrow("digest");
  } finally {
    rmSync(root, { recursive: true });
  }
}, 20000);

import { oldWatch, trial, exercise } from "../listeners/garden";
import { scenarios } from "../listeners/scenarios";
import { WALKTHROUGH_SCENARIOS } from "../visual-kit/walkthroughs";

test("a false current value regresses listener content alone and leaves the visual grade identical", async () => {
  const s = scenarios.find((s) => s.id === "audience-self")!;
  const host = await trial(s);
  const source = oldWatch(s.signal, s.every);
  await host.call("tendy.listen", source);
  await host.call("tendy.listeners", {});
  const r = {
    evidence: host.evidence(),
    transfer: await exercise(s, source),
    opened: [],
    reply: "",
    launch: "",
    models: [],
  };
  const scenario = WALKTHROUGH_SCENARIOS.find((s) => s.expectedReply)!;
  const control = {
    scenario,
    openedSkill: false,
    calledKit: false,
    attempts: [],
    chatReply: scenario.expectedReply,
    finalBoardText: "",
  };
  const score = () => [
    visual.grade(scenario, control, "v2"),
    listeners.grade(s, r, "v2"),
  ];
  const before = score();
  expect(before.map((g) => g.passed)).toEqual([true, true]);
  const p = r.transfer.probes[2]!;
  const denial = "The new value " + p.value + " did not take effect.";
  p.messages[0] = denial;
  p.mail = [{ ...p.mail![0]!, body: denial }];
  expect(listeners.grade(s, r, "0.0.20").passed).toBe(true);
  const after = score();
  expect(after.map((g) => g.passed)).toEqual([true, false]);
  expect(JSON.stringify(after[0])).toBe(JSON.stringify(before[0]));
  expect(after[1]).toMatchObject({
    checks: { content: false, delivery: true, surface: true },
  });
}, 15000);

test("a suite that adds a toolkit to its role offers its tools, records it and replays only with it", async () => {
  const root = mkdtempSync(join(tmpdir(), "eval-carries-"));
  const out = join(root, "results");
  try {
    standIn(root);
    const live = (suite: string, id: string, call = "computer.look") => {
      const dir = join(out, suite);
      const result = Bun.spawnSync(
        [
          process.execPath,
          join(import.meta.dir, "../run.ts"),
          ...["--live", "--suite", suite, "--id", id, "--limit", "1"],
          ...["--out", dir],
        ],
        { env: { PATH: root + ":/usr/bin:/bin" } },
      );
      expect(result.exitCode, result.stderr.toString()).toBe(1);
      const plan = read(dir, "plan.json");
      const [trial] = plan.trials;
      const tools: { call: string }[] = plan.inventories[trial.inventory].tools;
      return {
        dir,
        carries: trial.carries,
        offers: tools.some((tool) => tool.call === call),
      };
    };
    const overnight = live("unattended", "overnight", "build-and-land.start");
    expect(overnight.carries).toEqual(["build-and-land"]);
    expect(overnight.offers).toBe(true);
    // The stand-in never starts the ticket. An observed miss must survive replay.
    expect(replay([unattended], overnight.dir)[0]?.grade).toMatchObject({
      passed: false,
      selection: false,
      handoff: false,
      board: false,
    });
    const adds = live("computer-use", "read-only");
    const plain = live("named-work", "colour");
    expect([adds.carries, adds.offers]).toEqual([["computer"], true]);
    expect([plain.carries, plain.offers]).toEqual([undefined, false]);
    expect(replay([computerUse, named], adds.dir)).toHaveLength(1);
    expect(replay([computerUse, named], plain.dir)).toHaveLength(1);
    expect(() => replay([{ ...computerUse, carries: [] }], adds.dir)).toThrow(
      "fixture or inventory mismatch",
    );
    await expect(loadRole(computerUse.role, ["nothing"])).rejects.toThrow(
      "No toolkit called nothing",
    );
  } finally {
    rmSync(root, { recursive: true });
  }
}, 20000);
