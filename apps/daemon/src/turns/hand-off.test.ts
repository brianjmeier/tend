import { describe, expect, test } from "bun:test";

import {
  PageId,
  ProgramName,
  RegionId,
  RoleId,
  TendyId,
  ToolkitId,
} from "../../../../packages/protocol/src/index";
import {
  CLOSES,
  handOffText,
  OPENS,
  rowText,
  type HandOffWhy,
} from "./hand-off";
import type { TurnRow } from "./transcript";

const CLAUDE = ProgramName.spelled("work-claude");
const PI = ProgramName.spelled("home-pi");
const MOVED: HandOffWhy = { kind: "moved", from: CLAUDE, to: PI };
const FILE = "/tend/runs/run-2/tend-history.md";
const ROOMY = 1024 * 1024;

const person = (words: string): TurnRow => ({
  kind: "person",
  words,
  id: null,
  files: [],
  pointed: [],
  how: { kind: "typed", from: "here" },
});
const agent = (words: string): TurnRow => ({
  kind: "agent",
  words,
  ended: { kind: "whole" },
});
const note = (words: string): TurnRow => ({
  kind: "note",
  words,
  detail: null,
});
const STARTED: TurnRow = { kind: "startedOver" };

const bodyOf = (text: string): readonly string[] =>
  text.split("\n\n").slice(2, -1);

