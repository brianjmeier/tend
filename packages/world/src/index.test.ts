import { describe, expect, test } from "bun:test";

import { manualClock } from "./manual-clock";
import {
  branchRef,
  endMarkerOf,
  folderOf,
  gauge,
  handedOn,
  hexOf,
  isLoopback,
  nameOf,
  nowAt,
  outputBeforeMarker,
  outputWords,
  parseBranch,
  parseCommitId,
  parseGroupId,
  parseMachineId,
  parseRefName,
  sleep,
  stampOf,
  thrownWords,
  tokenOf,
  within,
  type Output,
} from "./index";

const refusedAs = (parsed: unknown): string | null =>
  typeof parsed === "object" &&
  parsed !== null &&
  "kind" in parsed &&
  parsed.kind === "refused" &&
  "name" in parsed
    ? String(parsed.name)
    : null;

describe("the names ports share", () => {
  test("a machine is letters, digits, `-` and `.`, starting and ending with a letter or digit, at most 64 long", () => {
    expect<unknown[]>([
      parseMachineId("devbox"),
      parseMachineId("mac-mini.local"),
      parseMachineId("a"),
    ]).toEqual(["devbox", "mac-mini.local", "a"]);
    expect(
      ["-devbox", "devbox.", "", "has space", "x".repeat(65)].map((text) =>
        refusedAs(parseMachineId(text)),
      ),
    ).toEqual(Array(5).fill("machine name"));
  });

  test("a branch is what git takes as one", () => {
    expect<unknown[]>([
      parseBranch("main"),
      parseBranch("ferns/ex-4325"),
    ]).toEqual(["main", "ferns/ex-4325"]);
    const refused = [
      "-x",
      "HEAD",
      "a..b",
      "a@{1}",
      "@",
      "a.",
      "a b",
      "a~1",
      "a:b",
      "a/.hidden",
      "a.lock",
      "a//b",
      "a\\b",
    ];
    expect(refused.map((text) => refusedAs(parseBranch(text)))).toEqual(
      Array(refused.length).fill("branch name"),
    );
  });

  test("a full ref sits under refs/, and a branch's is refs/heads/<branch>", () => {
    expect<unknown>(parseRefName("refs/tend/archive/one")).toBe(
      "refs/tend/archive/one",
    );
    expect([
      refusedAs(parseRefName("heads/main")),
      refusedAs(parseRefName("refs/")),
    ]).toEqual(["full ref name", "full ref name"]);
    const branch = parseBranch("main");
    if (typeof branch !== "string") throw new Error("main is a branch");
    expect<unknown>(branchRef(branch)).toBe("refs/heads/main");
  });

  test("a commit is 40 lowercase hex digits, or 64", () => {
    expect<unknown[]>([
      parseCommitId("a".repeat(40)),
      parseCommitId("0".repeat(64)),
    ]).toEqual(["a".repeat(40), "0".repeat(64)]);
    expect(
      ["A".repeat(40), "a".repeat(39), "g".repeat(40)].map((text) =>
        refusedAs(parseCommitId(text)),
      ),
    ).toEqual(Array(3).fill("commit id"));
  });

  test("a process group id reads from its stored text `pgid@boot`, and nothing else does", () => {
    expect<unknown>(parseGroupId("4242@1700000000")).toEqual({
      pgid: 4242,
      boot: 1_700_000_000,
    });
    expect(
      ["4242", "x@1", "1@x", "@1"].map((text) => refusedAs(parseGroupId(text))),
    ).toEqual(Array(4).fill("process group id"));
  });
});

describe("a sleep on the timers", () => {
  test("ends once its delay has passed, and not before", async () => {
    const clock = manualClock(0);
    let woke = false;
    const sleeping = sleep(clock, 250, null).then(() => {
      woke = true;
    });
    clock.advance(249);
    await Promise.resolve();
    const early = woke;
    clock.advance(1);
    await sleeping;
    expect([early, woke]).toEqual([false, true]);
  });

  test("is refused with its signal's reason when the signal ends it, and leaves no timer behind", async () => {
    const clock = manualClock(0);
    const stop = new AbortController();
    const sleeping = sleep(clock, 250, stop.signal);
    stop.abort("done");
    await expect(sleeping).rejects.toBe("done");
    expect(clock.pending()).toEqual([]);
  });
});

describe("work held to a limit", () => {
  test("work that answers in time is the answer, and leaves no timer behind", async () => {
    const clock = manualClock(0);
    expect(
      await within(clock, 250, Promise.resolve("done"), () => "late"),
    ).toBe("done");
    expect(clock.pending()).toEqual([]);
  });

  test("work still running at the limit is answered by what late says", async () => {
    const clock = manualClock(0);
    const answer = within(
      clock,
      250,
      new Promise<string>(() => {}),
      () => "late",
    );
    clock.advance(250);
    expect(await answer).toBe("late");
  });
});

