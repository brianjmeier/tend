import { describe, expect, test } from "bun:test";

import {
  fakeEnv,
  fakeGauges,
  fakeHttp,
  fakeProcesses,
  fakeWorld,
  FAKE_START,
  manualClock,
  memFiles,
  resting,
  seededRandom,
  seqIds,
  type FakeWorld,
  type Script,
} from "./fake";
import {
  ERRORS_KEPT,
  KILLED,
  command,
  groupIdText,
  sleep,
  type Group,
  type Output,
  type World,
} from "./index";

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const output = (stdout: string): Output => ({
  exit: { kind: "code", code: 0 },
  stdout: encoded(stdout),
  stderr: new Uint8Array(),
});
const ends = (stdout: string): Script => ({
  kind: "ends",
  output: output(stdout),
});
const RUNS: Script = { kind: "runs" };

const startedGroup = async (
  starting: Promise<
    | { readonly kind: "started"; readonly group: Group }
    | { readonly kind: string }
  >,
): Promise<Group> => {
  const result = await starting;
  if (!("group" in result))
    throw new Error(`the program did not start: ${result.kind}`);
  return result.group;
};

describe("a manual clock", () => {
  test("starts at the moment it is given, its monotonic reading at zero", () => {
    const clock = manualClock(FAKE_START);
    expect([clock.now(), clock.monotonic()]).toEqual([FAKE_START, 0]);
  });

  test("runs what comes due within an advance, soonest first, each at its own stamp, and nothing armed beyond it", () => {
    const clock = manualClock(0);
    const ran: string[] = [];
    clock.setTimeout(() => ran.push(`late@${clock.now()}`), 300);
    clock.setTimeout(() => ran.push(`soon@${clock.now()}`), 100);
    clock.setTimeout(() => ran.push(`never@${clock.now()}`), 1_000);
    expect(clock.pending()).toEqual([100, 300, 1_000]);
    clock.advance(300);
    expect(ran).toEqual(["soon@100", "late@300"]);
    expect(clock.now()).toBe(300);
    expect(clock.pending()).toEqual([700]);
  });

  test("a callback that arms the next timer sees it run in the same advance when it is due", () => {
    const clock = manualClock(0);
    const ran: number[] = [];
    clock.setTimeout(() => {
      ran.push(clock.now());
      clock.setTimeout(() => ran.push(clock.now()), 50);
    }, 100);
    clock.advance(149);
    expect(ran).toEqual([100]);
    clock.advance(1);
    expect(ran).toEqual([100, 150]);
  });

  test("a cleared timer never runs, and a zero delay runs on the next advance", () => {
    const clock = manualClock(0);
    const ran: string[] = [];
    const handle = clock.setTimeout(() => ran.push("cleared"), 10);
    clock.clearTimeout(handle);
    clock.setTimeout(() => ran.push("at once"), 0);
    clock.advance(0);
    expect(ran).toEqual(["at once"]);
    expect(clock.pending()).toEqual([]);
  });

  test("counts only the sleeps still awaited, never one whose signal ended it", async () => {
    const clock = manualClock(0);
    const stop = new AbortController();
    const kept = sleep(clock, 100, null);
    const dropped = sleep(clock, 200, stop.signal);
    expect(clock.pending()).toEqual([100, 200]);
    stop.abort("lost the race");
    await expect(dropped).rejects.toBe("lost the race");
    expect(clock.pending()).toEqual([100]);
    clock.advance(100);
    await kept;
  });
});

const loopTurns = async (count: number): Promise<void> => {
  for (let turn = 0; turn < count; turn += 1)
    await new Promise<void>((resolve) => setImmediate(resolve));
};

const MINUTE = 60_000;

const heldRead = (fake: FakeWorld, gate: Promise<void>): World => ({
  ...fake.world,
  files: {
    ...fake.world.files,
    read: async () => {
      await gate;
      return encoded("its own value");
    },
  },
});

