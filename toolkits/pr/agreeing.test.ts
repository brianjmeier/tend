import { describe, expect, test } from "bun:test";

import { defineRole, type Json, type Tend, type TendyId } from "tend";
import { garden } from "tend/testing";

import github from "../github/index";
import { ends, kindOf, onGitHub, why } from "../github/fixtures";
import { BY_ITS_TENDY, NO_PROOF, NOT_ON_GITHUB } from "./agreeing";
import { branchKey, decodeAgreement, type Agreement } from "./agreement";
import { doneOf, keeping } from "./fixtures";

const REMOTE = "https://github.com/o/r.git";

const DEMO = { kind: "shown", what: "a demo" };

const TESTS = { kind: "check", check: "test" };

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const role = defineRole({
  id: "builder",
  tools: ["pr.agree", "pr.proved", "pr.peek"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const building = (remote: string) => {
  const g = garden({ toolkits: [github, keeping], roles: [role] });
  onGitHub(g.world, "t0ken");
  const builder = g.wear("builder");
  g.worktree(idOf(builder), remote);
  return { g, builder, head: g.commitIn(idOf(builder)) };
};

const naming = (over: { readonly [field: string]: Json }): Json => ({
  proof: [DEMO, TESTS],
  needsYou: [],
  safe: [],
  ...over,
});

const agreementIn = async (tend: Tend): Promise<Agreement> => {
  const key = branchKey("o", "r", idOf(tend));
  const peeked = doneOf(await tend.call("pr.peek", { key }));
  const read = decodeAgreement(key, peeked.value ?? null);
  if (read.kind === "refused") throw new Error(read.why);
  return read.agreement;
};

describe("pr.agree names how the change on your worktree's branch is proven", () => {
  test("it is kept by branch, before any pull request exists, and GitHub is not asked", async () => {
    const { g, builder } = building(REMOTE);
    const answered = doneOf(await builder.call("pr.agree", naming({})));
    const kept = await agreementIn(builder);
    expect({
      answered,
      proof: kept.terms?.proof as unknown,
      sent: g.world.http.sent().length,
    }).toEqual({
      answered: {
        agreed: idOf(builder),
        reviewedAgain: false,
        olderHolds: [],
      },
      proof: [DEMO, TESTS],
      sent: 0,
    });
  });

  test.each([
    ["no proof", { proof: [] }, NO_PROOF],
    [
      "the same proof twice",
      { proof: [DEMO, DEMO] },
      "each proof is named once",
    ],
    [
      "a proof of two lines",
      { proof: [{ kind: "shown", what: "a\nb" }] },
      "a proof is one line of at most 200 characters, without <, > or a line break",
    ],
    [
      "a need that says nothing to look at",
      {
        needsYou: [
          { why: "choice", what: "a new look", look: " ", files: ["src/**"] },
        ],
      },
      "what the person looks at is one line of at most 200 characters, without <, > or a line break",
    ],
  ])("%s is refused and nothing is kept", async (_name, over, said) => {
    const { builder } = building(REMOTE);
    const answered = await builder.call("pr.agree", naming(over));
    expect([
      kindOf(answered),
      why(answered),
      (await agreementIn(builder)).terms,
    ]).toEqual(["invalid", said, null]);
  });

  test("a need that names a pull request by number alone is refused, as the person reads it", async () => {
    const { builder } = building(REMOTE);
    const answered = await builder.call(
      "pr.agree",
      naming({
        needsYou: [
          {
            why: "hazard",
            what: "deploy after #41",
            look: "the order",
            files: ["src/**"],
          },
        ],
      }),
    );
    expect(kindOf(answered)).toBe("invalid");
  });

  test("a worktree of a checkout here is of the repository its origin names on GitHub", async () => {
    const { g, builder } = building("/work/shelf");
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/work/shelf", "remote", "get-url", "origin"],
      ends(0, "https://github.com/o/r\n"),
    );
    doneOf(await builder.call("pr.agree", naming({})));
    expect((await agreementIn(builder)).terms?.proof.length).toBe(2);
  });

  test("a repository outside GitHub has no agreement, and the person names none", async () => {
    const { g, builder } = building("https://git.example.org/o/r.git");
    expect([
      why(await builder.call("pr.agree", naming({}))),
      why(await g.press(g.home).call("pr.agree", naming({}))),
    ]).toEqual([NOT_ON_GITHUB, BY_ITS_TENDY]);
  });
});

describe("pr.proved records an agreed proof at the commit it was shown at", () => {
  test("what is left to show comes back, and a new commit owes it again", async () => {
    const { g, builder, head } = building(REMOTE);
    const matrix = { kind: "shown", what: "every role on every route" };
    await builder.call("pr.agree", naming({ proof: [DEMO, matrix, TESTS] }));
    const demo = await builder.call("pr.proved", {
      what: "a demo",
      head,
      evidence: "https://github.com/o/r/pull/1#issuecomment-1",
    });
    const next = g.commitIn(idOf(builder));
    const later = await builder.call("pr.proved", {
      what: matrix.what,
      head: next,
      evidence: "48 of 48 pass",
    });
    expect([doneOf(demo).owes, doneOf(later).owes]).toEqual([
      [matrix.what],
      ["a demo"],
    ]);
  });

  test("a proof nobody agreed, a check code reads itself, no evidence and no commit are each refused", async () => {
    const { builder, head } = building(REMOTE);
    await builder.call("pr.agree", naming({}));
    const said = async (over: { readonly [field: string]: Json }) =>
      why(
        await builder.call("pr.proved", {
          what: "a demo",
          head,
          evidence: "seen",
          ...over,
        }),
      );
    expect([
      await said({ what: "a poem" }),
      await said({ what: "test" }),
      await said({ evidence: " " }),
      await said({ head: "HEAD" }),
    ]).toEqual([
      '"a poem" is not a proof agreed for this change: write one of "a demo", or change the agreement with pr.agree',
      '"test" is not a proof agreed for this change: write one of "a demo", or change the agreement with pr.agree',
      "the evidence says what you ran and what it showed, with a link where there is one, in at most 2000 characters",
      "HEAD is not a commit: give the full commit id you proved it at",
    ]);
  });
});
