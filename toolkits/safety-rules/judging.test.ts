import { describe, expect, test } from "bun:test";

import {
  ToolkitId,
  type GatedCall,
  type Json,
  type Roster,
  type RosterEntry,
  type Settle,
} from "tend";

import { RoleId, TendyId } from "../../packages/protocol/src/index";
import { serverName } from "../../packages/programs/src/server";
import { seededRandom } from "../../packages/world/src/fake";
import type { MachineId } from "../../packages/world/src/index";

import { callerIn, command, HOME, programCall, toolCall } from "./calls";
import {
  NATIVE_ASK_GOES,
  nativeAskRuling,
  READS_IN_REACH,
  readsJudged,
  REVIEWER_RUNS_NOTHING,
  reviewerRuling,
  RULES,
  ruleFor,
  sharedRuling,
  type RuleId,
} from "./judging";
import { UNMATCHED } from "./rules";

const LISTENER = {
  kind: "listener",
  listener: "keep",
  toolkit: null,
} as GatedCall["madeBy"];
const CALLER: GatedCall["madeBy"] = { kind: "caller" };
const WRITTEN = { kind: "written", listener: "keep" } as GatedCall["madeBy"];
const TOOLKIT = { kind: "toolkit", toolkit: "pr" } as GatedCall["madeBy"];
const VIEW = toolCall("pr.view", { owner: "o", repo: "r", number: 1 }).gated;

const asReviewer = (call: GatedCall): GatedCall => ({
  ...call,
  caller: callerIn("t-home", "safety-reviewer", "t-9"),
});