describe("a gauge", () => {
  test("answers what its reading answers", () => {
    expect(gauge(() => 42)()).toBe(42);
  });

  test("answers unknown when its reading throws or is no number, and never throws", () => {
    const throwing = gauge(() => {
      throw new Error("Failed to get memory usage");
    });
    expect([
      throwing(),
      gauge(() => Number.NaN)(),
      gauge(() => Number.POSITIVE_INFINITY)(),
      gauge(() => -1)(),
    ]).toEqual([null, null, null, null]);
  });
});

describe("a terminal's end marker", () => {
  test("a terminal leader's end marker is cut from the output wherever chunks split it, and nothing after it is passed on", () => {
    const marker = endMarkerOf("nonce-1");
    const bytes = (text: string) => new TextEncoder().encode(text);
    const text = (data: Uint8Array) => new TextDecoder().decode(data);
    const whole = `last words\r\n${marker}typed after`;
    for (let split = 0; split <= whole.length; split += 1) {
      const scan = outputBeforeMarker(marker);
      const first = scan(bytes(whole.slice(0, split)));
      const second = first.ended
        ? { data: new Uint8Array(0), ended: true }
        : scan(bytes(whole.slice(split)));
      expect([text(first.data) + text(second.data), second.ended]).toEqual([
        "last words\r\n",
        true,
      ]);
    }
    const scan = outputBeforeMarker(marker);
    expect(text(scan(bytes(endMarkerOf("nonce-2"))).data)).toBe(
      endMarkerOf("nonce-2"),
    );
    expect([
      text(scan(bytes("\x1b]tend")).data),
      text(scan(bytes(" not a marker")).data),
    ]).toEqual(["", "\x1b]tend not a marker"]);
  });
});

describe("a moment in words", () => {
  test("a moment in milliseconds reads as its ISO text in UTC, and now reads as the clock's now", () => {
    expect([
      stampOf(0),
      stampOf(1_700_000_000_123),
      nowAt({ now: () => 1_700_000_000_123 }),
    ]).toEqual([
      "1970-01-01T00:00:00.000Z",
      "2023-11-14T22:13:20.123Z",
      "2023-11-14T22:13:20.123Z",
    ]);
  });
});

describe("bytes in hex", () => {
  test("each byte is two lowercase hex digits, in order", () => {
    expect([
      hexOf(new Uint8Array([0, 9, 171, 255])),
      hexOf(new Uint8Array()),
    ]).toEqual(["0009abff", ""]);
  });

  test("a token is that many bytes drawn from the random source, in hex", () => {
    const random = {
      fill: (bytes: Uint8Array) => {
        bytes.forEach((_, at) => {
          bytes[at] = at + 250;
        });
      },
    };
    expect(tokenOf(random, 4)).toBe("fafbfcfd");
  });
});

describe("what a finished process said", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  const output = (
    exit: Output["exit"],
    stdout: string,
    stderr: string,
  ): Output => ({
    exit,
    stdout: bytes(stdout),
    stderr: bytes(stderr),
  });

  test("its trimmed errors first, then its trimmed output, then how it ended; a program that never started says why", () => {
    expect([
      outputWords(output({ kind: "code", code: 1 }, "out\n", "  broke\n")),
      outputWords(output({ kind: "code", code: 1 }, " out \n", " \n")),
      outputWords(output({ kind: "code", code: 3 }, "", "")),
      outputWords(output({ kind: "signal", signal: 9 }, "", "")),
      outputWords(
        output({ kind: "not-started", why: "no such program" }, "out", "err"),
      ),
    ]).toEqual([
      "broke",
      "out",
      "it ended with code 3",
      "it ended with signal 9",
      "no such program",
    ]);
  });
});

describe("variables handed on to a child", () => {
  test("each named variable that is set, in the order named, and none that is not", () => {
    const set: Record<string, string> = { HOME: "/home/a", PATH: "/bin" };
    expect(
      handedOn({ var: (name) => set[name] ?? null }, [
        "PATH",
        "TMPDIR",
        "HOME",
      ]),
    ).toEqual([
      ["PATH", "/bin"],
      ["HOME", "/home/a"],
    ]);
  });
});

describe("a thrown value in words", () => {
  test("an error says its message, and anything else says itself", () => {
    expect([
      thrownWords(new Error("it broke")),
      thrownWords("plain words"),
      thrownWords(42),
      thrownWords(null),
    ]).toEqual(["it broke", "plain words", "42", "null"]);
  });
});

describe("a path's parts", () => {
  test("its name is what follows the last slash, and its folder is what comes before it", () => {
    expect([
      nameOf("/home/a/notes.md"),
      nameOf("/home/a/"),
      nameOf("notes.md"),
    ]).toEqual(["notes.md", "", "notes.md"]);
    expect([
      folderOf("/home/a/notes.md"),
      folderOf("/notes.md"),
      folderOf("/home/a/"),
    ]).toEqual(["/home/a", "", "/home/a"]);
  });
});

test("an address on this computer is loopback by name, the whole 127 block and ::1", () => {
  expect(
    [
      "http://127.0.0.1:8080",
      "http://127.4.5.6",
      "http://localhost:8080",
      "http://app.localhost",
      "http://[::1]:8080",
      "https://relay.example.com",
      "http://192.168.1.4:8080",
    ].map(isLoopback),
  ).toEqual([true, true, true, true, true, false, false]);
});
