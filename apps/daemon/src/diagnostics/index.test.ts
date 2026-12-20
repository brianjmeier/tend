import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { diagnostics, type Entry } from "./index";

const MB = 1_000_000;
const AN_HOUR = 3_600_000;
const HEAP_UNREADABLE =
  "the heap in use could not be read; blocked-beat lines leave out what garbage collection freed until it can be";
const CPU_UNREADABLE =
  "the main thread's CPU time could not be read; the busy-minute line is left out until it can be";

const watched = () => {
  const fake = fakeWorld(FAKE_START);
  const lines: string[] = [];
  const watch = diagnostics({
    clock: fake.clock,
    gauges: fake.gauges,
    write: (line) => {
      lines.push(line);
    },
  });
  return { fake, lines, watch };
};

const entry = (subject: string, words: string): Entry => ({
  kind: "git",
  reason: "fatal",
  subject,
  words,
});

describe("log groups", () => {
  test("entries of the same kind, reason and subject are one group, counted, with when it was first and last seen", () => {
    const { fake, watch } = watched();
    watch.log(entry("the archive", "fatal: bad object"));
    fake.clock.advance(5_000);
    watch.log(entry("the archive", "fatal: bad object again"));
    watch.log({
      kind: "git",
      reason: "fatal",
      subject: "the worktree",
      words: "fatal: no worktree",
    });
    fake.clock.advance(1_000);
    watch.log(entry("the archive", "fatal: bad object once more"));
    expect(watch.groups()).toEqual([
      {
        kind: "git",
        reason: "fatal",
        subject: "the archive",
        words: "fatal: bad object once more",
        count: 3,
        firstSeen: FAKE_START,
        lastSeen: FAKE_START + 6_000,
      },
      {
        kind: "git",
        reason: "fatal",
        subject: "the worktree",
        words: "fatal: no worktree",
        count: 1,
        firstSeen: FAKE_START + 5_000,
        lastSeen: FAKE_START + 5_000,
      },
    ]);
  });

  test("a group's first entry is written, and a repeat only once a minute, with how many times it happened since", () => {
    const { fake, lines, watch } = watched();
    watch.log(entry("the archive", "fatal: bad object"));
    fake.clock.advance(10_000);
    watch.log(entry("the archive", "fatal: bad object"));
    fake.clock.advance(10_000);
    watch.log(entry("the archive", "fatal: bad object"));
    fake.clock.advance(41_000);
    watch.log(entry("the archive", "fatal: bad object, later"));
    fake.clock.advance(1_000);
    watch.log(entry("the archive", "fatal: bad object"));
    expect(lines).toEqual([
      "fatal: bad object",
      "fatal: bad object, later (3 times since it was last written)",
    ]);
  });

  test("a repeat that never comes again is still written by the watch once its minute has passed, once", () => {
    const { fake, lines, watch } = watched();
    watch.watch(new AbortController().signal);
    watch.log(entry("the archive", "fatal: bad object"));
    fake.clock.advance(10_000);
    watch.log(entry("the archive", "fatal: no such ref"));
    watch.log(entry("the worktree", "fatal: no worktree"));
    fake.clock.advance(49_000);
    expect(lines).toEqual(["fatal: bad object", "fatal: no worktree"]);

    fake.clock.advance(1_000);
    expect(lines).toEqual([
      "fatal: bad object",
      "fatal: no worktree",
      "fatal: no such ref",
    ]);

    watch.log(entry("the archive", "fatal: bad object"));
    watch.log(entry("the archive", "fatal: locked"));
    fake.clock.advance(120_000);
    expect(lines.slice(3)).toEqual([
      "fatal: locked (2 times since it was last written)",
    ]);
  });

  test("at most 200 groups are kept, and the one seen longest ago goes first", () => {
    const { watch } = watched();
    for (let at = 0; at < 200; at += 1)
      watch.log(entry(`subject ${at}`, `words ${at}`));
    watch.log(entry("subject 0", "words 0"));
    watch.log(entry("subject 200", "words 200"));
    const subjects = watch.groups().map((group) => group.subject);
    expect([
      subjects.length,
      subjects[0],
      subjects[1],
      subjects.includes("subject 1"),
      subjects.at(-1),
    ]).toEqual([200, "subject 200", "subject 0", false, "subject 2"]);
  });
});

describe("report", () => {
  test("logs what failed with the error's words and never throws, for an error, words, nothing, or a thing with no words", () => {
    const { lines, watch } = watched();
    const wordless = Object.create(null) as unknown;
    expect(() => {
      watch.report("the worktree sweep", new Error("disk full"));
      watch.report("the courier", "the far machine went away");
      watch.report("the listener", undefined);
      watch.report("the board write", wordless);
    }).not.toThrow();
    expect(lines).toEqual([
      "the worktree sweep: disk full",
      "the courier: the far machine went away",
      "the listener: no error was given",
      "the board write: an error that could not be put in words",
    ]);
    expect(
      watch
        .groups()
        .map(({ kind, reason, subject }) => [kind, reason, subject]),
    ).toEqual([
      ["error", "failed", "the board write"],
      ["error", "failed", "the listener"],
      ["error", "failed", "the courier"],
      ["error", "failed", "the worktree sweep"],
    ]);
  });
});

