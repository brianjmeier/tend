import { describe, expect, test } from "bun:test";

import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../packages/world/src/fake";
import { holderLine } from "../../daemon/src/state/holder";
import {
  LEFT,
  LISTEN_WAIT_MS,
  LISTENING,
  startApart,
  type Said,
} from "./start";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const CREDENTIAL = "ab".repeat(32);
const LOG = "/home/far/.tend/daemon.log";
const DAEMON = [
  "/opt/bun",
  "/tend/apps/daemon/src/main.ts",
  "--machine",
  "devbox",
];
const STATE = "/home/far/.tend/state";
const HELPER = holderLine({
  pid: 99,
  words: "the tend helper's start with pid 99",
});

const input = (words: string): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start: (controller) => {
      controller.enqueue(encoder.encode(words));
      controller.close();
    },
  });

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 100; tick += 1) await Promise.resolve();
};

const read = async (stream: ReadableStream<Uint8Array>): Promise<string> => {
  const reader = stream.getReader();
  const chunk = await reader.read();
  reader.releaseLock();
  return chunk.done ? "" : decoder.decode(chunk.value);
};

const starting = (
  words: string,
): { readonly fake: FakeWorld; readonly said: Promise<Said> } => {
  const fake = fakeWorld(FAKE_START);
  fake.processes.script("/bin/sh", { kind: "runs" });
  fake.env.set("HOME", "/home/far");
  return {
    fake,
    said: startApart(fake.world, LOG, DAEMON, input(words), null),
  };
};

