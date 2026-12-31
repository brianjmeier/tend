import { describe, expect, test } from "bun:test";
import { fakeProcesses } from "../../../../packages/world/src/fake";
import { NEEDS_MAC, overlayOn, type HomeSees, type ScreenRead } from "./index";

const DAEMON = "/Applications/Tend.app/Contents/MacOS/tend-daemon";
const HELPER = "/Applications/Tend.app/Contents/MacOS/tend-computer";
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (said: Uint8Array) => new TextDecoder().decode(said);
const ends = (code: number, stdout: string, stderr: string) =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code },
      stdout: bytes(stdout),
      stderr: bytes(stderr),
    },
  }) as const;
const NOTES = { bundle: "com.example.notes", team: "HARBOUR" };
const SEES: HomeSees = {
  allowed: [NOTES],
  exclude: ["com.1password.1password"],
};
const NOTHING: HomeSees = { allowed: [], exclude: [] };
const seen: ScreenRead = {
  kind: "seen",
  fingerprint: "AAAA",
  app: "Notes",
  title: "Shopping",
  text: "oat milk",
  of: [NOTES],
  pid: 70,
};

const never = () => new AbortController().signal;

const made = (program: string) => {
  const processes = fakeProcesses();
  return {
    processes,
    overlay: overlayOn({ processes, program }),
  };
};

describe("glancing at the Mac's screen", () => {
  test.each([DAEMON, "/Applications/Tend.app/Contents/MacOS/tend-runtime"])(
    "returns what the helper beside %s saw, with the allowed and the left-out apps on stdin",
    async (program) => {
      const { processes, overlay } = made(program);
      processes.script(HELPER, ends(0, `${JSON.stringify(seen)}\n`, ""));
      expect(await overlay.glance(SEES, never())).toEqual({
        kind: "read",
        answer: seen,
      });
      expect(
        processes
          .ran()
          .map((ran) => [
            ran.program,
            ran.args,
            ran.env,
            JSON.parse(text(ran.stdin)),
          ]),
      ).toEqual([[HELPER, [], [], { action: "glance", ...SEES }]]);
    },
  );

  test("off the Mac, or with no helper beside the daemon, it is refused without running anything", async () => {
    const away = made("/usr/local/bin/tend");
    expect(await away.overlay.glance(NOTHING, never())).toEqual({
      kind: "refused",
      error: "invalid",
      why: NEEDS_MAC,
    });
    expect(away.processes.ran()).toEqual([]);
    const missing = made(DAEMON);
    expect(await missing.overlay.glance(NOTHING, never())).toEqual({
      kind: "refused",
      error: "invalid",
      why: NEEDS_MAC,
    });
  });

  test("the helper's own words are the refusal when it fails, and an incomplete glance is refused", async () => {
    const failed = made(DAEMON);
    failed.processes.script(
      HELPER,
      ends(1, "", "This computer needs Screen Recording."),
    );
    expect(await failed.overlay.glance(NOTHING, never())).toEqual({
      kind: "refused",
      error: "invalid",
      why: "This computer needs Screen Recording.",
    });
    const partial = made(DAEMON);
    partial.processes.script(
      HELPER,
      ends(0, JSON.stringify({ app: "Terminal" }), ""),
    );
    const read = await partial.overlay.glance(NOTHING, never());
    expect(
      read.kind === "refused" &&
        read.why.startsWith("This computer returned an incomplete glance"),
    ).toBe(true);
  });
});

describe("asking the Mac for Tend's permissions", () => {
  test("runs the helper with the allow action and answers which permissions macOS gave", async () => {
    const { processes, overlay } = made(DAEMON);
    processes.script(
      HELPER,
      ends(
        0,
        JSON.stringify({
          screen: true,
          accessibility: false,
        }),
        "",
      ),
    );
    expect(await overlay.allow(["seeing"], never())).toEqual({
      kind: "read",
      answer: {
        screen: true,
        accessibility: false,
      },
    });
    expect(
      processes.ran().map((ran) => [ran.program, JSON.parse(text(ran.stdin))]),
    ).toEqual([[HELPER, { action: "allow", senses: ["seeing"] }]]);
  });

  test("off the Mac it is refused without running anything, and an incomplete answer is refused", async () => {
    const away = made("/usr/local/bin/tend");
    const partial = made(DAEMON);
    partial.processes.script(
      HELPER,
      ends(0, JSON.stringify({ screen: true }), ""),
    );
    const read = await partial.overlay.allow(["seeing"], never());
    expect([
      await away.overlay.allow(["seeing"], never()),
      away.processes.ran(),
      read.kind === "refused" &&
        read.why.startsWith(
          "This computer returned an incomplete answer about its permissions",
        ),
    ]).toEqual([
      { kind: "refused", error: "invalid", why: NEEDS_MAC },
      [],
      true,
    ]);
  });
});

describe("a picture of the allowed windows", () => {
  const PICTURE = { jpeg: "/9j/AA==", of: [NOTES], front: null };

  test("comes with whose windows are in it, and the helper leaves out what there is none of", async () => {
    const { processes, overlay } = made(DAEMON);
    processes.script(HELPER, ends(0, JSON.stringify(PICTURE), ""));
    expect(await overlay.shot(SEES, never())).toEqual({
      kind: "read",
      answer: PICTURE,
    });
    expect(processes.ran().map((ran) => JSON.parse(text(ran.stdin)))).toEqual([
      { action: "shot", ...SEES },
    ]);
    processes.script(
      HELPER,
      ends(0, JSON.stringify({ of: [], front: "Safari" }), ""),
    );
    expect(await overlay.shot(SEES, never())).toEqual({
      kind: "read",
      answer: { jpeg: null, of: [], front: "Safari" },
    });
  });

  test("is refused off the Mac, in the helper's words when it fails, and when it is no picture", async () => {
    const refuses = async (stdout: string, stderr: string, code = 0) => {
      const one = made(DAEMON);
      one.processes.script(HELPER, ends(code, stdout, stderr));
      const read = await one.overlay.shot(SEES, never());
      return read.kind === "refused" ? read.why : null;
    };
    const away = await made("/usr/local/bin/tend").overlay.shot(SEES, never());
    expect([
      away.kind === "refused" && away.why,
      await refuses("", "This computer needs Screen Recording.", 1),
      await refuses(JSON.stringify({ ...PICTURE, jpeg: "e30=" }), ""),
    ]).toEqual([
      NEEDS_MAC,
      "This computer needs Screen Recording.",
      "This computer returned no readable screenshot.",
    ]);
  });
});

test("whether a reading may still be told is asked of the process it is of", async () => {
  const { processes, overlay } = made(DAEMON);
  processes.script(HELPER, ends(0, JSON.stringify({ still: false }), ""));
  expect(await overlay.still(SEES, 70, never())).toEqual({
    kind: "read",
    answer: { still: false },
  });
  expect(processes.ran().map((ran) => JSON.parse(text(ran.stdin)))).toEqual([
    { action: "still", ...SEES, pid: 70 },
  ]);
});