describe("a world at rest", () => {
  test("time passes only once no call is unanswered: a read held open with no deadline round it keeps the clock still and is named, then answers its own value, a 60 s sleep fires at 60 s and the clock reads two minutes", async () => {
    const fake = fakeWorld(FAKE_START);
    const gate = Promise.withResolvers<void>();
    const bench = resting(fake.clock, fake.clock.advance, 1);
    const world = bench.world(heldRead(fake, gate.promise));
    const reading = world.files.read("/held");
    const fired: number[] = [];
    void sleep(world.clock, MINUTE, null).then(() => {
      fired.push(world.clock.now() - FAKE_START);
    });
    let passed = false;
    const passing = bench.passes(2 * MINUTE).then(() => {
      passed = true;
    });
    await loopTurns(5);
    const whileHeld = {
      moved: world.clock.now() - FAKE_START,
      fired: [...fired],
      passed,
      unanswered: bench.unanswered(),
    };
    gate.resolve();
    const read = decoded(await reading);
    await passing;
    expect(whileHeld).toEqual({
      moved: 0,
      fired: [],
      passed: false,
      unanswered: ["files.read /held"],
    });
    expect([
      read,
      fired,
      world.clock.now() - FAKE_START,
      bench.unanswered(),
    ]).toEqual(["its own value", [MINUTE], 2 * MINUTE, []]);
  });

  test("with a step of a minute, a 1 s heartbeat that reads a file before it arms again beats once a step: three minutes are three beats, not a hundred and eighty", async () => {
    const fake = fakeWorld(FAKE_START);
    const bench = resting(fake.clock, fake.clock.advance, MINUTE);
    const world = bench.world(fake.world);
    await world.files.writeAtomic("/beat", encoded("beat"));
    const beats: number[] = [];
    const beat = (): void => {
      beats.push(world.clock.now() - FAKE_START);
      void world.files
        .read("/beat")
        .then(() => world.clock.setTimeout(beat, 1_000));
    };
    world.clock.setTimeout(beat, 1_000);
    await bench.passes(3 * MINUTE);
    expect([beats, world.clock.now() - FAKE_START]).toEqual([
      [1_000, 61_000, 121_000],
      3 * MINUTE,
    ]);
  });

  test("until reads once at rest and moves straight to the next timer while the fact does not hold; with no timer left in its span it fails naming what it saw last", async () => {
    const fake = fakeWorld(FAKE_START);
    const bench = resting(fake.clock, fake.clock.advance, 1);
    const world = bench.world(fake.world);
    let rung = 0;
    const ring = (): void => {
      rung += 1;
      if (rung < 3) world.clock.setTimeout(ring, 20 * 1_000);
    };
    world.clock.setTimeout(ring, 20 * 1_000);
    const looks: number[] = [];
    const look = async (): Promise<number> => {
      looks.push(world.clock.now() - FAKE_START);
      return rung;
    };
    const seen = await bench.until(MINUTE, look, (count) => count === 2);
    const failed = await bench
      .until(MINUTE, look, (count) => count === 4)
      .then(
        () => "held",
        (error: Error) => error.message,
      );
    expect([seen, looks, failed]).toEqual([
      2,
      [0, 20_000, 40_000, 40_000, 60_000],
      `nothing more was due within 60 s of bench time while waiting for (count) => count === 4, and the last look saw 3`,
    ]);
  });

  test("cancelling a wire with bytes still unread lets rest settle instead of waiting forever", async () => {
    const fake = fakeWorld(FAKE_START);
    const bench = resting(fake.clock, fake.clock.advance, 1);
    const world = bench.world(fake.world);
    const accepting = await world.sockets.accept("/wire.sock");
    if (accepting.kind !== "accepting") throw new Error("expected accepting");
    const dialed = await world.sockets.dial("/wire.sock");
    if (dialed.kind !== "dialed") throw new Error("expected dialed");
    const accepted = await accepting.wires.getReader().read();
    await dialed.wire.write(encoded("in-flight"));
    expect(bench.unanswered()).toEqual([
      "9 bytes written to a wire and not yet read",
    ]);
    await accepted.value!.incoming.cancel();
    await bench.rest();
    await accepting.close();
    expect(bench.unanswered()).toEqual([]);
  });

  test("until waits on bytes still unread on one wire while another wire ends with bytes of its own unread, and answers once they are read", async () => {
    const fake = fakeWorld(FAKE_START);
    const bench = resting(fake.clock, fake.clock.advance, 1);
    const world = bench.world(fake.world);
    const accepting = await world.sockets.accept("/link.sock");
    if (accepting.kind !== "accepting") throw new Error("expected accepting");
    const wires = accepting.wires.getReader();
    const listing = await world.sockets.dial("/link.sock");
    const other = await world.sockets.dial("/link.sock");
    if (listing.kind !== "dialed" || other.kind !== "dialed")
      throw new Error("expected dialed");
    const listingFar = (await wires.read()).value!;
    const otherFar = (await wires.read()).value!;
    await listing.wire.write(encoded("listing"));
    await other.wire.write(encoded("gone"));
    await otherFar.incoming.cancel();
    let read = "";
    let settled = false;
    const waiting = bench
      .until(
        MINUTE,
        async () => read,
        (seen) => seen !== "",
      )
      .then((seen) => {
        settled = true;
        return seen;
      });
    await loopTurns(5);
    const whileUnread = { settled, unanswered: bench.unanswered() };
    read = decoded((await listingFar.incoming.getReader().read()).value!);
    expect([whileUnread, await waiting, bench.unanswered()]).toEqual([
      {
        settled: false,
        unanswered: ["7 bytes written to a wire and not yet read"],
      },
      "listing",
      [],
    ]);
    await accepting.close();
  });

  test("bytes a wire dialed from off the bench carries are not counted either way, so they never cancel the count of a wire on the bench", async () => {
    const fake = fakeWorld(FAKE_START);
    const bench = resting(fake.clock, fake.clock.advance, 1);
    const world = bench.world(fake.world);
    const accepting = await world.sockets.accept("/link.sock");
    if (accepting.kind !== "accepting") throw new Error("expected accepting");
    const wires = accepting.wires.getReader();
    const outside = await fake.world.sockets.dial("/link.sock");
    if (outside.kind !== "dialed") throw new Error("expected dialed");
    const outsideFar = (await wires.read()).value!;
    const listing = await world.sockets.dial("/link.sock");
    if (listing.kind !== "dialed") throw new Error("expected dialed");
    await wires.read();
    await listing.wire.write(encoded("listing"));
    await outside.wire.write(encoded("a request from outside"));
    await outsideFar.incoming.getReader().read();
    await outsideFar.write(encoded("its answer"));
    expect(bench.unanswered()).toEqual([
      "7 bytes written to a wire and not yet read",
    ]);
    await accepting.close();
  });

  test("a wire whose far end has finished writing still counts what it writes until the far end reads it", async () => {
    const fake = fakeWorld(FAKE_START);
    const bench = resting(fake.clock, fake.clock.advance, 1);
    const world = bench.world(fake.world);
    const accepting = await world.sockets.accept("/link.sock");
    if (accepting.kind !== "accepting") throw new Error("expected accepting");
    const dialed = await world.sockets.dial("/link.sock");
    if (dialed.kind !== "dialed") throw new Error("expected dialed");
    const far = (await accepting.wires.getReader().read()).value!;
    await far.end();
    const ended = await dialed.wire.incoming.getReader().read();
    await dialed.wire.write(encoded("last words"));
    const whileUnread = bench.unanswered();
    await far.incoming.getReader().read();
    expect([ended.done, whileUnread, bench.unanswered()]).toEqual([
      true,
      ["10 bytes written to a wire and not yet read"],
      [],
    ]);
    await accepting.close();
  });

  test("a wire dialed from off the bench and one dialed on it, both waiting before either is taken, each keep their own count", async () => {
    const fake = fakeWorld(FAKE_START);
    const bench = resting(fake.clock, fake.clock.advance, 1);
    const world = bench.world(fake.world);
    const accepting = await world.sockets.accept("/link.sock");
    if (accepting.kind !== "accepting") throw new Error("expected accepting");
    const wires = accepting.wires.getReader();
    const outside = await fake.world.sockets.dial("/link.sock");
    if (outside.kind !== "dialed") throw new Error("expected dialed");
    const listing = await world.sockets.dial("/link.sock");
    if (listing.kind !== "dialed") throw new Error("expected dialed");
    const outsideFar = (await wires.read()).value!;
    const listingFar = (await wires.read()).value!;
    await listing.wire.write(encoded("listing"));
    await outside.wire.write(encoded("a request from outside"));
    await outsideFar.incoming.getReader().read();
    await outsideFar.write(encoded("its answer"));
    const whileUnread = bench.unanswered();
    await listingFar.incoming.getReader().read();
    expect([whileUnread, bench.unanswered()]).toEqual([
      ["7 bytes written to a wire and not yet read"],
      [],
    ]);
    await accepting.close();
  });

  test("a dial that throws leaves no count behind for the next wire dialed on the same path", async () => {
    const fake = fakeWorld(FAKE_START);
    const bench = resting(fake.clock, fake.clock.advance, 1);
    let broken = true;
    const world = bench.world({
      ...fake.world,
      sockets: {
        ...fake.world.sockets,
        dial: async (socket) => {
          if (!broken) return fake.world.sockets.dial(socket);
          broken = false;
          throw new Error("the dial broke");
        },
      },
    });
    const accepting = await world.sockets.accept("/link.sock");
    if (accepting.kind !== "accepting") throw new Error("expected accepting");
    const failed = await world.sockets.dial("/link.sock").then(
      () => "dialed",
      (error: Error) => error.message,
    );
    const listing = await world.sockets.dial("/link.sock");
    if (listing.kind !== "dialed") throw new Error("expected dialed");
    const listingFar = (await accepting.wires.getReader().read()).value!;
    await listing.wire.write(encoded("listing"));
    const whileUnread = bench.unanswered();
    await listingFar.incoming.getReader().read();
    expect([failed, whileUnread, bench.unanswered()]).toEqual([
      "the dial broke",
      ["7 bytes written to a wire and not yet read"],
      [],
    ]);
    await accepting.close();
  });
});

