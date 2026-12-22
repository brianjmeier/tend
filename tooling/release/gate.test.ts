import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tend-gate-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Start a check whose body is `source`. It can `note` what it does in a file. */
const check = (source: string) => {
  const file = join(dir, "check.ts");
  writeFileSync(
    file,
    `import { appendFileSync } from "node:fs";
import { $, Failed, logged, Refused, runCheck, start, untilOn, realClock } from ${JSON.stringify(join(import.meta.dir, "gate.ts"))};
const note = (words: string) => appendFileSync(${JSON.stringify(join(dir, "notes"))}, words + "\\n");
const until = untilOn(realClock);
await runCheck("gate", async (closers) => {
${source}
});`,
  );
  return Bun.spawn([process.execPath, file], {
    env: { PATH: "/usr/bin:/bin" },
    stdio: ["ignore", "pipe", "pipe"],
  });
};
const notes = () =>
  existsSync(join(dir, "notes"))
    ? readFileSync(join(dir, "notes"), "utf8").trim().split("\n")
    : [];
const noted = async (words: string) => {
  while (!notes().includes(words)) await Bun.sleep(10);
};
const ended = async (child: ReturnType<typeof check>) => {
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { out, err, code };
};

test("a check that is refused exits 2 and one that fails exits 1, after undoing what it made, latest first", async () => {
  const run = (kind: string) =>
    ended(
      check(`closers.push(() => note("first"), () => { note("second"); throw new Error("stuck"); });
throw new ${kind}("because");`),
    );
  expect(await run("Refused")).toEqual({
    out: "",
    err: "gate refused: because\ngate: clean-up: stuck\n",
    code: 2,
  });
  expect(await run("Failed")).toMatchObject({ code: 1 });
  expect(notes()).toEqual(["second", "first", "second", "first"]);
});

test("once interrupted, a check starts nothing more and ends what it started, before anything is undone", async () => {
  const child = check(`
const held = start(() => Bun.spawn(["sleep", "30"]));
closers.push(() => note("undone, held is " + (held.signalCode ?? "running")));
closers.push(async () => {
  const undo = start(() => Bun.spawn(["true"]));
  note("undoing can run commands: " + (await undo.exited));
});
note("waiting");
let looks = 0;
await until(20_000, "never", async () => {
  await start(() => Bun.spawn(["true"])).exited;
  looks++;
  return false;
}).finally(() => note("check over"));
note("carried on");`);
  await noted("waiting");
  child.kill("SIGTERM");
  expect(await ended(child)).toMatchObject({
    err: "gate failed: stopped by SIGTERM\n",
    code: 1,
  });
  expect(notes()).toEqual([
    "waiting",
    "check over",
    "undoing can run commands: 0",
    "undone, held is SIGTERM",
  ]);
});

test.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
  "%s ends the running program and undoes what was made",
  async (signal) => {
    const child = check(`
closers.push(() => note("undone"));
const held = start(() => Bun.spawn(["sleep", "30"]));
note("waiting");
await held.exited;`);
    await noted("waiting");
    child.kill(signal);
    expect(await ended(child)).toMatchObject({
      err: `gate failed: stopped by ${signal}\n`,
      code: 1,
    });
    expect(notes()).toEqual(["waiting", "undone"]);
  },
);

test("a second interrupt does not cut the clean-up short", async () => {
  const child = check(`
closers.push(async () => { note("undoing"); await Bun.sleep(300); note("undone"); });
note("waiting");
await until(20_000, "never", () => false);`);
  await noted("waiting");
  child.kill("SIGINT");
  await noted("undoing");
  child.kill("SIGINT");
  expect((await ended(child)).code).toBe(1);
  expect(notes()).toEqual(["waiting", "undoing", "undone"]);
});

test("everything a check says arrives, however much and however slowly it is read", async () => {
  const child = check(`process.stdout.write("x".repeat(2_000_000) + "end\\n");
throw new Failed("because");`);
  await Bun.sleep(200);
  const { out, code } = await ended(child);
  expect([out.length, out.slice(-4), code]).toEqual([2_000_004, "end\n", 1]);
});

test("a check that is slow to notice still starts nothing once its clean-up has begun", async () => {
  const child = check(`
closers.push(async () => { note("undoing"); await Bun.sleep(400); note("undone"); });
note("waiting");
const held = start(() => Bun.spawn(["sleep", "30"]));
void held.exited.then(async () => {
  await Bun.sleep(200);
  for (const [what, run] of [
    ["command", async () => start(() => Bun.spawn(["true"]))],
    ["shell", async () => $\`true\`],
  ] as const)
    await run().then(() => note(what + " ran"), () => note(what + " refused"));
});
await held.exited;`);
  await noted("waiting");
  child.kill("SIGTERM");
  expect((await ended(child)).code).toBe(1);
  expect(notes()).toEqual([
    "waiting",
    "undoing",
    "command refused",
    "shell refused",
    "undone",
  ]);
});

test("a check inside a check has the time to undo its own work", async () => {
  const inner = join(dir, "inner.ts");
  writeFileSync(
    inner,
    `import { appendFileSync } from "node:fs";
import { runCheck, start } from ${JSON.stringify(join(import.meta.dir, "gate.ts"))};
const note = (words: string) => appendFileSync(${JSON.stringify(join(dir, "notes"))}, words + "\\n");
await runCheck("inner", async (closers) => {
  closers.push(async () => { await Bun.sleep(500); note("inner undone"); });
  note("inner waiting");
  await start(() => Bun.spawn(["sleep", "30"])).exited;
});`,
  );
  const child = check(`
closers.push(() => note("outer undone"));
await start(() => Bun.spawn([process.execPath, ${JSON.stringify(inner)}], { stdio: ["ignore", "ignore", "ignore"] })).exited;`);
  await noted("inner waiting");
  child.kill("SIGTERM");
  expect((await ended(child)).code).toBe(1);
  expect(notes()).toEqual(["inner waiting", "inner undone", "outer undone"]);
});