describe("phases", () => {
  test("each finished phase is stamped in order with how long it took, a phase that throws too, and its error reaches the caller", async () => {
    const { fake, watch } = watched();
    const opened = await watch.phase("open the state", async () => {
      fake.clock.hold(30);
      return "opened";
    });
    const loading = watch.phase("load the code", async () => {
      fake.clock.hold(20);
      throw new Error("the code did not build");
    });
    await expect(loading).rejects.toThrow("the code did not build");
    expect([opened, watch.stamps()]).toEqual([
      "opened",
      [
        { name: "open the state", ms: 30 },
        { name: "load the code", ms: 20 },
      ],
    ]);
  });

  test("a held call answers what its work answers, and its error reaches the caller", () => {
    const { watch } = watched();
    expect(watch.held("boards.present", () => 7)).toBe(7);
    expect(() =>
      watch.held("boards.present", () => {
        throw new Error("no board");
      }),
    ).toThrow("no board");
  });
});

describe("the beat", () => {
  test("a beat on time logs nothing", () => {
    const { fake, lines, watch } = watched();
    watch.watch(new AbortController().signal);
    fake.clock.advance(10_000);
    expect(lines).toEqual([]);
  });

  test("a beat more than a second late logs how long the main thread was blocked, what held it, the phases in flight and what garbage collection freed", () => {
    const { fake, lines, watch } = watched();
    fake.gauges.heap({ kind: "reads", value: 50 * MB });
    watch.watch(new AbortController().signal);
    fake.clock.advance(250);
    void watch.phase("load the code", () => new Promise<void>(() => {}));
    watch.held("boards.present", () => {
      fake.clock.hold(1_200);
    });
    watch.held("the worktree sweep", () => {
      fake.clock.hold(300);
    });
    fake.gauges.heap({ kind: "reads", value: 20 * MB });
    fake.clock.advance(0);
    expect(lines).toEqual([
      "the main thread was blocked for 1250 ms while boards.present (1200 ms), the worktree sweep (300 ms) ran, in load the code (1250 ms); garbage collection freed 30 MB meanwhile",
    ]);
  });

  test("a block with nothing named says so", () => {
    const { fake, lines, watch } = watched();
    watch.watch(new AbortController().signal);
    fake.clock.hold(1_500);
    fake.clock.advance(0);
    expect(lines).toEqual([
      "the main thread was blocked for 1250 ms while no named call ran; garbage collection freed 0 MB meanwhile",
    ]);
  });

  test("every block is one group about the main thread, however its holders differ, counted, with the latest holders in its words", () => {
    const { fake, watch } = watched();
    watch.watch(new AbortController().signal);
    for (let garden = 0; garden < 30; garden += 1) {
      watch.held(`the listener pr.orphans looking as garden ${garden}`, () => {
        fake.clock.hold(1_500);
      });
      fake.clock.advance(0);
    }
    watch.held("machines.signIn.underWay", () => {
      fake.clock.hold(1);
    });
    fake.clock.hold(1_500);
    fake.clock.advance(0);
    expect(
      watch
        .groups()
        .map((group) => [group.kind, group.subject, group.count, group.words]),
    ).toEqual([
      [
        "blocked",
        "the main thread",
        31,
        "the main thread was blocked for 1251 ms while machines.signIn.underWay (1 ms) ran; garbage collection freed 0 MB meanwhile",
      ],
    ]);
  });

  test("with the heap unreadable, a block leaves out what was freed, and says so once an hour", () => {
    const { fake, lines, watch } = watched();
    fake.gauges.heap({ kind: "fails", why: "Failed to get memory usage" });
    watch.watch(new AbortController().signal);
    const block = (): void => {
      watch.held("boards.present", () => {
        fake.clock.hold(1_500);
      });
      fake.clock.advance(0);
    };
    block();
    fake.clock.advance(120_000);
    block();
    const withinTheHour = [...lines];
    fake.clock.advance(AN_HOUR);
    block();
    const blocked =
      "the main thread was blocked for 1250 ms while boards.present (1500 ms) ran";
    expect(withinTheHour).toEqual([HEAP_UNREADABLE, blocked, blocked]);
    expect(lines.slice(withinTheHour.length)).toEqual([
      HEAP_UNREADABLE,
      blocked,
    ]);
  });

  test("the heap is read at beats only, never once per held call", () => {
    const { fake, watch } = watched();
    watch.watch(new AbortController().signal);
    const before = fake.gauges.heapReads();
    for (let call = 0; call < 100; call += 1)
      watch.held("tendies.list", () => call);
    fake.clock.advance(500);
    expect(fake.gauges.heapReads() - before).toBe(2);
  });

  test("the watch stops with its signal and arms nothing after it, and a stopped signal arms nothing at all", () => {
    const { fake, lines, watch } = watched();
    const stop = new AbortController();
    watch.watch(stop.signal);
    fake.clock.advance(1_000);
    stop.abort();
    const armedAfterStop = fake.clock.pending();
    fake.clock.hold(5_000);
    fake.clock.advance(AN_HOUR);
    const stopped = new AbortController();
    stopped.abort();
    watch.watch(stopped.signal);
    expect([armedAfterStop, fake.clock.pending(), lines]).toEqual([[], [], []]);
  });

  test("a second watch while one runs starts no second beat, and one after it stopped beats again", () => {
    const { fake, watch } = watched();
    const first = new AbortController();
    watch.watch(first.signal);
    watch.watch(new AbortController().signal);
    const whileOneRuns = fake.clock.pending();
    first.abort();
    watch.watch(new AbortController().signal);
    expect([whileOneRuns, fake.clock.pending()]).toEqual([[250], [250]]);
  });
});