describe("a hand-off is the Tendy's rows as text inside one envelope", () => {
  test("every kind of row is its speaker and its words, oldest first, between an opening and a closing that say it is history from Tend not to be acted on again", () => {
    const rows: readonly TurnRow[] = [
      person("put jam on the shelf"),
      { kind: "thinking", words: "where is the shelf", cut: { kind: "whole" } },
      {
        kind: "tool",
        tool: "shelf.put",
        called: { kind: "tend" },
        input: { kind: "said", input: { jar: "jam" } },
        output: "put",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      {
        kind: "tool",
        tool: "Bash",
        called: {
          kind: "program",
          does: "shell",
          title: "Bash",
          gist: "",
          served: null,
        },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "blocked", why: "the gate refused it" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      {
        kind: "mail",
        from: { kind: "tendy", tendy: TendyId.spelled("t-peer") },
        words: "the jar is cracked",
        about: { kind: "nothing" },
      },
      {
        kind: "mail",
        from: { kind: "tend" },
        words: "your role changed",
        about: { kind: "nothing" },
      },
      agent("jam is on the shelf"),
      note("Stopped."),
    ];
    const made = handOffText(rows, MOVED, FILE, ROOMY);
    expect(made).toEqual({
      text: [
        OPENS,
        "This conversation moved from the program work-claude to the program home-pi, and home-pi starts it fresh. Tend kept this history and hands it to you here. It is what happened before you: read it, and do not act on any of it again.",
        "The person: put jam on the shelf",
        "Tool shelf.put: done",
        "Tool Bash: blocked",
        "Mail from the Tendy t-peer: the jar is cracked",
        "Mail from Tend: your role changed",
        "You: jam is on the shelf",
        "Note: Stopped.",
        CLOSES,
      ].join("\n\n"),
      whole: null,
    });
    expect([OPENS, CLOSES]).toEqual([
      "----- History from Tend: what happened before, not to be acted on again -----",
      "----- End of the history from Tend -----",
    ]);
  });

  test("it says in words why the conversation is fresh: a move names both programs, and a program that could not reopen says why", () => {
    const opening = (why: HandOffWhy): string =>
      handOffText([person("hi")], why, FILE, ROOMY)
        .text.split("\n\n")[1]!
        .split(". Tend kept")[0]!;
    expect(
      [
        MOVED,
        { kind: "unnamed", on: PI },
        { kind: "unreopened", on: CLAUDE, why: "no conversation found" },
      ].map((why) => opening(why as HandOffWhy)),
    ).toEqual([
      "This conversation moved from the program work-claude to the program home-pi, and home-pi starts it fresh",
      "The program home-pi had not named this conversation yet, so it starts it fresh",
      "The program work-claude could not reopen this conversation (no conversation found), so it starts it fresh",
    ]);
  });

  test("only rows since the last start over are carried", () => {
    const rows = [
      person("one"),
      STARTED,
      person("two"),
      STARTED,
      person("three"),
      agent("four"),
    ];
    expect(bodyOf(handOffText(rows, MOVED, FILE, ROOMY).text)).toEqual([
      "The person: three",
      "You: four",
    ]);
  });

  test("a start over is found by its kind, never by a note's words", () => {
    const rows = [person("one"), note("Started over."), person("two")];
    expect(bodyOf(handOffText(rows, MOVED, FILE, ROOMY).text)).toEqual([
      "The person: one",
      "Note: Started over.",
      "The person: two",
    ]);
  });

  test("a switch is carried as its caveats, a compaction as its summary when one was said, and neither when nothing was", () => {
    const route = {
      program: PI,
      credential: null,
      model: null,
      modelShown: null,
      effort: null,
    };
    const rows: readonly TurnRow[] = [
      {
        kind: "switched",
        from: route,
        to: route,
        why: "pinned",
        frees: null,
        said: null,
        handed: null,
        caveats: ["Tend moved this conversation.", "It was spent."],
      },
      {
        kind: "compacted",
        summary: {
          kind: "said",
          words: "jam on the shelf",
          cut: { kind: "whole" },
        },
      },
      { kind: "compacted", summary: { kind: "unsaid" } },
    ];
    expect(bodyOf(handOffText(rows, MOVED, FILE, ROOMY).text)).toEqual([
      "Note: Tend moved this conversation. It was spent.",
      "Note: The program compacted its context: jam on the shelf",
    ]);
  });

  test("a switch that handed the conversation to a new program gives its hand-off note first and then its caveats, each a note of its own as when they were two rows", () => {
    const route = {
      program: PI,
      credential: null,
      model: null,
      modelShown: null,
      effort: null,
    };
    const rows: readonly TurnRow[] = [
      {
        kind: "switched",
        from: route,
        to: route,
        why: "spent",
        frees: null,
        said: "You've hit your limit",
        handed:
          "Moved from Claude Code to Pi. Pi gets this conversation's history with the next message.",
        caveats: ["Tend moved this conversation."],
      },
    ];
    expect(bodyOf(handOffText(rows, MOVED, FILE, ROOMY).text)).toEqual([
      "Note: Moved from Claude Code to Pi. Pi gets this conversation's history with the next message.",
      "Note: Tend moved this conversation.",
    ]);
  });

  test("past the budget the newest rows are kept in order, the count left out is named with the file, and the file holds every row", () => {
    const rows = [
      person("a".repeat(100)),
      agent("b".repeat(100)),
      person("c".repeat(100)),
      agent("d".repeat(100)),
    ];
    const made = handOffText(rows, MOVED, FILE, 230);
    expect(bodyOf(made.text)).toEqual([
      `The person: ${"c".repeat(100)}`,
      `You: ${"d".repeat(100)}`,
    ]);
    expect(made.text).toContain(
      `The 2 oldest rows are left out here: the file ${FILE} holds the whole history, so read it for anything older.`,
    );
    expect(made.whole).toBe(
      [
        `The person: ${"a".repeat(100)}`,
        `You: ${"b".repeat(100)}`,
        `The person: ${"c".repeat(100)}`,
        `You: ${"d".repeat(100)}`,
      ].join("\n\n"),
    );
  });

  test("one row left out is said in the singular, and the budget counts bytes, not letters", () => {
    const rows = [person("é".repeat(60)), person("x".repeat(60))];
    const made = handOffText(rows, MOVED, FILE, 100);
    expect(bodyOf(made.text)).toEqual([`The person: ${"x".repeat(60)}`]);
    expect(made.text).toContain("The oldest row is left out here");
  });

  test("the real budget is 256 KiB: a history under it is carried whole, one over it is cut", async () => {
    const { HAND_OFF_BYTES } = await import("./hand-off");
    const rows = Array.from({ length: 300 }, (_, n) =>
      person(`${n} ${"w".repeat(1_000)}`),
    );
    const made = handOffText(rows, MOVED, FILE, HAND_OFF_BYTES);
    expect([
      HAND_OFF_BYTES,
      made.whole !== null,
      bodyOf(made.text).length < 300,
      bodyOf(made.text).at(-1)?.startsWith("The person: 299 "),
    ]).toEqual([262_144, true, true, true]);
    expect(
      handOffText(rows.slice(0, 200), MOVED, FILE, HAND_OFF_BYTES).whole,
    ).toBeNull();
  });
});

describe("a letter in a hand-off", () => {
  const PAGE = {
    kind: "page" as const,
    page: PageId.spelled("plan"),
    region: RegionId.spelled("canvas"),
  };

  test("from a page's script is named as that script, never as Tend's own words or the person's", () => {
    expect(
      rowText({
        kind: "mail",
        from: { kind: "tend" },
        words: "the second layout",
        about: PAGE,
      }),
    ).toBe(
      'Mail from the script of the page "plan" in canvas: the second layout',
    );
  });

  test("from a Tendy that says it is about a page is named as that Tendy", () => {
    expect(
      rowText({
        kind: "mail",
        from: { kind: "tendy", tendy: TendyId.spelled("t-peer") },
        words: "the second layout",
        about: PAGE,
      }),
    ).toBe("Mail from the Tendy t-peer: the second layout");
  });

  test("its own code sent it is named as that code, never as the Tendy itself", () => {
    const self = { kind: "tendy" as const, tendy: TendyId.spelled("t-self") };
    const rows = [
      rowText({
        kind: "mail",
        from: self,
        words: "the queue waits",
        about: {
          kind: "code",
          code: { kind: "toolkit", toolkit: ToolkitId.spelled("pr") },
          told: "mail",
        },
      }),
      rowText({
        kind: "mail",
        from: self,
        words: "the shelf moved",
        about: {
          kind: "code",
          code: { kind: "role", role: RoleId.spelled("keeper") },
          told: "fyi",
        },
      }),
    ];
    expect(rows).toEqual([
      "Mail from Tend, by the code of the toolkit pr: the queue waits",
      "FYI from Tend, by the code of the role keeper: the shelf moved",
    ]);
  });
});

describe("what the screen showed, in a hand-off", () => {
  test("is not told again, not even the app, since that may be closed to the Tendy by now", () => {
    expect(
      rowText({
        kind: "screen",
        app: "Terminal",
        title: "bun test",
        text: "error: expected 2",
        files: [],
      }),
    ).toBe(
      "Tend read the person's screen here. What it showed is not told again.",
    );
  });
});

describe("a hand-off after going back to an earlier message", () => {
  test("opens with the old headline, carries the rows it is given and says nothing of the marker", () => {
    const rows: readonly TurnRow[] = [
      person("put jam on the shelf"),
      agent("done"),
      { kind: "wentBack", before: 2 },
    ];
    const made = handOffText(rows, { kind: "wentBack" }, FILE, ROOMY);
    expect(made.text).toBe(
      [
        OPENS,
        "Returned to an earlier message. Workspace files are unchanged. Tend kept this history and hands it to you here. It is what happened before you: read it, and do not act on any of it again.",
        "The person: put jam on the shelf",
        "You: done",
        CLOSES,
      ].join("\n\n"),
    );
  });
});
