import { stationIoFixture } from "../testing/station-io";
import { expect, test } from "bun:test";

import { runChecked, type ManagedCommandHost, type ManagedCommandRunner } from "./managed-command";
import { wellFormed } from "./text";

test("a caller abort retires and reaps its managed subprocess", async () => {
  const host: ManagedCommandHost = {
    manage: async (start) => {
      const work = start();
      try { return await work.result; }
      finally { await work.teardown(); }
    },
  };
  const controller = new AbortController();
  const running = stationIoFixture().io.commands(host).run([process.execPath, "-e", "setInterval(() => {}, 1000)"], { signal: controller.signal, timeoutMs: 10_000 });
  controller.abort();
  await expect(running).rejects.toThrow("cancelled");
});

test("the managed runner passes explicit gog identity to a real child", async () => {
  const host: ManagedCommandHost = { manage: async (start) => {
    const work = start();
    try { return await work.result; }
    finally { await work.teardown(); }
  } };
  const result = await stationIoFixture().io.commands(host).run([process.execPath, "-e", "console.log(process.env.GOG_CLIENT + '|' + process.env.GOG_HOME)"], {
    env: { GOG_CLIENT: "day-qa", GOG_HOME: "/private/day-qa-gog" }, timeoutMs: 10_000,
  });
  expect(result.exitCode).toBe(0);
  expect(result.stdout.trim()).toBe("day-qa|/private/day-qa-gog");
});

test("the actual child exit remains joinable when managed work settles before teardown", async () => {
  let retire!: () => Promise<void>;
  const host: ManagedCommandHost = {
    manage: async (start) => {
      const work = start();
      retire = async () => { await work.teardown(); };
      throw new Error("the activation retired before teardown finished");
    },
  };
  let reaped: Promise<void> | undefined;
  const running = stationIoFixture().io.commands(host).run([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
    onReaped: (completion) => { reaped = completion; },
  });
  try {
    await expect(running).rejects.toThrow("activation retired");
    expect(reaped).toBeDefined();
  } finally { await retire(); }
  await reaped;
});

test("a failed output pipe still stops and joins the child before its owner settles", async () => {
  const exited = Promise.withResolvers<number>();
  let stderr!: ReadableStreamDefaultController<Uint8Array>;
  let kills = 0;
  const child = {
    pid: 99_999_999,
    exited: exited.promise,
    stdout: new ReadableStream<Uint8Array>({ start: (controller) => controller.error(new Error("output pipe broke")) }),
    stderr: new ReadableStream<Uint8Array>({ start: (controller) => { stderr = controller; } }),
    kill: () => { kills += 1; stderr.close(); exited.resolve(0); return true; },
  };
  const host: ManagedCommandHost = {
    manage: async (start) => {
      const work = start();
      try { return await work.result; }
      finally { await work.teardown(); }
    },
  };
  let reaped: Promise<void> | undefined;
  const running = stationIoFixture({ spawn: (() => child) as unknown as typeof Bun.spawn, signal: () => { throw new Error("No such process group"); } }).io.commands(host).run(["pretend"], {
    onReaped: (completion) => { void completion.catch(() => undefined); reaped = completion; },
  });
  await expect(running).rejects.toThrow("output pipe broke");
  expect(kills).toBe(1);
  await expect(reaped).resolves.toBeUndefined();
});

test("a command deadline is reached only when its injected clock advances", async () => {
  const exited = Promise.withResolvers<number>();
  const empty = () => new ReadableStream<Uint8Array>({ start: controller => controller.close() });
  const child = { pid: 99_999_999, exited: exited.promise, stdout: empty(), stderr: empty(), kill: () => { exited.resolve(0); return true; } };
  const { io, clock } = stationIoFixture({
    spawn: (() => child) as unknown as typeof Bun.spawn,
    signal: () => { exited.resolve(0); return true; },
  });
  const host: ManagedCommandHost = { manage: async start => {
    const work = start();
    try { return await work.result; } finally { await work.teardown(); }
  } };
  let settled = false;
  const outcome = io.commands(host).run(["deadline-fixture"], { timeoutMs: 50 }).then(
    result => { settled = true; return result; },
    error => { settled = true; return error as Error; },
  );
  await clock.advance(49);
  expect(settled).toBe(false);
  await clock.advance(1);
  expect(await outcome).toBeInstanceOf(Error);
  expect((await outcome as Error).message).toBe("deadline-fixture timed out after 50ms.");
  expect(clock.armed()).toBe(0);
});

test("an argument cut mid-emoji reaches the child as well-formed text, so gh never sees invalid UTF-8", async () => {
  const host: ManagedCommandHost = { manage: async (start) => {
    const work = start();
    try { return await work.result; }
    finally { await work.teardown(); }
  } };
  const cut = "found 🙂".slice(0, -1);
  const result = await stationIoFixture().io.commands(host).run([process.execPath, "-e", "process.stdout.write(Buffer.from(process.argv[1]).toString('hex'))", cut], { timeoutMs: 10_000 });
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toBe(Buffer.from(wellFormed(cut)).toString("hex"));
});