describe("a manual clock whose wall time is set back", () => {
  test("now steps back while monotonic time and the timers armed run on as before", () => {
    const clock = manualClock(FAKE_START);
    const fired: number[] = [];
    clock.setTimeout(() => fired.push(clock.monotonic()), 1_000);
    clock.stepWall(-3_600_000);
    clock.advance(1_000);
    expect([clock.now(), clock.monotonic(), fired]).toEqual([
      FAKE_START - 3_600_000 + 1_000,
      1_000,
      [1_000],
    ]);
  });
});

describe("a manual clock's time zone", () => {
  test("is UTC until the test moves it, and reads the zone it was moved to after", () => {
    const clock = manualClock(FAKE_START);
    const before = clock.zone();
    clock.zoneTo("Asia/Tokyo");
    expect([before, clock.zone()]).toEqual(["UTC", "Asia/Tokyo"]);
  });
});

describe("a manual clock held", () => {
  test("moves on without running what came due, which runs late on the next advance", () => {
    const clock = manualClock(0);
    const ran: number[] = [];
    clock.setTimeout(() => ran.push(clock.now()), 250);
    clock.hold(1_500);
    expect([ran, clock.now(), clock.monotonic()]).toEqual([[], 1_500, 1_500]);
    clock.advance(0);
    expect(ran).toEqual([1_500]);
  });
});