describe("a sink that throws", () => {
  test("never reaches the caller of log, and the entry is still grouped", () => {
    const fake = fakeWorld(FAKE_START);
    const watch = diagnostics({
      clock: fake.clock,
      gauges: fake.gauges,
      write: () => {
        throw new Error("stderr is closed");
      },
    });
    watch.log(entry("the archive", "fatal: bad object"));
    fake.clock.advance(61_000);
    watch.log(entry("the archive", "fatal: bad object"));
    watch.report("the sweep", new Error("no worktree"));
    expect(watch.groups().map((group) => [group.subject, group.count])).toEqual(
      [
        ["the sweep", 1],
        ["the archive", 2],
      ],
    );
  });

  test("never reaches the beat, which keeps beating", () => {
    const fake = fakeWorld(FAKE_START);
    const watch = diagnostics({
      clock: fake.clock,
      gauges: fake.gauges,
      write: () => {
        throw new Error("stderr is closed");
      },
    });
    watch.watch(new AbortController().signal);
    fake.clock.hold(1_500);
    fake.clock.advance(0);
    expect([
      watch.groups().map((group) => group.kind),
      fake.clock.pending(),
    ]).toEqual([["blocked"], [250]]);
  });
});

describe("the busy minute", () => {
  const HOLDERS: readonly (readonly [string, number])[] = [
    ["boards.present", 400],
    ["the worktree sweep", 200],
    ["tendies.list", 100],
    ["mail.deliver", 50],
    ["the listener's look", 20],
    ["asks.list", 10],
  ];

  const busyMinute = (
    fake: ReturnType<typeof fakeWorld>,
    watch: ReturnType<typeof watched>["watch"],
  ): void => {
    for (let second = 0; second < 60; second += 1) {
      for (const [name, ms] of HOLDERS)
        watch.held(name, () => {
          fake.clock.hold(ms);
        });
      fake.clock.advance(220);
    }
  };

  test("a minute over half a core names the five that held it longest, with their shares", () => {
    const { fake, lines, watch } = watched();
    watch.watch(new AbortController().signal);
    busyMinute(fake, watch);
    fake.gauges.cpu({ kind: "reads", value: 47_000 });
    fake.clock.advance(1_000);
    expect(lines).toEqual([
      "the main thread was busy 78% of the last 60 s; held longest by boards.present (40%), the worktree sweep (20%), tendies.list (10%), mail.deliver (5%), the listener's look (2%)",
    ]);
  });

  test("a span held inside another is counted once, under the inner name, so the shares never add past the minute", () => {
    const { fake, lines, watch } = watched();
    watch.watch(new AbortController().signal);
    for (let second = 0; second < 60; second += 1) {
      watch.held("the window's data", () => {
        fake.clock.hold(100);
        watch.held("the roster", () => {
          fake.clock.hold(300);
        });
      });
      fake.clock.advance(600);
    }
    fake.gauges.cpu({ kind: "reads", value: 40_000 });
    fake.clock.advance(1_000);
    expect(lines).toEqual([
      "the main thread was busy 67% of the last 60 s; held longest by the roster (30%), the window's data (10%)",
    ]);
  });

  test("a quiet minute logs nothing", () => {
    const { fake, lines, watch } = watched();
    watch.watch(new AbortController().signal);
    fake.gauges.cpu({ kind: "reads", value: 10_000 });
    fake.clock.advance(120_000);
    expect(lines).toEqual([]);
  });

  test("with the CPU time unreadable when a minute starts, its busy line is left out and says so once an hour, and the next minute is measured", () => {
    const { fake, lines, watch } = watched();
    fake.gauges.cpu({ kind: "fails", why: "no thread time" });
    watch.watch(new AbortController().signal);
    busyMinute(fake, watch);
    fake.gauges.cpu({ kind: "reads", value: 47_000 });
    fake.clock.advance(1_000);
    const unmeasured = [...lines];
    fake.gauges.cpu({ kind: "reads", value: 94_000 });
    busyMinute(fake, watch);
    expect(unmeasured).toEqual([CPU_UNREADABLE]);
    expect(
      lines
        .slice(1)
        .map((line) => line.startsWith("the main thread was busy ")),
    ).toEqual([true]);
  });
});
