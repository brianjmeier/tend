import { describe, expect, test } from "bun:test";

import type { Glance } from "../../../../packages/protocol/src/overlay";
import {
  changedEnough,
  COOL_MS,
  looked,
  SETTLE_MS,
  watchFrom,
  delivered,
  changeReason,
  type Looked,
  type Watch,
} from "./watch";

const greys = (grey: number, changed = 0, to = grey): string =>
  btoa(
    String.fromCharCode(
      ...Array.from({ length: 256 }, (_, at) => (at < changed ? to : grey)),
    ),
  );

const glanceOf = (
  fingerprint: string,
  title = "Terminal — zsh",
  text = "zsh: command not found: tend",
): Glance & { readonly kind: "seen" } => ({
  kind: "seen",
  n: 1,
  fingerprint,
  app: "Terminal",
  title,
  text,
});

describe("changedEnough", () => {
  test("a few grey steps over the whole screen are still; a block turned over, a new title or a new front app are a change", () => {
    const still = glanceOf(greys(100));
    expect(changedEnough(still, glanceOf(greys(104)))).toBe(false);
    expect(changedEnough(still, glanceOf(greys(100, 20, 200)))).toBe(true);
    expect(changedEnough(still, glanceOf(greys(100), "Terminal — bun"))).toBe(
      true,
    );
    expect(changedEnough(still, { ...still, app: "Safari" })).toBe(true);
  });

  test("an unreadable fingerprint counts as changed only when it differs", () => {
    const broken = glanceOf("not base64!");
    expect(changedEnough(broken, broken)).toBe(false);
    expect(changedEnough(broken, glanceOf(greys(1)))).toBe(true);
  });
});