describe("fake gauges", () => {
  test("read what the test set, and count the heap's reads", () => {
    const gauges = fakeGauges();
    gauges.heap({ kind: "reads", value: 2_000_000 });
    gauges.cpu({ kind: "reads", value: 12 });
    expect([
      gauges.heapBytes(),
      gauges.heapBytes(),
      gauges.cpuMs(),
      gauges.heapReads(),
    ]).toEqual([2_000_000, 2_000_000, 12, 2]);
  });

  test("set to fail, answer unknown instead of throwing, and read again once set back", () => {
    const gauges = fakeGauges();
    gauges.heap({ kind: "fails", why: "Failed to get memory usage" });
    gauges.cpu({ kind: "fails", why: "no thread time" });
    const failed = [gauges.heapBytes(), gauges.cpuMs()];
    gauges.heap({ kind: "reads", value: 5 });
    expect([...failed, gauges.heapBytes()]).toEqual([null, null, 5]);
  });
});

describe("seeded random bytes and ids", () => {
  test("the same seed draws the same bytes in every run, and another seed draws others", () => {
    const draw = (seed: bigint): number[] => {
      const bytes = new Uint8Array(20);
      seededRandom(seed).fill(bytes);
      return [...bytes];
    };
    expect(draw(7n)).toEqual(draw(7n));
    expect(draw(7n)).not.toEqual(draw(8n));
  });

  test("a fake world mints the same keys in every run", async () => {
    const minted = async (): Promise<readonly Uint8Array[]> => {
      const { crypto } = fakeWorld(FAKE_START).world;
      return [
        (await crypto.mint("agree")).public,
        (await crypto.mint("sign")).public,
      ];
    };
    const first = await minted();
    expect(await minted()).toEqual(first);
    expect(first[0]).not.toEqual(first[1]);
  });

  test("ids come in order: id-1, id-2, …", () => {
    const ids = seqIds();
    expect([ids.mint(), ids.mint(), ids.mint()]).toEqual([
      "id-1",
      "id-2",
      "id-3",
    ]);
  });
});