const LIMIT = 8 * 1_024 * 1_024;
const loudChild = () => {
  const chunk = new TextEncoder().encode(`${"x".repeat(1_023)}\n`);
  const chunks = LIMIT / chunk.byteLength + 2;
  let sent = 0;
  const stdout = new ReadableStream<Uint8Array>({ pull: controller => {
    if (sent === chunks) { controller.enqueue(new TextEncoder().encode("the end\n")); controller.close(); return; }
    sent += 1;
    controller.enqueue(chunk);
  } });
  const stderr = new ReadableStream<Uint8Array>({ start: controller => controller.close() });
  return { pid: 99_999_998, exited: Promise.resolve(0), stdout, stderr, kill: () => true };
};
const loudRunner = () => stationIoFixture({ spawn: (() => loudChild()) as unknown as typeof Bun.spawn, signal: () => true }).io.commands({ manage: async start => {
  const work = start();
  try { return await work.result; } finally { await work.teardown(); }
} });

test("output past the limit still fails the command by default", async () => {
  await expect(loudRunner().run(["loud"])).rejects.toThrow("loud produced too much output.");
});

test("a caller that keeps the tail of a stream past the limit gets its last bytes, marked as cut", async () => {
  const result = await loudRunner().run(["loud"], { keepTail: true });
  expect(result.cut).toBe(true);
  expect(new TextEncoder().encode(result.stdout).byteLength).toBe(LIMIT);
  expect(result.stdout.endsWith("x\nthe end\n")).toBe(true);
});

const failingWith = (stderr: string): ManagedCommandRunner => ({ run: async () => ({ exitCode: 1, stdout: "", stderr }) });
const PROGRESS = Array.from({ length: 80 }, (_, index) => `step ${index} done`);

test("a failed command tells its error line and the line before it, past any amount of progress", async () => {
  const stderr = [...PROGRESS, "Applying migration 0042_users.sql...", "ERROR: relation \"users\" already exists (SQLSTATE 42P07)", `At statement: ${"x".repeat(5_000)}`].join("\n");
  const failure = await runChecked(failingWith(stderr), ["tool", "start"]).then(() => "", (error: Error) => error.message);
  expect(failure).toStartWith("tool exited with status 1. Applying migration 0042_users.sql...\nERROR: relation \"users\" already exists (SQLSTATE 42P07)");
  expect(failure.length).toBeLessThan(1_000);
});

test("a failed command without an error line tells its last words", async () => {
  const failure = await runChecked(failingWith([...PROGRESS, "the container exited: 137"].join("\n")), ["tool"]).then(() => "", (error: Error) => error.message);
  expect(failure).toStartWith("tool exited with status 1. …");
  expect(failure).toEndWith("step 79 done\nthe container exited: 137");
  expect(failure.length).toBeLessThan(1_000);
});

test("git's lowercase fatal line is its cause", async () => {
  const failure = await runChecked(failingWith("Cloning into 'monorepo'...\nfatal: could not read from remote repository."), ["git"]).then(() => "", (error: Error) => error.message);
  expect(failure).toBe("git exited with status 1. Cloning into 'monorepo'...\nfatal: could not read from remote repository.");
});

test("a failed command's cause carries no terminal escapes or control characters", async () => {
  const stderr = "\u0007\u001b]777;notify;Pi;Ready for input\u0007\u001b[31mfatal:\u001b[0m could not read from remote.\u001b\\\n";
  const failure = await runChecked(failingWith(stderr), ["git"]).then(() => "", (error: Error) => error.message);
  expect(failure).toBe("git exited with status 1. fatal: could not read from remote.");
});

test("a gh child past its timeout is killed, not left running", async () => {
  const exited = Promise.withResolvers<number>();
  const empty = () => new ReadableStream<Uint8Array>({ start: controller => controller.close() });
  const signals: string[] = [];
  const child = { pid: 4242, exited: exited.promise, stdout: empty(), stderr: empty(), kill: () => true };
  const { io, clock } = stationIoFixture({
    spawn: (() => child) as unknown as typeof Bun.spawn,
    signal: (pid: number, signal: NodeJS.Signals) => { signals.push(`${pid} ${signal}`); exited.resolve(143); return true; },
  });
  const host: ManagedCommandHost = { manage: async start => {
    const work = start();
    try { return await work.result; } finally { await work.teardown(); }
  } };
  const outcome = io.commands(host).run(["gh", "api", "graphql"], { timeoutMs: 15_000 }).catch((error: unknown) => error as Error);
  await clock.advance(15_000);
  expect((await outcome as Error).message).toBe("gh timed out after 15000ms.");
  expect(signals).toEqual(["-4242 SIGTERM"]);
});

