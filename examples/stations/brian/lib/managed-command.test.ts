import { stationIoFixture } from "../testing/station-io";
import { expect, test } from "bun:test";

import { type ManagedCommandHost } from "./managed-command";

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