describe("a fake environment", () => {
  test("holds only what the test set", () => {
    const env = fakeEnv();
    expect(env.vars()).toEqual({});
    env.set("ONLY", "this");
    expect(env.vars()).toEqual({ ONLY: "this" });
  });
});

describe("fake processes", () => {
  test("record every command run or started, in order", async () => {
    const processes = fakeProcesses();
    processes.script("/bin/true", ends(""));
    await processes.run(command("/bin/true", ["a"], "/"), null);
    await processes.group(command("/bin/missing", [], "/"));
    expect(processes.ran().map((cmd) => [cmd.program, ...cmd.args])).toEqual([
      ["/bin/true", "a"],
      ["/bin/missing"],
    ]);
  });

  test("a run follows the script for the longest start of its arguments, the program's own otherwise", async () => {
    const processes = fakeProcesses();
    processes.script("git", ends("own"));
    processes.scriptArgs("git", ["status"], ends("status"));
    processes.scriptArgs("git", ["status", "--short"], ends("short"));
    const said = async (args: string[]): Promise<string> =>
      decoded((await processes.run(command("git", args, "/"), null)).stdout);
    expect(
      await Promise.all([
        said(["log"]),
        said(["status"]),
        said(["status", "--short", "x"]),
      ]),
    ).toEqual(["own", "status", "short"]);
  });

  test("a script given once answers the next matching run and then gives way to the standing one, each once in the order given", async () => {
    const processes = fakeProcesses();
    processes.scriptArgs("supabase", ["status"], ends("up"));
    processes.scriptOnce("supabase", ["status"], ends("down"));
    processes.scriptOnce("supabase", ["status"], ends("starting"));
    const said = async (): Promise<string> =>
      decoded(
        (
          await processes.run(
            command("supabase", ["status", "-o", "json"], "/"),
            null,
          )
        ).stdout,
      );
    expect([await said(), await said(), await said(), await said()]).toEqual([
      "down",
      "starting",
      "up",
      "up",
    ]);
    expect(processes.ran().length).toBe(4);
  });

  test("a script given once wins over a standing one with a longer start of the arguments", async () => {
    const processes = fakeProcesses();
    processes.scriptArgs("docker", ["ps", "-a"], ends("standing"));
    processes.scriptOnce("docker", ["ps"], ends("once"));
    const said = async (): Promise<string> =>
      decoded(
        (await processes.run(command("docker", ["ps", "-a", "-q"], "/"), null))
          .stdout,
      );
    expect([await said(), await said()]).toEqual(["once", "standing"]);
  });

  test("a run held by a running script ends once the same program and arguments are scripted to end, with that output", async () => {
    const processes = fakeProcesses();
    processes.scriptArgs("gh", ["pr"], RUNS);
    const held = processes.run(command("gh", ["pr", "view"], "/"), null);
    processes.scriptArgs("gh", ["pr"], ends("done"));
    expect(decoded((await held).stdout)).toBe("done");
  });

  test("a reboot ends every group by the kill signal and starts pgids over in a new boot", async () => {
    const processes = fakeProcesses();
    processes.script("sleep", RUNS);
    const before = await startedGroup(
      processes.group(command("sleep", [], "/")),
    );
    processes.reboot();
    expect(await before.wait()).toEqual({ kind: "signal", signal: KILLED });
    const after = await startedGroup(
      processes.group(command("sleep", [], "/")),
    );
    expect(after.id.pgid).toBe(before.id.pgid);
    expect(after.id.boot).not.toBe(before.id.boot);
    expect(processes.live()).toEqual([after.id]);
  });

  test("an id kept from before a reboot kills nothing, even when a group holds its pgid now", async () => {
    const processes = fakeProcesses();
    processes.script("sleep", RUNS);
    const before = await startedGroup(
      processes.group(command("sleep", [], "/")),
    );
    processes.reboot();
    const after = await startedGroup(
      processes.group(command("sleep", [], "/")),
    );
    expect(processes.kill(before.id)).toBe(false);
    expect(processes.live().map(groupIdText)).toEqual([groupIdText(after.id)]);
  });

  test("a test ends a running group with the exit it chooses", async () => {
    const processes = fakeProcesses();
    processes.script("sleep", RUNS);
    const group = await startedGroup(
      processes.group(command("sleep", [], "/")),
    );
    processes.end(group.id, { kind: "code", code: 4 });
    expect(await group.wait()).toEqual({ kind: "code", code: 4 });
  });

  test("a piped program scripted to run is played by the test, whether it asks before or after the program starts", async () => {
    const processes = fakeProcesses();
    processes.script("agent", RUNS);
    const asked = processes.piped();
    const first = await processes.pipe(command("agent", ["one"], "/"));
    const second = await processes.pipe(command("agent", ["two"], "/"));
    if (first.kind !== "started" || second.kind !== "started")
      throw new Error("a piped program did not start");
    const [early, late] = [await asked, await processes.piped()];
    expect([early.group, late.group]).toEqual([
      first.piped.group.id,
      second.piped.group.id,
    ]);
    await first.piped.input.write(encoded("ping"));
    await first.piped.input.close();
    expect(decoded(await new Response(early.sent).bytes())).toBe("ping");
    await early.says.write(encoded("pong"));
    await early.says.close();
    expect(decoded(await new Response(first.piped.output).bytes())).toBe(
      "pong",
    );
  });

  test("a piped program scripted to run says on its error stream what the test has it say, the last 16 KiB of it kept", async () => {
    const processes = fakeProcesses();
    processes.script("agent", RUNS);
    const started = await processes.pipe(command("agent", [], "/"));
    if (started.kind !== "started")
      throw new Error("the piped program did not start");
    const program = await processes.piped();
    expect(started.piped.errors()).toEqual(new Uint8Array());
    await program.errors.write(encoded("x".repeat(ERRORS_KEPT)));
    await program.errors.write(encoded("warned"));
    const said = decoded(started.piped.errors());
    expect([said.length, said.endsWith("xwarned")]).toEqual([
      ERRORS_KEPT,
      true,
    ]);
  });

  test("a piped program scripted to end has printed its output and ended", async () => {
    const processes = fakeProcesses();
    processes.script("version", ends("1.0\n"));
    const started = await processes.pipe(command("version", [], "/"));
    if (started.kind !== "started")
      throw new Error("the piped program did not start");
    expect(decoded(await new Response(started.piped.output).bytes())).toBe(
      "1.0\n",
    );
    expect(await started.piped.group.wait()).toEqual({ kind: "code", code: 0 });
  });
});

