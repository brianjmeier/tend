import { expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { command } from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import {
  announceCommand,
  announcer,
  computerNameOf,
  DNS_SD,
  ENDS_WITH_INPUT,
  endingWithInput,
  isLoopbackRelay,
  RESTART_MOST_MS,
  SCUTIL,
  SH,
  type AnnounceState,
  type Announcer,
} from "./announce";
import { settle, waitFor } from "./test-support/waits";

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);
const ROUTE = "abcdefghijklmnopqrstuvwxyz";
const SEAL = "abcdefghijklmnopqrstuvwxyz234567";
const RELAY = "https://relay.example.com";
const NAME = "Quiet Heron's Mac";

const shown = (
  change: Partial<Extract<AnnounceState, { readonly kind: "shown" }>>,
): AnnounceState => ({
  kind: "shown",
  relay: RELAY,
  route: ROUTE,
  seal: SEAL,
  code: false,
  ...change,
});

const argsOf = (
  name: string,
  relay: string,
  route: string,
  seal: string,
  code: 0 | 1,
): string[] => [
  "-R",
  name,
  "_tend._tcp",
  "local",
  "9",
  `relay=${relay}`,
  `route=${route}`,
  `seal=${seal}`,
  ...(name === "" ? [] : [`name=${name}`]),
  `code=${code}`,
];

type Setup = { readonly dnsSd: boolean; readonly scutil: "names" | "fails" };

const announcing = async (
  setup: Setup,
): Promise<{
  readonly fake: ReturnType<typeof fakeWorld>;
  readonly announce: Announcer;
  readonly reported: string[];
}> => {
  const fake = fakeWorld(FAKE_START);
  if (setup.dnsSd) await fake.files.writeProgram(DNS_SD, encoded("#!/bin/sh"));
  fake.processes.script(SH, { kind: "runs" });
  if (setup.scutil === "names")
    fake.processes.scriptArgs(SCUTIL, ["--get", "ComputerName"], {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: encoded(`${NAME}\n`),
        stderr: new Uint8Array(),
      },
    });
  const reported: string[] = [];
  const announce = announcer({
    world: fake.world,
    report: (_what, error) =>
      reported.push(error instanceof Error ? error.message : String(error)),
  });
  return { fake, announce, reported };
};

const dnsSdRuns = (
  fake: ReturnType<typeof fakeWorld>,
): readonly (readonly string[])[] =>
  fake.processes
    .ran()
    .filter((one) => one.program === SH && one.args[2] === DNS_SD)
    .map((one) => one.args.slice(3));

test("dns-sd registers the computer's name as a Tend service with the relay, route, seal, name and code flag in its text record", () => {
  expect([
    announceCommand(NAME, {
      kind: "shown",
      relay: RELAY,
      route: ROUTE,
      seal: SEAL,
      code: true,
    }),
    announceCommand("", {
      kind: "shown",
      relay: RELAY,
      route: ROUTE,
      seal: SEAL,
      code: false,
    }).args,
  ]).toEqual([
    {
      program: DNS_SD,
      args: argsOf(NAME, RELAY, ROUTE, SEAL, 1),
      cwd: "/",
      env: [],
      stdin: new Uint8Array(),
    },
    argsOf("", RELAY, ROUTE, SEAL, 0),
  ]);
});

test("a computer name loses control letters and backslashes and is cut to 63 bytes without splitting a letter", () => {
  expect([
    computerNameOf("  Quiet\\Heron\u0007's Mac\n"),
    computerNameOf("é".repeat(40)),
    computerNameOf(""),
  ]).toEqual(["QuietHeron's Mac", "é".repeat(31), ""]);
});

test("relays on this computer are loopback by name, the whole 127 block and ::1", () => {
  expect(
    [
      "http://127.0.0.1:8080",
      "http://127.4.5.6",
      "http://localhost:8080",
      "http://app.localhost",
      "http://[::1]:8080",
      "https://relay.example.com",
      "http://192.168.1.4:8080",
    ].map(isLoopbackRelay),
  ).toEqual([true, true, true, true, true, false, false]);
});

test("shown, it announces with the computer's name; the same state again starts nothing; a flipped code flag or a new seal restarts it with the old one stopped", async () => {
  const { fake, announce } = await announcing({ dnsSd: true, scutil: "names" });
  await announce.show(shown({}));
  const first = fake.processes.live();
  await announce.show(shown({}));
  await announce.show(shown({ code: true }));
  await announce.show(shown({ code: true, seal: "z".repeat(32) }));
  expect([
    first.length,
    fake.processes.live().length,
    dnsSdRuns(fake),
    fake.processes.ran().filter((one) => one.program === SCUTIL).length,
  ]).toEqual([
    1,
    1,
    [
      argsOf(NAME, RELAY, ROUTE, SEAL, 0),
      argsOf(NAME, RELAY, ROUTE, SEAL, 1),
      argsOf(NAME, RELAY, ROUTE, "z".repeat(32), 1),
    ],
    3,
  ]);
});

test("a computer renamed while it announces is announced by its new name at the next change, and not before", async () => {
  const { fake, announce } = await announcing({ dnsSd: true, scutil: "names" });
  await announce.show(shown({}));
  fake.processes.scriptArgs(SCUTIL, ["--get", "ComputerName"], {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: encoded("Loud Heron's Mac\n"),
      stderr: new Uint8Array(),
    },
  });
  await announce.show(shown({}));
  await announce.show(shown({ code: true }));
  expect(dnsSdRuns(fake)).toEqual([
    argsOf(NAME, RELAY, ROUTE, SEAL, 0),
    argsOf("Loud Heron's Mac", RELAY, ROUTE, SEAL, 1),
  ]);
});

