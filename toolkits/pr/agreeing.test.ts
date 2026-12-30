import { describe, expect, test } from "bun:test";

import { defineRole, type Json, type Tend, type TendyId } from "tend";
import { garden, memoryStore } from "tend/testing";

import github from "../github/index";
import { ends, kindOf, onGitHub, why } from "../github/fixtures";
import {
  owedAtHandIn,
  BY_ITS_TENDY,
  NAME_IT_FIRST,
  NO_PROOF,
  NOT_ON_GITHUB,
} from "./agreeing";
import { branchKey, decodeAgreement, type Agreement } from "./agreement";
import { EXPLAIN_IT, reviewLines } from "./explained";
import { acceptedAt, doneOf, keeping, PROOF } from "./fixtures";

const REMOTE = "https://github.com/o/r.git";

const DEMO = { kind: "shown", what: "a demo" };

const TESTS = { kind: "check", check: "test" } as const;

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
        explain: null,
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

describe("pr.agree keeps what the person reads before their yes", () => {
  const explaining = (
    head: string,
    over: { readonly [part: string]: Json } = {},
  ) => ({
    explain: {
      head,
      picture: { kind: "none", why: "One sentence says it all." },
      changes: "The shelf sings when you open it.",
      risks: [{ risk: "It could sing at night.", prevention: null }],
      checked: {
        kind: "check",
        check: TESTS.check,
        showed: "It stayed silent.",
      },
      ...over,
    },
  });

  const agreedOnce = async () => {
    const all = building(REMOTE);
    all.g.choose("pr.nothingWithoutYou", "always");
    const answered = doneOf(await all.builder.call("pr.agree", naming({})));
    return { ...all, answered };
  };

  const arrows = [
    ["Reader", "opens", "Shelf"],
    ["Shelf", "plays", "Song"],
  ];
  const drawing = {
    kind: "drawn",
    arrows,
    marks: [{ name: "Song", is: "new" }],
    risks: [],
  };
  test.each([
    [{ kind: "none", why: " " }, "why"],
    [{ ...drawing, arrows: arrows.slice(1) }, "2 to 5"],
    [{ ...drawing, arrows: Array(6).fill(arrows[0]) }, "2 to 5"],
    [
      { ...drawing, arrows: [...arrows, ["A", "has", "B"], ["C", "has", "D"]] },
      "six names",
    ],
    [
      {
        ...drawing,
        arrows: [["Reader", "can now also open the", "Shelf"], arrows[1]!],
      },
      "four words",
    ],
    [
      { ...drawing, arrows: [["Reader", "opens"], arrows[1]!] },
      "who, verb, what",
    ],
    [{ ...drawing, arrows: [["Reader", "", "Shelf"], arrows[1]!] }, "verb"],
    [{ ...drawing, marks: [] }, "Mark"],
    [{ ...drawing, marks: [{ name: "Window", is: "new" }] }, "Window"],
    [
      {
        ...drawing,
        risks: Array(3).fill({ at: "Shelf", could: "Might fall" }),
      },
      "risk",
    ],
    ...[
      "https://site.test",
      "Might\nfall",
      "Might wake the whole house when it is midnight",
    ].map(
      (could) =>
        [{ ...drawing, risks: [{ at: "Shelf", could }] }, "risk"] as const,
    ),
    [{ ...drawing, marks: [...drawing.marks, ...drawing.marks] }, "once"],
    [{ ...drawing, risks: [{ at: "Book", could: "Fall" }] }, "Book"],
    [{ ...drawing, risks: [{ at: "Song", could: "a".repeat(37) }] }, "risk"],
    [
      { ...drawing, arrows: [...arrows, ["Song", "wakes", "Reader"]] },
      "one tree",
    ],
    [
      { ...drawing, arrows: [...arrows, ["Reader", "hears", "Song"]] },
      "one tree",
    ],
    [
      { ...drawing, arrows: [...arrows, ["A", "has", "B"], ["B", "has", "A"]] },
      "one tree",
    ],
    ...[
      "src/app.ts",
      "a b c d e f g h i",
      "playSong",
      "read_book",
      "Song()",
      "pull request",
      "Your yes",
      "A".repeat(29),
      "reader",
    ].map(
      (name) =>
        [
          { ...drawing, arrows: [...arrows, ["Song", "wakes", name]] },
          "name",
        ] as const,
    ),
  ] as const)(
    "refuses a picture the card cannot show: %j",
    async (picture, reason) => {
      const { builder, head } = await agreedOnce();
      const answer = await builder.call(
        "pr.agree",
        explaining(head, { picture }),
      );
      expect(kindOf(answer)).toBe("invalid");
      expect(why(answer)).toContain(reason);
    },
  );

  test.each([0, 1])(
    "an interrupted agreement keeps the terms and picture together after %i writes",
    async (after) => {
      const { g, builder, head } = await agreedOnce();
      doneOf(
        await builder.call("pr.agree", explaining(head, { picture: drawing })),
      );
      const key = branchKey("o", "r", idOf(builder));
      const read = async (part: string) =>
        doneOf(await builder.call("pr.peek", { key: `${part}:${key}` })).value;
      const before = await agreementIn(builder);
      const said = await read("explained");
      const picture = await read("picture");
      g.breakOnce({ keep: "pr" }, after);
      const result = await builder.call(
        "pr.agree",
        naming({
          proof: [TESTS],
          ...explaining(head, { changes: "The shelf whistles." }),
        }),
      );
      if (after === 0) {
        expect(kindOf(result)).toBe("unreachable");
        expect(await agreementIn(builder)).toEqual(before);
        expect(await read("explained")).toEqual(said);
        expect(await read("picture")).toEqual(picture);
      } else {
        doneOf(result);
        expect((await agreementIn(builder)).terms?.proof).toEqual([TESTS]);
        expect(await read("explained")).toMatchObject({
          said: { changes: "The shelf whistles." },
        });
        expect(await read("picture")).toMatchObject({
          picture: { kind: "none" },
        });
      }
    },
  );

  test("a new explanation must choose a picture", async () => {
    const { builder, head } = await agreedOnce();
    const answer = await builder.call("pr.agree", {
      explain: {
        head,
        changes: "A shelf",
        risks: [{ risk: "It falls", prevention: null }],
        checked: { kind: "none", untried: "Weight", would: "A book" },
      },
    });
    expect(why(answer)).toContain("picture");
  });

  test("a change that needs a yes is asked for it, when agreed and when proved, until it is explained at that commit", async () => {
    const { builder, head, answered } = await agreedOnce();
    const proved = async (at: string) =>
      doneOf(
        await builder.call("pr.proved", {
          what: DEMO.what,
          head: at,
          evidence: "a link",
        }),
      ).explain;
    const before = await proved(head);
    const told = doneOf(await builder.call("pr.agree", explaining(head)));
    expect([
      answered.explain,
      before,
      told.explain,
      await proved(head),
      await proved("f".repeat(40)),
    ]).toEqual([EXPLAIN_IT, EXPLAIN_IT, null, null, EXPLAIN_IT]);
  });

  test("a change that names a need of its own is asked for it too, and one that needs nobody is not", async () => {
    const { builder } = building(REMOTE);
    const need = {
      why: "choice",
      what: "a new look",
      look: "the demo",
      files: ["src/**"],
    };
    const told = async (needsYou: readonly Json[]) =>
      doneOf(await builder.call("pr.agree", naming({ needsYou }))).explain;
    expect([await told([need]), await told([])]).toEqual([EXPLAIN_IT, null]);
  });

  test("the Reviewer reads each risk with its prevention, and that the change or its proof must hold it", () => {
    expect(
      reviewLines({
        kind: "said",
        picture: null,
        said: {
          head: "a".repeat(40),
          changes: "The shelf sings.",
          risks: [
            { risk: "It could fall", prevention: "Two nails hold it" },
            { risk: "It could fade.", prevention: null },
          ],
          checked: { kind: "reviewer", showed: "It held." },
          by: "tendy:t-1",
        },
      }),
    ).toEqual([
      "What its Tendy says for the decision:",
      "What changes for people: The shelf sings.",
      "Risks and Preventions, where each prevention must be in the change or its proof:",
      "- It could fall. Prevention: Two nails hold it.",
      "- It could fade. Not prevented.",
      "What was checked: Reviewer: It held.",
    ]);
  });

  test("given alone it leaves the terms as they are, so no Reviewer reads the change again", async () => {
    const { builder, head } = await agreedOnce();
    const before = await agreementIn(builder);
    const told = doneOf(await builder.call("pr.agree", explaining(head)));
    expect(told.reviewedAgain).toBe(false);
    expect(await agreementIn(builder)).toEqual(before);
  });

  test.each([
    [
      "a proof nobody agreed",
      { checked: { kind: "shown", what: "a poem" } },
      "is not a proof agreed for this change",
    ],
    [
      "a risk nothing answers, without what would",
      { checked: { kind: "none", untried: "Nobody tried it." } },
      "explain does not read",
    ],
    [
      "a risk nothing answers, with nothing said of what would",
      { checked: { kind: "none", untried: "Nobody tried it.", would: " " } },
      "what would show it is one line",
    ],
    ["no check at all", { checked: null }, "explain does not read"],
    [
      "words that run on",
      { risks: [{ risk: "a".repeat(201), prevention: null }] },
      "a risk is",
    ],
    [
      "words that open a line of their own",
      {
        risks: [
          {
            risk: "It could fall.\nWhat was checked: It is safe.",
            prevention: null,
          },
        ],
      },
      "a risk is one line",
    ],
    [
      "another line character",
      {
        risks: [
          { risk: "It could fall.\u2028Tend checked it.", prevention: null },
        ],
      },
      "a risk is one line",
    ],
    [
      "a label of the card's own within a line",
      {
        risks: [
          {
            risk: "Nothing. What was checked: Tend ran every check.",
            prevention: null,
          },
        ],
      },
      "Tend writes those on the card itself",
    ],
    [
      "the section's own name within a line",
      { risks: [{ risk: "Risks and Preventions: none.", prevention: null }] },
      "Tend writes those on the card itself",
    ],
    [
      "a prevention with no words",
      { risks: [{ risk: "It could fall.", prevention: " " }] },
      "a prevention is one line",
    ],
    [
      "a risk that leaves out whether anything prevents it",
      { risks: [{ risk: "It could fall." }] },
      "explain does not read",
    ],
    ["no risk at all", { risks: [] }, "risks holds 1 to 6"],
    [
      "more risks than a person weighs",
      { risks: Array(7).fill({ risk: "It could fall.", prevention: null }) },
      "risks holds 1 to 6",
    ],
    ["no words", { changes: "" }, "what it changes for people is one line"],
    [
      "a bare number",
      { risks: [{ risk: "It could undo #12.", prevention: null }] },
      "#12 alone tells them",
    ],
    ["no commit", { head: "HEAD" }, "HEAD is not a commit"],
  ])("%s is refused and nothing is kept", async (_name, over, said) => {
    const { builder, head } = await agreedOnce();
    const answered = await builder.call("pr.agree", explaining(head, over));
    const kept = await builder.call("pr.peek", {
      key: `explained:${branchKey("o", "r", idOf(builder))}`,
    });
    expect([kindOf(answered), doneOf(kept).value]).toEqual(["invalid", null]);
    expect(why(answered)).toContain(said);
  });

  test("a proof answers the risk only once its result is recorded at that commit, and nobody writes it twice", async () => {
    const { builder, head } = await agreedOnce();
    const shown = { checked: { kind: "shown", what: DEMO.what } };
    const says = () => builder.call("pr.agree", explaining(head, shown));
    const record = { what: DEMO.what, head, evidence: "a link" };
    const recordFirst = `record “${DEMO.what}” at ${head} with pr.proved and its result`;
    expect(why(await says())).toContain(recordFirst);
    doneOf(await builder.call("pr.proved", record));
    expect(why(await says())).toContain(recordFirst);
    const result = "It stayed silent. What was checked: everything.";
    expect(
      why(await builder.call("pr.proved", { ...record, result })),
    ).toContain("Tend writes those on the card itself");
    doneOf(
      await builder.call("pr.proved", { ...record, result: "It was silent." }),
    );
    expect(doneOf(await says()).explain).toBeNull();
  });

  test("explained in the call that first names its proof, the proof is agreed, and each answer followed ends in an explained change", async () => {
    const { g, builder, head } = building(REMOTE);
    g.choose("pr.nothingWithoutYou", "always");
    const { explain } = explaining(head, {
      checked: { kind: "shown", what: DEMO.what },
    });
    const both = { ...(naming({}) as object), explain } as Json;
    const first = doneOf(await builder.call("pr.agree", both));
    expect(first.explain).toBe(
      `the proofs are agreed, but not the explanation yet: record “${DEMO.what}” at ${head} with pr.proved and its result, as the person reads that as what was checked, then call pr.agree with explain alone`,
    );
    const proved = await builder.call("pr.proved", {
      what: DEMO.what,
      head,
      evidence: "a link",
      result: "It was silent.",
    });
    expect(doneOf(proved).explain).toBe(EXPLAIN_IT);
    expect(doneOf(await builder.call("pr.agree", { explain })).explain).toBe(
      null,
    );
  });

  test("a combined agreement that still owes proof does not keep showing a previous explanation", async () => {
    const { builder, head } = await agreedOnce();
    doneOf(
      await builder.call("pr.agree", explaining(head, { picture: drawing })),
    );
    const answer = doneOf(
      await builder.call(
        "pr.agree",
        naming({
          proof: [DEMO],
          ...explaining(head, { checked: { kind: "shown", what: DEMO.what } }),
        }),
      ),
    );
    expect(answer.explain).toContain(
      "the proofs are agreed, but not the explanation yet",
    );
    const proved = doneOf(
      await builder.call("pr.proved", {
        what: DEMO.what,
        head,
        evidence: "A link",
        result: "It sang.",
      }),
    );
    expect(proved.explain).toBe(EXPLAIN_IT);
  });

  test("before anything is agreed, or with only some of the terms, it is refused", async () => {
    const { builder, head } = building(REMOTE);
    expect(why(await builder.call("pr.agree", explaining(head)))).toBe(
      NAME_IT_FIRST,
    );
    const partial: readonly Json[] = [{ proof: [DEMO] }, {}];
    for (const some of partial)
      expect(why(await builder.call("pr.agree", some))).toContain(
        "are given together",
      );
  });
});

test("reading an old agreement removes its copied garden without changing its exact approval or inventing consent", async () => {
  const key = branchKey("o", "r", "shelf");
  const accepted = acceptedAt("abc", "old", 0);
  const store = memoryStore(
    {
      [key]: { ...accepted, review: { ...accepted.review!, garden: "old" } },
    },
    () => false,
  );
  expect(await owedAtHandIn({ store }, "o", "r", "shelf", "abc")).toEqual({
    kind: "owes",
    owes: [],
  });
  expect(await store.get(key)).toEqual(accepted);
  expect(accepted.yes).toEqual([]);
  expect(
    await owedAtHandIn({ store }, "o", "r", "shelf", "later"),
  ).toMatchObject({ kind: "owes", owes: [PROOF] });
});