describe("files in memory", () => {
  test("a lock held refuses a second holder in this one process, so a test needs no second process", async () => {
    const files = memFiles();
    const taken = await files.lock("/locks/one", "first");
    expect(await files.lock("/locks/one", "second")).toEqual({
      kind: "held",
      by: "first",
    });
    if (taken.kind === "locked") await taken.lock.release();
    expect((await files.lock("/locks/one", "second")).kind).toBe("locked");
  });

  test("a restart drops process locks and an old release cannot release the new holder", async () => {
    const files = memFiles();
    const first = await files.lock("/locks/one", "builder");
    if (first.kind !== "locked") throw new Error("the first lock was refused");
    files.dropLocks();
    expect((await files.lock("/locks/one", "builder")).kind).toBe("locked");
    await first.lock.release();
    expect(await files.lock("/locks/one", "other")).toEqual({
      kind: "held",
      by: "builder",
    });
  });

  test("a released lock released again never frees the next holder's", async () => {
    const files = memFiles();
    const first = await files.lock("/locks/one", "first");
    if (first.kind !== "locked") throw new Error("the first lock was refused");
    await first.lock.release();
    await files.lock("/locks/one", "second");
    await first.lock.release();
    expect(await files.lock("/locks/one", "third")).toEqual({
      kind: "held",
      by: "second",
    });
  });

  test("a symlink set up at once is followed by every path through it, a loop refused", async () => {
    const files = memFiles();
    await files.writeAtomic("/real/note", encoded("note"));
    files.link("/real", "/linked");
    files.link("/loop", "/loop");
    expect(decoded(await files.read("/linked/note"))).toBe("note");
    await expect(files.read("/loop")).rejects.toThrow("too many symlinks");
  });

  test("after a power cut what was written durably or appended stands, a durable write renamed stands, and every other write is empty", async () => {
    const files = memFiles();
    await files.writeDurable("/shed/durable", encoded("durable"));
    await files.appendPrivate("/shed/log", encoded("line"));
    await files.writeDurable("/shed/moving", encoded("moved"));
    await files.rename("/shed/moving", "/shed/moved");
    await files.writeAtomic("/shed/atomic", encoded("atomic"));
    await files.writePrivate("/shed/private", encoded("private"));
    await files.writeProgram("/shed/program", encoded("program"));
    await files.copyPrivate("/shed/durable", "/shed/copy", 100);
    await files.flushFolder("/shed");

    files.cut();

    const read = await Promise.all(
      ["durable", "log", "moved", "atomic", "private", "program", "copy"].map(
        async (name) => decoded(await files.read(`/shed/${name}`)),
      ),
    );
    expect(read).toEqual(["durable", "line", "moved", "", "", "", ""]);
  });

  test("after a power cut a file made in a folder not flushed since is gone, durable or not, and one already there stands", async () => {
    const files = memFiles();
    await files.writeDurable("/shed/kept", encoded("kept"));
    await files.flushFolder("/shed");
    await files.writeDurable("/shed/kept", encoded("again"));
    await files.writeDurable("/shed/new", encoded("new"));
    await files.writeDurable("/loft/new", encoded("new"));
    await files.flushFolder("/loft");

    files.cut();

    expect([
      await files.kind("/shed/kept"),
      await files.kind("/shed/new"),
      await files.kind("/loft/new"),
    ]).toEqual([{ kind: "file" }, { kind: "missing" }, { kind: "file" }]);
  });
});

