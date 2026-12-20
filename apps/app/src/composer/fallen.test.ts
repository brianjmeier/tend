import { describe, expect, test } from "bun:test";

import {
  ProgramName,
  type LadderStep,
  type LimitShown,
  type Row,
  type RunsOn,
} from "../../../../packages/protocol/src/index";
import { fallenOf, movedOf, STILL, type Shown } from "./fallen";

const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const CLOCK = { timeZone: "UTC", locale: "en-GB" };
const SHOWN: Shown = {
  name: (program) =>
    ({ "claude-code": "Claude Code", pi: "Pi", opencode: "OpenCode" })[
      String(program)
    ] ?? String(program),
  kind: (program) => String(program),
};

const step = (
  program: string,
  state: LadderStep["state"],
  frees: string | null,
): LadderStep => ({
  program: ProgramName.spelled(program),
  credential: { kind: "own" },
  model: null,
  modelShown: null,
  effort: null,
  state,
  frees,
});

const held = (frees: string | null): LimitShown => ({
  kind: "spent",
  account: "deepseek-shared",
  limit: "five_hour",
  frees,
  reason: null,
  then: { kind: "held", until: { kind: "checking" } },
});

describe("where the conversation stands on its fallbacks", () => {
  test("on its first step nothing waits and nothing is stuck", () => {
    expect(
      fallenOf(
        [step("claude-code", "now", null), step("pi", "free", null)],
        null,
        STILL,
        NOW,
        CLOCK,
        SHOWN,
      ),
    ).toEqual({ waiting: null, stuck: null, moved: STILL });
  });

  test("fallen back: the first spent step above the one that runs waits, back at its time on the viewer's clock", () => {
    const steps = [
      step("claude-code", "spent", "2026-12-16T16:30:00.000Z"),
      step("pi", "now", null),
      step("opencode", "free", null),
    ];
    expect(fallenOf(steps, null, STILL, NOW, CLOCK, SHOWN).waiting).toEqual({
      program: "Claude Code",
      account: "the machine's own sign-in",
      back: "16:30",
    });
  });

  test("a spent step below the one that runs is not waited on", () => {
    expect(
      fallenOf(
        [
          step("claude-code", "now", null),
          step("pi", "spent", "2026-12-16T16:30:00.000Z"),
        ],
        null,
        STILL,
        NOW,
        CLOCK,
        SHOWN,
      ).waiting,
    ).toBeNull();
  });

  test("every step spent and held: stuck until the first one frees, named by its program", () => {
    const steps = [
      step("claude-code", "spent", "2026-12-16T16:30:00.000Z"),
      step("pi", "spent", "2026-12-16T18:00:00.000Z"),
      step("opencode", "now", null),
    ];
    expect(
      fallenOf(
        steps,
        held("2026-12-16T17:00:00.000Z"),
        STILL,
        NOW,
        CLOCK,
        SHOWN,
      ).stuck,
    ).toEqual({ program: "Claude Code", back: "16:30", fallbacks: true });
    expect(
      fallenOf(
        [step("opencode", "now", null)],
        held(null),
        STILL,
        NOW,
        CLOCK,
        SHOWN,
      ).stuck,
    ).toEqual({ program: null, back: null, fallbacks: false });
  });
});

describe("an automatic move just seen", () => {
  const on = (program: string): RunsOn => ({
    program: ProgramName.spelled(program),
    credential: null,
    model: null,
    modelShown: null,
    effort: null,
  });
  const switched = (n: number, why: "spent" | "pinned"): Row =>
    ({
      n,
      at: "2026-12-16T12:00:00.000Z",
      row: {
        kind: "switched",
        from: on("claude-code"),
        to: on("pi"),
        why,
        frees: null,
        said: null,
        handed: null,
        caveats: [],
      },
    }) as Row;

  test("a move that arrives while the conversation is open washes the press, from the program it left", () => {
    expect(movedOf([switched(8, "spent")], 7, SHOWN)).toEqual({
      kind: "just",
      from: "claude-code",
      key: 8,
    });
  });

  test("a move already there when the conversation opened, one the person pinned, or a transcript not read yet is still", () => {
    expect([
      movedOf([switched(8, "spent")], 8, SHOWN),
      movedOf([switched(9, "pinned")], 8, SHOWN),
      movedOf([switched(9, "spent")], null, SHOWN),
    ]).toEqual([STILL, STILL, STILL]);
  });
});