describe("the watch loop", () => {
  const START = 1_000_000;
  const LIMIT = 30 * 60_000;
  const QUIET = glanceOf(greys(100));
  const ERROR = glanceOf(
    greys(100, 128, 30),
    "Terminal — zsh",
    "error: the build failed",
  );
  const HIDDEN: Glance = { kind: "hidden", any: true };

  const walk = (
    steps: readonly [number, Glance][],
  ): { readonly sent: readonly number[]; readonly last: Looked } => {
    let watch: Watch = watchFrom(START, LIMIT);
    let last: Looked = { kind: "over" };
    const sent: number[] = [];
    for (const [at, glance] of steps) {
      last = looked(watch, glance, START + at);
      if (last.kind === "over") break;
      watch = last.watch;
      if (last.send !== null) {
        sent.push(at);
        watch = delivered(watch, last.send, START + at);
      }
    }
    return { sent, last };
  };

  test("the first glance is what it compares against and sends nothing; a still screen sends nothing and looks less often", () => {
    const first = looked(watchFrom(START, LIMIT), QUIET, START);
    expect(
      first.kind === "looking" ? [first.send, first.nextIn] : null,
    ).toEqual([null, 1_000]);
    const still = walk(
      Array.from(
        { length: 40 },
        (_, at) => [at * 1_000, QUIET] as [number, Glance],
      ),
    );
    expect(still.sent).toEqual([]);
    expect(still.last.kind === "looking" ? still.last.nextIn : null).toBe(
      5_000,
    );
  });

  test("a change sends once it has stayed put for the settle time, and a change still moving waits", () => {
    const moving = walk([
      [0, QUIET],
      [1_000, ERROR],
      [2_000, glanceOf(greys(100, 200, 250), "Terminal — zsh", "error: the")],
      [3_000, glanceOf(greys(30), "Terminal — zsh", "error: the build failed")],
      [4_000, glanceOf(greys(30), "Terminal — zsh", "error: the build failed")],
      [5_000, glanceOf(greys(30), "Terminal — zsh", "error: the build failed")],
    ]);
    expect(moving.sent).toEqual([3_000 + SETTLE_MS]);
  });

  test("until delivery, only the freshest settled sight is offered, without a cooldown", () => {
    const latest = glanceOf(greys(40), "Latest", "latest output");
    const offer = (watch: Watch, at: number, glance: Glance) => {
      const next = looked(watch, glance, START + at);
      if (next.kind === "over") throw new Error("Watch expired");
      return next;
    };
    const initial = offer(watchFrom(START, LIMIT), 0, QUIET);
    const moving = offer(initial.watch, 1000, ERROR);
    const held = offer(moving.watch, 3000, ERROR);
    expect(held.send?.text).toBe(ERROR.text);
    const changed = offer(held.watch, 4000, latest);
    expect(changed.send).toBeNull();
    const settled = offer(changed.watch, 6000, latest);
    expect(settled.send?.text).toBe(latest.text);
    expect(offer(settled.watch, 7000, latest).send?.text).toBe(latest.text);
  });

  test("nothing more is sent inside the cool-down, however much the screen changes", () => {
    const busy = walk([
      [0, QUIET],
      [1_000, ERROR],
      [2_000, ERROR],
      [3_000, ERROR],
      [4_000, QUIET],
      [5_000, QUIET],
      [6_000, QUIET],
      [10_000, ERROR],
      [12_000, ERROR],
      [23_000, QUIET],
      [25_000, QUIET],
      [26_000, QUIET],
    ]);
    expect(busy.sent).toEqual([3_000, 3_000 + COOL_MS + SETTLE_MS]);
  });

  test("a settled screen that came back to what was last sent sends nothing", () => {
    expect(
      walk([
        [0, QUIET],
        [1_000, ERROR],
        [2_000, QUIET],
        [3_000, QUIET],
        [4_000, QUIET],
        [5_000, QUIET],
      ]).sent,
    ).toEqual([]);
  });

  test("Tend's own window in front is no sight at all: going Claude, Tend, Claude sends nothing and keeps nothing", () => {
    const claude = glanceOf(greys(100), "Claude", "");
    const there = walk([
      [0, { ...claude, app: "Claude" }],
      ...Array.from(
        { length: 10 },
        (_, at) => [1_000 + at * 1_000, HIDDEN] as [number, Glance],
      ),
      [11_000, { ...claude, app: "Claude" }],
      [14_000, { ...claude, app: "Claude" }],
    ]);
    expect(there.sent).toEqual([]);
    const hidden = looked(watchFrom(START, LIMIT), HIDDEN, START);
    expect(
      hidden.kind === "looking" ? [hidden.watch, hidden.send] : null,
    ).toEqual([watchFrom(START, LIMIT), null]);
  });

  test("a screen that moved but reads the same, or only changed its title while its text cannot be read, sends nothing", () => {
    expect(
      walk([
        [0, QUIET],
        [1_000, glanceOf(greys(100, 128, 30))],
        [4_000, glanceOf(greys(100, 128, 30))],
      ]).sent,
    ).toEqual([]);
    const unread = (title: string, grey: number) =>
      glanceOf(greys(grey), title, "");
    expect(
      walk([
        [0, unread("PR #1", 100)],
        [1_000, unread("PR #2", 30)],
        [4_000, unread("PR #2", 30)],
      ]).sent,
    ).toEqual([]);
    expect(
      walk([
        [0, QUIET],
        [1_000, { ...glanceOf(greys(30), "", ""), app: "" }],
        [4_000, { ...glanceOf(greys(30), "", ""), app: "" }],
      ]).sent,
    ).toEqual([]);
  });

  test("a new front app is worth a row even when its text cannot be read, and so is new text", () => {
    const chrome = {
      ...glanceOf(greys(30), "PR #122", ""),
      app: "Google Chrome",
    };
    expect(
      walk([
        [0, QUIET],
        [1_000, chrome],
        [4_000, chrome],
      ]).sent,
    ).toEqual([4_000]);
    expect(
      changeReason(
        { ...ERROR, text: "app.ts:10:20 error: foo" },
        { ...ERROR, text: "app.ts:11:20 error: foo" },
      ),
    ).toBe("text");
    expect(changeReason(QUIET, ERROR)).toBe("text");
    expect(changeReason(QUIET, { ...QUIET, title: "Terminal — bun" })).toBe(
      "window",
    );
  });

  test("new terminal errors settle even at the same grey levels; clocks, progress, spinners and scrolling stay quiet", () => {
    const before = glanceOf(
      greys(100),
      "Build 09:41",
      "one\ntwo\nthree\n⠋ Building 15%",
    );
    const noise = glanceOf(
      greys(30),
      "Build 09:42",
      "two\nthree\nfour\n⠹ Building 80%",
    );
    expect(
      walk([
        [0, before],
        [1000, noise],
        [3000, noise],
      ]).sent,
    ).toEqual([]);
    const failed = { ...before, text: "two\nthree\nerror: no such module" };
    expect(
      walk([
        [0, before],
        [1000, failed],
        [3000, failed],
      ]).sent,
    ).toEqual([3000]);
    const blank = { ...noise, app: "Other", title: " ", text: " " };
    expect(
      walk([
        [0, before],
        [1000, blank],
        [3000, blank],
      ]).sent,
    ).toEqual([]);
  });

  test("a changing window clock does not starve a settled error", () => {
    const error = { ...ERROR, title: "Terminal 10:12:01" };
    expect(
      walk([
        [0, QUIET],
        [1000, error],
        [2000, { ...error, title: "Terminal 10:12:02" }],
        [3000, { ...error, title: "Terminal 10:12:03" }],
      ]).sent,
    ).toEqual([3000]);
  });

  test("the time limit ends the watch and the last look waits no longer than what is left", () => {
    const near = looked(watchFrom(START, 3_000), QUIET, START + 2_500);
    expect(near.kind === "looking" ? near.nextIn : null).toBe(500);
    expect(looked(watchFrom(START, LIMIT), ERROR, START + LIMIT).kind).toBe(
      "over",
    );
  });
});
