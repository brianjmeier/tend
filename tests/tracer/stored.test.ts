import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

import { storedContract } from "../../apps/app/src/stored/contract";
import { becomes, storedOver } from "../../apps/app/src/stored/stored";
import { realClient } from "../../packages/client/src/real";
import { lines } from "../../packages/programs/src/lines";
import { installUnder } from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";
import { CODE, DAEMON_ENV, MAIN, ORIGIN } from "./daemon";

type Line = {
  readonly origin: string;
  cut(): Promise<void>;
  mend(): void;
  stop(): Promise<void>;
};

type Running = {
  readonly socket: string;
  readonly credential: string;
  stop(): Promise<void>;
};

let root = "";
let running: Running | null = null;
const opened: Line[] = [];

const started = async (under: string): Promise<Running> => {
  const socket = installUnder(under).socket;
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      CODE,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket))
    throw new Error(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  const credential = await readFile(`${under}/credentials/app`, "utf8");
  return {
    socket,
    credential,
    stop: async () => {
      daemon.kill("SIGTERM");
      await daemon.exited;
    },
  };
};

const lineTo = ({ socket, credential }: Running): Line => {
  const served = (port: number) =>
    Bun.serve({
      hostname: "127.0.0.1",
      port,
      idleTimeout: 0,
      fetch: async (request) => {
        const path = new URL(request.url).pathname;
        const body = request.method === "POST" ? await request.text() : null;
        return fetch(`${ORIGIN}${path}`, {
          unix: socket,
          method: request.method,
          headers: {
            authorization: `Bearer ${credential}`,
            "content-type": "application/json",
          },
          body,
          signal: request.signal,
        });
      },
    });
  let server = served(0);
  const port = server.port!;
  const line: Line = {
    origin: `http://127.0.0.1:${port}`,
    cut: () => server.stop(true),
    mend: () => {
      server = served(port);
    },
    stop: () => server.stop(true),
  };
  opened.push(line);
  return line;
};

let windows = 0;

const windowOn = (line: Line) => {
  windows += 1;
  return storedOver(
    realClient(line.origin).call,
    realWorld().clock,
    `window ${windows}`,
  );
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-stored-`);
  running = await started(`${root}/u`);
}, 60_000);

afterAll(async () => {
  await Promise.all(opened.map((line) => line.stop()));
  await running?.stop();
  await rm(root, { recursive: true, force: true });
});

describe("the person's stored facts, from two windows on one daemon", () => {
  storedContract("two windows on a real daemon", async () => {
    const line = lineTo(running!);
    return {
      one: windowOn(lineTo(running!)),
      other: windowOn(line),
      cut: () => line.cut(),
      mend: async () => line.mend(),
    };
  });

  test("a fact over the bound is refused in words the window can show, and nothing is stored", async () => {
    const one = windowOn(lineTo(running!));
    const refusal = await one.change(
      "large",
      () => becomes("x".repeat(16 * 1024)),
      "once",
    );
    expect([refusal, await one.read("large", "once")]).toEqual([
      "A stored fact holds at most 16384 bytes, and this one is 16386 bytes: store less under one name.",
      { kind: "read", value: null },
    ]);
  });
});