describe("the helper's start job starts a daemon apart from the ssh that ran it", () => {
  test("it hands the first line of its input on as the first line of the daemon's input, never on a command line, and answers once the daemon says it listens", async () => {
    const { fake, said } = starting(`${CREDENTIAL}\nthe rest is not read\n`);
    const daemon = await fake.processes.piped();
    expect(await read(daemon.sent)).toBe(`${CREDENTIAL}\n`);
    const ran = fake.processes.ran();
    expect(
      ran
        .map((each) => [each.program, ...each.args].join(" "))
        .filter((line) => line.includes(CREDENTIAL)),
    ).toEqual([]);
    expect(
      ran
        .flatMap((each) => each.env.map(([, value]) => value))
        .filter((value) => value.includes(CREDENTIAL)),
    ).toEqual([]);
    expect(ran[0]?.args.slice(-DAEMON.length)).toEqual(DAEMON);
    expect(ran[0]?.env).toContainEqual(["HOME", "/home/far"]);
    await daemon.says.write(encoder.encode(`${LISTENING}\n`));
    expect(await said).toEqual({ code: 0, stdout: "started\n", stderr: "" });
    expect(fake.processes.live()).toEqual([daemon.group]);
  });

  test("the linked daemon gets the push provider settings without inheriting other Tend credentials", async () => {
    const fake = fakeWorld(FAKE_START);
    fake.processes.script("/bin/sh", { kind: "runs" });
    const names = [
      "TEND_APNS_TEAM_ID",
      "TEND_APNS_KEY_ID",
      "TEND_APNS_KEY_FILE",
      "TEND_APNS_ENVIRONMENT",
      "TEND_FCM_CREDENTIALS",
    ];
    for (const name of [...names, "TEND_APNS_OTHER", "TEND_SESSION_TOKEN"])
      fake.env.set(name, "configured");
    void startApart(fake.world, LOG, DAEMON, input(`${CREDENTIAL}\n`), null);
    await fake.processes.piped();
    expect(
      [...(fake.processes.ran()[0]?.env ?? [])].map(([name]) => name).sort(),
    ).toEqual(names.sort());
  });

  test("the daemon inherits the start job's environment without the tokens and socket an installed Tend hands its agents", async () => {
    const fake = fakeWorld(FAKE_START);
    fake.processes.script("/bin/sh", { kind: "runs" });
    for (const [name, value] of [
      ["HOME", "/home/far"],
      ["PATH", "/usr/bin"],
      ["TEND_SOCKET", "/installed/tend.sock"],
      ["TEND_SESSION_TOKEN", "installed's"],
      ["TEND_TENDY_TOKEN", "a Tendy's"],
      ["TENDER", "kept"],
    ] as const)
      fake.env.set(name, value);
    void startApart(fake.world, LOG, DAEMON, input(`${CREDENTIAL}\n`), null);
    await fake.processes.piped();
    expect([...(fake.processes.ran()[0]?.env ?? [])].sort()).toEqual([
      ["HOME", "/home/far"],
      ["PATH", "/usr/bin"],
      ["TENDER", "kept"],
    ]);
  });

  test("the daemon's errors go to the log it is given, so nothing of the daemon is left on the ssh's output", async () => {
    const { fake } = starting(`${CREDENTIAL}\n`);
    await fake.processes.piped();
    const args = fake.processes.ran()[0]?.args ?? [];
    expect(args.slice(0, 4)).toEqual([
      "-c",
      `log=$1; shift; exec "$@" 2>>"$log"`,
      "tend-start",
      LOG,
    ]);
  });

  test("a daemon that says something other than that it listens is stopped, and the job answers what it said", async () => {
    const { fake, said } = starting(`${CREDENTIAL}\n`);
    const daemon = await fake.processes.piped();
    await daemon.says.write(encoder.encode("the far ends socket is taken\n"));
    expect(await said).toEqual({
      code: 1,
      stdout: "",
      stderr: "the daemon did not start: the far ends socket is taken\n",
    });
    expect(fake.processes.live()).toEqual([]);
  });

  test("a start told to take the folder only if free answers left and starts nothing while a daemon holds the folder's lock", async () => {
    const fake = fakeWorld(FAKE_START);
    fake.processes.script("/bin/sh", { kind: "runs" });
    const taken = await fake.world.files.lock(
      `${STATE}/writer.lock`,
      holderLine({ pid: 7, words: "the tend daemon with pid 7" }),
    );
    expect(taken.kind).toBe("locked");
    expect(
      await startApart(fake.world, LOG, DAEMON, input(`${CREDENTIAL}\n`), {
        state: STATE,
        holder: HELPER,
      }),
    ).toEqual({ code: 0, stdout: `${LEFT}\n`, stderr: "" });
    expect(fake.processes.live()).toEqual([]);
  });

  test("a start told to take the folder only if free starts the daemon when no one holds the lock", async () => {
    const fake = fakeWorld(FAKE_START);
    fake.processes.script("/bin/sh", { kind: "runs" });
    const said = startApart(fake.world, LOG, DAEMON, input(`${CREDENTIAL}\n`), {
      state: STATE,
      holder: HELPER,
    });
    const daemon = await fake.processes.piped();
    await daemon.says.write(encoder.encode(`${LISTENING}\n`));
    expect(await said).toEqual({ code: 0, stdout: "started\n", stderr: "" });
  });

  test("a daemon that ends before it says anything is answered with how it ended and where its errors are", async () => {
    const { fake, said } = starting(`${CREDENTIAL}\n`);
    const daemon = await fake.processes.piped();
    fake.processes.end(daemon.group, { kind: "code", code: 3 });
    await daemon.says.close();
    expect(await said).toEqual({
      code: 1,
      stdout: "",
      stderr: `the daemon ended with code 3 before it said it listens; its errors are in ${LOG}\n`,
    });
  });

  test("a daemon that says nothing within the wait is stopped", async () => {
    const { fake, said } = starting(`${CREDENTIAL}\n`);
    await fake.processes.piped();
    await settle();
    fake.clock.advance(LISTEN_WAIT_MS - 1);
    await settle();
    expect(fake.processes.live()).toHaveLength(1);
    fake.clock.advance(1);
    expect(await said).toEqual({
      code: 1,
      stdout: "",
      stderr: `the daemon it started did not say it listens within ${LISTEN_WAIT_MS / 1000} s, so that one was stopped\n`,
    });
    expect(fake.processes.live()).toEqual([]);
  });

  test("an input with no line, or an empty one, starts nothing", async () => {
    for (const words of ["", "\n", CREDENTIAL]) {
      const { fake, said } = starting(words);
      expect(await said).toEqual({
        code: 2,
        stdout: "",
        stderr:
          "the start job reads the link's credential as the first line of its input, and found none\n",
      });
      expect(fake.processes.live()).toEqual([]);
    }
  });
});
