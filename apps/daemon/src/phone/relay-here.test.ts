import { expect, test } from "bun:test";

import {
  FAKE_PROGRAM,
  FAKE_START,
  fakeWorld,
} from "../../../../packages/world/src/fake";
import { relayListeningLine } from "../../../../packages/protocol/src/relay-here";
import {
  localRelayOf,
  relayChoiceOf,
  relayCommand,
  relayRunner,
  type RelayRunner,
} from "./relay-here";
import { eventually } from "./test-support/waits";

const CODE = "/opt/tend/it's code";
const PORT = 8080;
const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const running = (): {
  readonly fake: ReturnType<typeof fakeWorld>;
  readonly runner: RelayRunner;
  readonly told: () => number;
} => {
  const fake = fakeWorld(FAKE_START);
  fake.processes.script(FAKE_PROGRAM, { kind: "runs" });
  let told = 0;
  const runner = relayRunner({
    processes: fake.world.processes,
    program: FAKE_PROGRAM,
    code: CODE,
    port: PORT,
    changed: () => (told += 1),
    report: () => {},
  });
  return { fake, runner, told: () => told };
};

test("the relay is this daemon's own program in Bun's mode running the relay its code folder carries, on its port, told its public address when it has one", () => {
  expect([
    relayCommand(FAKE_PROGRAM, CODE, PORT, null),
    relayCommand(FAKE_PROGRAM, CODE, 9090, "https://relay.example.com"),
  ]).toEqual([
    {
      program: FAKE_PROGRAM,
      args: [
        `${CODE}/apps/relay/src/main.ts`,
        "--port",
        "8080",
        "--ends-with-parent",
      ],
      cwd: CODE,
      env: [["BUN_BE_BUN", "1"]],
      stdin: new Uint8Array(),
    },
    {
      program: FAKE_PROGRAM,
      args: [
        `${CODE}/apps/relay/src/main.ts`,
        "--port",
        "9090",
        "--public-url",
        "https://relay.example.com",
        "--ends-with-parent",
      ],
      cwd: CODE,
      env: [["BUN_BE_BUN", "1"]],
      stdin: new Uint8Array(),
    },
  ]);
});

test("the native package runs its relay without asking Bun to load relay source", () => {
  expect(relayCommand("/opt/tend/tend-runtime", CODE, PORT, null)).toEqual({
    program: "/opt/tend/tend-daemon",
    args: ["relay", "--port", "8080", "--ends-with-parent"],
    cwd: CODE,
    env: [],
    stdin: new Uint8Array(),
  });
});

test("off, the daemon dials what is written; on, an empty address dials the relay here, and a written one is both what it dials and what the relay answers to", () => {
  expect([
    relayChoiceOf(false, "", PORT),
    relayChoiceOf(false, "https://relay.example.com", PORT),
    relayChoiceOf(true, "", PORT),
    relayChoiceOf(true, "https://box.tailnet.ts.net", PORT),
    relayChoiceOf(true, "https://relay.example/path", PORT),
  ]).toEqual([
    { wanted: { on: false }, dialled: "" },
    { wanted: { on: false }, dialled: "https://relay.example.com" },
    { wanted: { on: true, publicUrl: null }, dialled: localRelayOf(PORT) },
    {
      wanted: { on: true, publicUrl: "https://box.tailnet.ts.net" },
      dialled: "https://box.tailnet.ts.net",
    },
    {
      wanted: { on: true, publicUrl: null },
      dialled: "https://relay.example/path",
    },
  ]);
});

test("turned on, it starts the relay, says it is starting, then where it listens once the relay says so, and turned off it stops it; each turn answers the address the phone dials", async () => {
  const { fake, runner, told } = running();
  const off = runner.shown();
  const dials = [await runner.turn(true, "")];
  const starting = runner.shown();
  const piped = await fake.processes.piped();
  await piped.says.write(
    encoded(`${relayListeningLine(localRelayOf(PORT))}\n`),
  );
  await eventually(() => runner.shown(), {
    kind: "listening",
    url: localRelayOf(PORT),
  });
  dials.push(
    await runner.turn(false, ""),
    await runner.turn(false, "https://relay.example.com"),
  );
  expect([
    dials,
    off,
    starting,
    runner.shown(),
    fake.processes.live(),
    told() >= 3,
    fake.processes.ran().map((one) => one.args),
  ]).toEqual([
    [localRelayOf(PORT), "", "https://relay.example.com"],
    { kind: "off" },
    { kind: "starting" },
    { kind: "off" },
    [],
    true,
    [
      [
        `${CODE}/apps/relay/src/main.ts`,
        "--port",
        "8080",
        "--ends-with-parent",
      ],
    ],
  ]);
});

test("a relay that ends on its own says why in the relay's last words, and stays stopped through the same choice until it is turned off and on", async () => {
  const { fake, runner } = running();
  await runner.turn(true, "");
  const piped = await fake.processes.piped();
  await piped.errors.write(
    encoded(
      "tend relay: a route socket was already gone\ntend relay: could not listen on 127.0.0.1:8080: Failed to start server. Is port 8080 in use?\n",
    ),
  );
  fake.processes.end(piped.group, { kind: "code", code: 1 });
  await eventually(() => runner.shown(), {
    kind: "stopped",
    why: "could not listen on 127.0.0.1:8080: Failed to start server. Is port 8080 in use?",
  });
  await runner.turn(true, "");
  const kept = [runner.shown().kind, fake.processes.ran().length];
  await runner.turn(false, "");
  await runner.turn(true, "");
  expect([kept, runner.shown().kind, fake.processes.ran().length]).toEqual([
    ["stopped", 1],
    "starting",
    2,
  ]);
});

test("a relay that ends with nothing said says how it ended", async () => {
  const { fake, runner } = running();
  await runner.turn(true, "");
  const piped = await fake.processes.piped();
  fake.processes.end(piped.group, { kind: "signal", signal: 9 });
  await eventually(() => runner.shown(), {
    kind: "stopped",
    why: "it ended with signal 9",
  });
});

test("a new public address starts the relay again answering to it, and the one before is stopped", async () => {
  const { fake, runner } = running();
  await runner.turn(true, "");
  const first = await fake.processes.piped();
  await runner.turn(true, "https://box.tailnet.ts.net");
  await first.says.write(
    encoded(`${relayListeningLine(localRelayOf(PORT))}\n`),
  );
  const second = await fake.processes.piped();
  expect([
    fake.processes.live(),
    second.group,
    runner.shown(),
    fake.processes.ran().at(-1)?.args.slice(-3),
  ]).toEqual([
    [second.group],
    second.group,
    { kind: "starting" },
    ["--public-url", "https://box.tailnet.ts.net", "--ends-with-parent"],
  ]);
});

test("a program that cannot be started says so, and stopping the daemon stops a running relay and starts none after", async () => {
  const fake = fakeWorld(FAKE_START);
  const missing = relayRunner({
    processes: fake.world.processes,
    program: "/nowhere/tend-daemon",
    code: CODE,
    port: PORT,
    changed: () => {},
    report: () => {},
  });
  await missing.turn(true, "");
  const { fake: other, runner } = running();
  await runner.turn(true, "");
  await runner.stop();
  const after = await runner.turn(true, "");
  expect([
    missing.shown(),
    other.processes.live(),
    runner.shown(),
    after,
    other.processes.ran().length,
  ]).toEqual([
    { kind: "stopped", why: "/nowhere/tend-daemon was not found" },
    [],
    { kind: "off" },
    localRelayOf(PORT),
    1,
  ]);
});