test("going quiet stops the announcement, and once stopped nothing announces again", async () => {
  const { fake, announce } = await announcing({ dnsSd: true, scutil: "names" });
  await announce.show(shown({}));
  await announce.show({ kind: "quiet" });
  const quiet = fake.processes.live();
  await announce.show(shown({}));
  await announce.stop();
  await announce.show(shown({ code: true }));
  expect([quiet, fake.processes.live(), dnsSdRuns(fake).length]).toEqual([
    [],
    [],
    2,
  ]);
});

test("a relay on this computer, a computer without dns-sd and a malformed seal announce nothing", async () => {
  const loopback = await announcing({ dnsSd: true, scutil: "names" });
  await loopback.announce.show(shown({}));
  await loopback.announce.show(shown({ relay: "http://127.0.0.1:8080" }));
  const missing = await announcing({ dnsSd: false, scutil: "names" });
  await missing.announce.show(shown({}));
  const malformed = await announcing({ dnsSd: true, scutil: "names" });
  await malformed.announce.show(shown({ seal: "not a seal" }));
  expect([
    loopback.fake.processes.live(),
    dnsSdRuns(loopback.fake).length,
    missing.fake.processes.ran(),
    dnsSdRuns(malformed.fake),
    malformed.reported,
  ]).toEqual([
    [],
    1,
    [],
    [],
    ["the relay, route or seal to announce is not well formed"],
  ]);
});

test("when the computer's name cannot be read, dns-sd picks its own name and the text record carries none", async () => {
  const { fake, announce } = await announcing({ dnsSd: true, scutil: "fails" });
  await announce.show(shown({}));
  expect(dnsSdRuns(fake)).toEqual([argsOf("", RELAY, ROUTE, SEAL, 0)]);
});

test("dns-sd ending on its own is reported and started again after a wait that doubles up to a minute, and a new state starts it at once", async () => {
  const { fake, announce, reported } = await announcing({
    dnsSd: true,
    scutil: "names",
  });
  await announce.show(shown({}));
  const waits: number[] = [];
  for (let round = 0; round < 8; round += 1) {
    const [group] = fake.processes.live();
    fake.processes.end(group!, { kind: "code", code: 1 });
    const pending = await waitFor(
      () => fake.clock.pending(),
      (seen) => seen.length === 1,
    );
    waits.push(pending[0]!);
    fake.clock.advance(pending[0]!);
    await waitFor(
      () => fake.processes.live().length,
      (seen) => seen === 1,
    );
  }
  const [group] = fake.processes.live();
  fake.processes.end(group!, { kind: "code", code: 1 });
  await waitFor(
    () => fake.clock.pending().length,
    (seen) => seen === 1,
  );
  await announce.show(shown({ code: true }));
  await settle();
  expect([
    waits,
    fake.clock.pending(),
    fake.processes.live().length,
    dnsSdRuns(fake).length,
    reported[0],
  ]).toEqual([
    [
      1_000,
      2_000,
      4_000,
      8_000,
      16_000,
      32_000,
      RESTART_MOST_MS,
      RESTART_MOST_MS,
    ],
    [],
    1,
    10,
    "dns-sd stopped: it ended with code 1",
  ]);
});

test("stopping while dns-sd waits to start again cancels the wait", async () => {
  const { fake, announce } = await announcing({ dnsSd: true, scutil: "names" });
  await announce.show(shown({}));
  const [group] = fake.processes.live();
  fake.processes.end(group!, { kind: "code", code: 1 });
  await waitFor(
    () => fake.clock.pending().length,
    (seen) => seen === 1,
  );
  await announce.stop();
  expect([
    fake.clock.pending(),
    fake.processes.live(),
    dnsSdRuns(fake).length,
  ]).toEqual([[], [], 1]);
});

test("dns-sd runs under a shell that ends it when the daemon's input closes", async () => {
  const { fake, announce } = await announcing({ dnsSd: true, scutil: "names" });
  await announce.show(shown({}));
  expect(
    fake.processes
      .ran()
      .filter((one) => one.program === SH)
      .map((one) => one.args.slice(0, 3)),
  ).toEqual([["-c", ENDS_WITH_INPUT, DNS_SD]]);
});

const real = realWorld();

test("the shell around a program ends it once its input closes", async () => {
  const started = await real.processes.pipe(
    endingWithInput(command("/bin/sleep", ["30"], "/")),
  );
  if (started.kind !== "started") throw new Error(JSON.stringify(started));
  await started.piped.input.close();
  const [exit] = await Promise.all([
    started.piped.group.wait(),
    new Response(started.piped.output).bytes(),
  ]);
  expect(exit.kind === "code" && exit.code !== 0).toBe(true);
}, 1_500);

test("the shell around a program ends with the program's own code when it ends first", async () => {
  const started = await real.processes.pipe(
    endingWithInput(command("/bin/sh", ["-c", "echo said >&2; exit 3"], "/")),
  );
  if (started.kind !== "started") throw new Error(JSON.stringify(started));
  const [exit] = await Promise.all([
    started.piped.group.wait(),
    new Response(started.piped.output).bytes(),
  ]);
  expect([
    exit,
    new TextDecoder().decode(started.piped.errors()).trim(),
  ]).toEqual([{ kind: "code", code: 3 }, "said"]);
  await started.piped.input.close();
}, 1_500);