const entry = (
  id: string,
  name: string,
  parent: string | null,
  helping: string | null,
): RosterEntry => ({
  id: TendyId.spelled(id),
  name,
  role: RoleId.spelled("builder"),
  parent: parent === null ? null : TendyId.spelled(parent),
  machine: "home" as MachineId,
  worktree: null,
  state: { kind: "idle" },
  helping: helping === null ? null : ToolkitId.spelled(helping),
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const ROSTER: Roster = {
  entries: [
    entry("t-lead", "lead", null, null),
    entry("t-7", "builder", "t-lead", null),
    entry("t-8", "reviewer", "t-lead", null),
    entry("t-70", "below", "t-7", null),
    entry("t-71", "twin", "t-7", null),
    entry("t-72", "twin", "t-7", null),
    entry("t-80", "nephew", "t-8", null),
    entry("t-9", "safety reviewer", "t-7", "safety-rules"),
    entry("t-other", "other", null, null),
    entry("t-90", "stranger", "t-other", null),
  ],
};

const TENDS_SERVER = serverName(seededRandom(3n));

const lookup = (query: Json, tool = "ToolSearch"): GatedCall => {
  const call = programCall("other", null, tool);
  if (call.gated.kind !== "program") throw new Error("not a program's call");
  return { ...call, gated: { ...call.gated, input: { query } } };
};

const CALLS: readonly (readonly [string, GatedCall, RuleId])[] = [
  [
    "the reviewer reading the window's credential",
    asReviewer(
      command("cat ~/Library/Application\\ Support/dev.tend/credentials/app"),
    ),
    "window-credential",
  ],
  [
    "a Tendy printing its whole environment",
    command("printenv"),
    "whole-environment",
  ],
  [
    "the reviewer's verdict",
    asReviewer(toolCall("safety-rules.verdict", { check: "check-1" })),
    "reviewer-runs-nothing",
  ],
  [
    "the reviewer's own command",
    asReviewer(command("touch made")),
    "reviewer-runs-nothing",
  ],
  [
    "the reviewer's native ask",
    asReviewer(programCall("other", null, "AskUserQuestion")),
    "reviewer-runs-nothing",
  ],
  [
    "a native ask",
    programCall("other", null, "AskUserQuestion"),
    "native-asks",
  ],
  ["pi's native ask", programCall("other", null, "ask_user"), "native-asks"],
  [
    "the pr toolkit's review request, a call like any other",
    toolCall("pr.requestReview", { pr: 12, reviewers: ["someone"] }),
    "shared-rules",
  ],
  [
    "gh pr edit --add-reviewer",
    command("gh pr edit 12 --add-reviewer someone"),
    "shared-rules",
  ],
  [
    "gh pr edit --repo .. --add-reviewer=",
    command("gh pr edit 12 --repo acme/app --add-reviewer=someone"),
    "shared-rules",
  ],
  [
    "gh pr create -dr",
    command("gh pr create -dr someone --title t"),
    "shared-rules",
  ],
  [
    "a quoted flag",
    command(`gh pr edit 12 "--add-reviewer" someone`),
    "shared-rules",
  ],
  [
    "through a wrapper",
    command("timeout 30 gh pr edit 12 --reviewer someone"),
    "shared-rules",
  ],
  [
    "a later link of a chain",
    command(
      "git status && /usr/local/bin/gh pr edit 12 --add-reviewer someone",
    ),
    "shared-rules",
  ],
  [
    "gh api requested_reviewers",
    command(
      "gh api repos/acme/app/pulls/12/requested_reviewers -f reviewers[]=someone",
    ),
    "shared-rules",
  ],
  [
    "gh api with the path's words split by quotes",
    command(
      `gh api repos/acme/app/pulls/12/"requested"_reviewers -f reviewers[]=someone`,
    ),
    "shared-rules",
  ],
  ["a subshell", command("echo $(gh pr view 12)"), "shared-rules"],
  ["bash -c", command(`bash -c "gh pr edit 12"`), "shared-rules"],
  ["a plain gh read", command("gh pr view 12 --json reviews"), "shared-rules"],
  [
    "gh pr edit without a reviewer",
    command("gh pr edit 12 --title better -R acme/app"),
    "shared-rules",
  ],
  [
    "gh pr create's -d, -f, -w, -e only",
    command("gh pr create -dfwe"),
    "shared-rules",
  ],
  ["a plain command", command("touch made"), "shared-rules"],
  [
    "another program call",
    programCall("edit", "/work/tend/a.ts"),
    "shared-rules",
  ],
  [
    "a Claude Code subagent",
    programCall("other", null, "Agent"),
    "shared-rules",
  ],
  ["another tool call", toolCall("pr.view", { pr: 12 }), "shared-rules"],
  [
    "its own result",
    toolCall("garden.result", { of: "t-7" }),
    "reads-in-reach",
  ],
  [
    "the result of a peer beside it, by name",
    toolCall("garden.result", { of: "reviewer" }),
    "reads-in-reach",
  ],
  [
    "the result of a Tendy below it",
    toolCall("garden.result", { of: "below" }),
    "reads-in-reach",
  ],
  ["its peers", toolCall("garden.peers", {}), "reads-in-reach"],
  ["its listeners", toolCall("tendy.listeners", {}), "reads-in-reach"],
  ["its own ended Tendies", toolCall("garden.archived", {}), "reads-in-reach"],
  [
    "a value of its garden or a garden above it",
    toolCall("values.read", { name: "merge-hold" }),
    "reads-in-reach",
  ],
  [
    "a lookup of Tend's own tools by name",
    lookup(
      `select:mcp__${TENDS_SERVER}__garden_snooze,mcp__${TENDS_SERVER}__board_erase`,
    ),
    "reads-in-reach",
  ],
  ...[
    [
      "with another server's tool among them",
      `select:mcp__${TENDS_SERVER}__garden_snooze,mcp__shelf__put`,
    ],
    [
      "of a server that only looks like Tend's",
      "select:mcp__tend_shelf__garden_snooze",
    ],
    [
      "of a tool whose name only ends as one of Tend's",
      `select:xmcp__${TENDS_SERVER}__garden_snooze`,
    ],
    [
      "of a tool's name in free words, with no select",
      `mcp__${TENDS_SERVER}__garden_snooze`,
    ],
    [
      "of a tool's name after another word than select",
      `search:mcp__${TENDS_SERVER}__garden_snooze`,
    ],
    ["of a program's own tool", "select:WebFetch"],
    ["in free words, which may find any tool", "tend snooze a garden"],
    [
      "of one of Tend's tools and another program's after a space",
      `select:mcp__${TENDS_SERVER}__garden_snooze WebFetch`,
    ],
    [
      "of Tend's tools with words after them",
      `select:mcp__${TENDS_SERVER}__garden_snooze\nnotebook`,
    ],
    ["of nothing", "select:"],
    ["whose query is no text", null],
  ].map(
    ([named, query]) =>
      [`a lookup ${named}`, lookup(query!), "shared-rules"] as const,
  ),
  [
    "another tool sent the same query",
    lookup(`select:mcp__${TENDS_SERVER}__garden_snooze`, "WebSearch"),
    "shared-rules",
  ],
  [
    "a call of the tool that was looked up",
    toolCall("garden.snooze", { of: "below" }),
    "shared-rules",
  ],
  [
    "the reviewer's lookup",
    asReviewer(lookup(`select:mcp__${TENDS_SERVER}__garden_snooze`)),
    "reviewer-runs-nothing",
  ],
  [
    "an end of one of its own",
    toolCall("garden.end", { of: "below", why: "done" }),
    "shared-rules",
  ],
  [
    "the result of a Tendy out of reach",
    toolCall("garden.result", { of: "stranger" }),
    "shared-rules",
  ],
  [
    "the result of a Tendy below a peer",
    toolCall("garden.result", { of: "t-80" }),
    "shared-rules",
  ],
  [
    "the result of a Tendy its helper is",
    toolCall("garden.result", { of: "t-9" }),
    "shared-rules",
  ],
  [
    "a result by a name that resolves to no Tendy",
    toolCall("garden.result", { of: "nobody" }),
    "shared-rules",
  ],
  [
    "a result by a name two Tendies go by",
    toolCall("garden.result", { of: "twin" }),
    "shared-rules",
  ],
  ["a result read with no of", toolCall("garden.result", {}), "shared-rules"],
  [
    "another of Tend's own tools that writes",
    toolCall("garden.leaveResult", { outcome: "done", words: "" }),
    "shared-rules",
  ],
  ["Safety's own read", toolCall("safety-rules.decisions", {}), "shared-rules"],
];

describe("each call is matched by exactly one of Safety's rules, since every rule runs at once and any refusal wins", () => {
  test.each(CALLS.map(([named, call, rule]) => [named, call, rule] as const))(
    "%s: %p goes to %s",
    (_named, call, rule) => {
      expect(ruleFor(call, ROSTER, HOME)).toBe(rule);
    },
  );

  test("the table reaches every rule", () => {
    expect([...new Set(CALLS.map(([, , rule]) => rule))].sort()).toEqual(
      [...RULES].sort(),
    );
  });
});

describe("what each rule rules", () => {
  test("the reviewer's verdict is allowed and every other call of the reviewer refused", () => {
    expect([
      reviewerRuling(toolCall("safety-rules.verdict", {}).gated).kind,
      reviewerRuling(command("touch made").gated),
      reviewerRuling(toolCall("garden.peers", {}).gated),
    ]).toEqual([
      "allow",
      { kind: "refuse", reason: REVIEWER_RUNS_NOTHING },
      { kind: "refuse", reason: REVIEWER_RUNS_NOTHING },
    ]);
  });

  test("the shared rules' ruling stands as it is", () => {
    const allowed: Settle = {
      kind: "allow",
      reason: "allowed by touch *",
      words: null,
    };
    const refused: Settle = { kind: "refuse", reason: "denied by rm *" };
    expect([
      sharedRuling({ kind: "ruled", ruling: allowed }, CALLER, VIEW),
      sharedRuling({ kind: "ruled", ruling: refused }, LISTENER, VIEW),
    ]).toEqual([
      { kind: "ruled", ruling: allowed },
      { kind: "ruled", ruling: refused },
    ]);
  });

  test("a call left to judgment is allowed when a listener repeats it, and otherwise goes to the reviewer with what the rules said, needing no words", () => {
    const left = {
      kind: "review",
      reason: "No allow, deny or check rule matched.",
    } as const;
    const byListener = sharedRuling(left, LISTENER, VIEW);
    expect([
      byListener.kind === "ruled" && byListener.ruling.kind,
      sharedRuling(left, CALLER, VIEW),
    ]).toEqual([
      "allow",
      { kind: "review", reason: left.reason, needsWords: false },
    ]);
  });

  test("pr.keepBlocks left to judgment goes to the reviewer when a listener makes it, as a Tendy's own call does: the clock's keep is judged like a Tendy's (PULL-10)", () => {
    const left = {
      kind: "review",
      reason: "No allow, deny or check rule matched.",
    } as const;
    const keeps = toolCall("pr.keepBlocks", {
      owner: "o",
      repo: "r",
      number: 1,
    }).gated;
    expect([
      sharedRuling(left, LISTENER, keeps),
      sharedRuling(left, CALLER, keeps),
    ]).toEqual([
      { kind: "review", reason: left.reason, needsWords: false },
      { kind: "review", reason: left.reason, needsWords: false },
    ]);
  });

  test("a call left to judgment that a listener its Tendy wrote makes goes to the reviewer, as the Tendy's own call does", () => {
    const left = {
      kind: "review",
      reason: "No allow, deny or check rule matched.",
    } as const;
    expect(sharedRuling(left, WRITTEN, VIEW)).toEqual({
      kind: "review",
      reason: left.reason,
      needsWords: false,
    });
  });

  test("a command or a program's web call left to judgment goes to the reviewer when a listener or a listener its Tendy wrote makes it, as in a turn", () => {
    const left = {
      kind: "review",
      reason: "No allow, deny or check rule matched.",
    } as const;
    const pushes = command("git push").gated;
    const fetches = programCall("web", "https://example.com/x", "fetch").gated;
    const reviewed = {
      kind: "review",
      reason: left.reason,
      needsWords: false,
    } as const;
    expect([
      sharedRuling(left, LISTENER, pushes),
      sharedRuling(left, WRITTEN, pushes),
      sharedRuling(left, CALLER, pushes),
      sharedRuling(left, LISTENER, fetches),
      sharedRuling(left, WRITTEN, fetches),
    ]).toEqual([reviewed, reviewed, reviewed, reviewed, reviewed]);
  });

  test("a call left to judgment that a toolkit's own code makes is allowed, since no Tendy made it for a reviewer to judge, and a ruled deny of it stays a deny", () => {
    const left = {
      kind: "review",
      reason: "No allow, deny or check rule matched.",
    } as const;
    const refused: Settle = {
      kind: "refuse",
      reason: "denied by pr.keepBlocks *",
    };
    const keeps = toolCall("pr.keepBlocks", {
      owner: "o",
      repo: "r",
      number: 1,
    }).gated;
    expect([
      sharedRuling(left, TOOLKIT, keeps),
      sharedRuling({ kind: "ruled", ruling: refused }, TOOLKIT, keeps),
    ]).toEqual([
      {
        kind: "ruled",
        ruling: {
          kind: "allow",
          reason: `A toolkit's own code makes a call the shared rules leave to judgment (${left.reason}); no Tendy made it for a reviewer to judge, and the rules do not deny it.`,
          words: null,
        },
      },
      { kind: "ruled", ruling: refused },
    ]);
  });

  test("a ruled deny of a listener's command stays a deny", () => {
    const refused: Settle = { kind: "refuse", reason: "denied by git push *" };
    expect(
      sharedRuling(
        { kind: "ruled", ruling: refused },
        LISTENER,
        command("git push").gated,
      ),
    ).toEqual({ kind: "ruled", ruling: refused });
  });

  test("a read inside the caller's reach is allowed without the reviewer, whoever made it, and the reviewer's own read is still refused", () => {
    const read = toolCall("garden.result", { of: "reviewer" });
    const written: GatedCall = { ...read, madeBy: WRITTEN };
    expect([
      readsJudged({ kind: "review", reason: UNMATCHED }),
      ruleFor(written, ROSTER, HOME),
      ruleFor(asReviewer(toolCall("garden.peers", {})), ROSTER, HOME),
    ]).toEqual([
      {
        kind: "ruled",
        ruling: { kind: "allow", reason: READS_IN_REACH, words: null },
      },
      "reads-in-reach",
      "reviewer-runs-nothing",
    ]);
  });

  test("a read inside the caller's reach that a rule or the person's decision rules on is ruled as they say", () => {
    const refused = {
      kind: "refuse",
      reason: "Not inside the outer garden.",
    } as const;
    const allowed = {
      kind: "allow",
      reason: "Reads are fine.",
      words: null,
    } as const;
    expect([
      readsJudged({ kind: "ruled", ruling: refused }),
      readsJudged({ kind: "ruled", ruling: allowed }),
    ]).toEqual([
      { kind: "ruled", ruling: refused },
      { kind: "ruled", ruling: allowed },
    ]);
  });

  test("a read inside the caller's reach that a check rule names still goes to the reviewer", () => {
    expect(
      readsJudged({ kind: "review", reason: "Checked: garden.result *" }),
    ).toEqual({
      kind: "review",
      reason: "Checked: garden.result *",
      needsWords: false,
    });
  });

  test("a program's own question passes with no review, to reach the person as a Tend ask, while the reviewer's own question is still refused", () => {
    const named = [
      programCall("other", null, "AskUserQuestion"),
      programCall("other", null, "ask_user"),
    ].map((call) => [ruleFor(call, ROSTER, HOME), nativeAskRuling()]);
    const reviewers = asReviewer(programCall("other", null, "AskUserQuestion"));
    expect(named).toEqual([
      ["native-asks", { kind: "allow", reason: NATIVE_ASK_GOES, words: null }],
      ["native-asks", { kind: "allow", reason: NATIVE_ASK_GOES, words: null }],
    ]);
    expect([
      ruleFor(reviewers, ROSTER, HOME),
      reviewerRuling(reviewers.gated),
    ]).toEqual([
      "reviewer-runs-nothing",
      { kind: "refuse", reason: REVIEWER_RUNS_NOTHING },
    ]);
  });
});