describe("scripted http", () => {
  test("answers each scripted answer once, in order, and nothing unscripted", async () => {
    const http = fakeHttp();
    const get = {
      method: "GET" as const,
      url: "http://fake/a",
      redirects: "follow" as const,
      socket: null,
      headers: [],
      body: new Uint8Array(),
    };
    http.respond("GET", get.url, {
      kind: "response",
      status: 200,
      headers: [],
      body: encoded("one"),
    });
    http.respond("GET", get.url, { kind: "broken", why: "reset" });
    const answers = [
      await http.send(get, null),
      await http.send(get, null),
      await http.send(get, null),
    ];
    expect(answers.map((answer) => answer.kind)).toEqual([
      "response",
      "broken",
      "unreachable",
    ]);
    expect(http.sent()).toHaveLength(3);
  });
});

describe("the fake world", () => {
  test("hands the world the same fakes it hands the test", () => {
    const fake = fakeWorld(FAKE_START);
    fake.env.set("SEEN", "yes");
    fake.clock.advance(5);
    fake.gauges.heap({ kind: "reads", value: 9 });
    expect([
      fake.world.env.var("SEEN"),
      fake.world.clock.now(),
      fake.world.gauges.heapBytes(),
    ]).toEqual(["yes", FAKE_START + 5, 9]);
  });
});
