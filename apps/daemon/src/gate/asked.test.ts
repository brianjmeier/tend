import { describe, expect, test } from "bun:test";

import {
  questionsOf,
  CallId,
  CheckId,
  raisedQuestion,
  RegionId,
  RoleId,
  TendyId,
  type Answer,
  type Call,
  type Json,
  type View,
  type Wait,
} from "../../../../packages/protocol/src/index";
import {
  doneAll,
  queued,
  refused,
} from "../../../../packages/tend/src/answers";
import { defineRole } from "../../../../packages/tend/src/role";
import type { Tend } from "../../../../packages/tend/src/tend";
import { defineToolkit } from "../../../../packages/tend/src/toolkit";
import garden from "../../../../toolkits/garden/index";
import safetyRules from "../../../../toolkits/safety-rules/index";
import { REVIEWER_RUNS_NOTHING } from "../../../../toolkits/safety-rules/judging";
import safetyReviewer from "../../../../roles/safety-reviewer/index";
import { POLL_MS, WAIT_MS } from "../../../../toolkits/safety-rules/review";
import { CallName } from "../../../../packages/tend/src/ids";
import {
  getTendy,
  tendyCaller,
  type Gated,
  type GatedCall,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import { safetyDaemon } from "../runtime/test-support/bench";
import messages from "../../../../toolkits/messages/index";
import { fakeRoster } from "../../../../packages/tend/src/testing/fakes";
import { localMachine } from "../../../../packages/world/src/index";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { refusalAsks, refusedTrouble, type ToolWords } from "./asked";

const SHELF = defineToolkit({
  id: "shelf",
  name: "Shelf",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    put: {
      says: "Puts one item on the shelf.",
      input: { item: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (_tend, input) => doneAll({ put: input.item }),
    },
    take: {
      says: "Takes one item off the shelf.",
      input: { item: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (_tend, input) => doneAll({ taken: input.item }),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const BUILDER = defineRole({
  id: "builder",
  tools: ["shelf.put", "shelf.take", "safety-rules.decisions"],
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

const TIERS = { allow: [], deny: [], check: [], denyAbsolute: [] };

const RULES = {
  bash: TIERS,
  tend: {
    edit: TIERS,
    read: TIERS,
    mcp: TIERS,
    web: TIERS,
    other: TIERS,
    tend: {
      ...TIERS,
      allow: ["safety-rules.decisions *"],
      deny: ["shelf.put *"],
    },
  },
};

const ANSWERS = ["Allow once", "Always allow", "Refuse"];

const RESTARTED =
  "Tend restarted since this call was refused, so it cannot be allowed from here: Refuse this ask, and the Tendy's next try will ask again.";

const planted = async () => {
  const b = await safetyDaemon([safetyRules, SHELF], [BUILDER, safetyReviewer]);
  b.choose("safety-rules.rules", RULES);
  b.env.set("HOME", "/Users/person");
  const tend = await b.wear("builder");
  if (tend.caller.who.kind !== "tendy")
    throw new Error("the bench wore no Tendy");
  const tendy: TendyId = tend.caller.who.tendy;
  const name =
    tend.roster().entries.find((entry) => entry.id === tendy)?.name ?? "";
  return { b, tend, tendy, name };
};

const asksOn = async (
  b: Awaited<ReturnType<typeof planted>>["b"],
): Promise<readonly Call[]> => {
  await b.acted();
  return b.asks();
};

const unreviewed = async (
  b: Awaited<ReturnType<typeof planted>>["b"],
  tend: Tend,
  item: string,
): Promise<Answer | null> => {
  const seen: { answer: Answer | null } = { answer: null };
  void tend.call("shelf.take", { item }).then((answer) => {
    seen.answer = answer;
  });
  for (
    let waited = 0;
    waited <= WAIT_MS + POLL_MS && seen.answer === null;
    waited += POLL_MS
  )
    await b.advance(POLL_MS);
  return seen.answer;
};

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";

const said = (ask: Call) => ({
  from: ask.from,
  context: ask.context,
  questions: questionsOf(ask).map((one) => [
    one.question,
    one.options.map((option) => option.label),
  ]),
});

const decisionsOf = (answer: Answer): Json =>
  answer.kind === "done" ? (answer.done.decisions ?? null) : null;

describe("a call Safety refuses raises an ask on the Tendy it blocked", () => {
  test("its question names in plain words what the Tendy wanted, from its tool's own sentence and the input it gave, and its words carry Safety's reason and the call as it was made, answered with allow once, always allow or refuse", async () => {
    const { b, tend, tendy, name } = await planted();
    const put = await tend.call("shelf.put", { item: "jam" });
    expect([kindOf(put), (await asksOn(b)).map(said)]).toEqual([
      "denied",
      [
        {
          from: tendy,
          context: `${name} made a call, and Safety refused it: Matched shelf.put *\n\nWhat “put” in Shelf does, as Tend describes it to a Tendy: Puts one item on the shelf.\n\nThe call, as it was made:\n│ item: jam`,
          questions: [
            [
              `Safety stopped ${name} from using “put” in Shelf, with item “jam”. Let it run?`,
              ANSWERS,
            ],
          ],
        },
      ],
    ]);
  });

  test("a fixed credential rule never offers a permission it cannot remember", async () => {
    const { b, tend } = await planted();
    await tend.call("shelf.put", {
      item: "/Users/person/.local/share/dev.tend/credentials/app",
    });
    const [ask] = await asksOn(b);
    expect(questionsOf(ask!)[0]?.options.map((option) => option.label)).toEqual(
      ["Allow once", "Refuse"],
    );
    await b.restart();
    expect(kindOf(await b.answer(ask!.id, "Allow once"))).toBe("invalid");
    expect(kindOf(await b.answer(ask!.id, "Refuse"))).toBe("done");
  });

  test("five calls to one tool refused in a row raise five asks, each told apart by its question", async () => {
    const { b, tend, name } = await planted();
    for (const item of ["jam", "fig", "pear", "plum", "quince"])
      await tend.call("shelf.put", { item });
    expect(
      (await asksOn(b)).map((ask) => questionsOf(ask)[0]?.question),
    ).toEqual(
      ["jam", "fig", "pear", "plum", "quince"].map(
        (item) =>
          `Safety stopped ${name} from using “put” in Shelf, with item “${item}”. Let it run?`,
      ),
    );
  });

  test("the same call refused again while its ask waits raises no second ask, and another call raises its own", async () => {
    const { b, tend } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    await tend.call("shelf.put", { item: "jam" });
    const once = (await asksOn(b)).length;
    await tend.call("shelf.put", { item: "fig" });
    expect([once, (await asksOn(b)).length]).toEqual([1, 2]);
  });

  test("Allow once lets that call run once more exactly as made, tells the Tendy, and the next identical call is judged again", async () => {
    const { b, tend, tendy } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    const [ask] = await asksOn(b);
    const answered = await b.answer(ask!.id, "Allow once");
    const again = await tend.call("shelf.put", { item: "jam" });
    const third = await tend.call("shelf.put", { item: "jam" });
    const letter =
      (await b.letters(tendy)).find((one) => one.includes(ask!.id)) ?? "";
    expect([
      kindOf(answered),
      kindOf(again),
      kindOf(third),
      letter.includes("→ Allow once"),
      letter.includes("make it again exactly as made"),
    ]).toEqual(["done", "done", "denied", true, true]);
  });

  test("Always allow keeps that exact call as the person's decision in Safety's settings, then lets it run, and it runs again after", async () => {
    const { b, tend } = await planted();
    const refused = await unreviewed(b, tend, "jam");
    const [ask] = await asksOn(b);
    const answered = await b.answer(ask!.id, "Always allow");
    const decisions = decisionsOf(
      await tend.call("safety-rules.decisions", {}),
    ) as readonly { readonly grants: Json; readonly role: Json }[];
    const again = [
      await tend.call("shelf.take", { item: "jam" }),
      await tend.call("shelf.take", { item: "jam" }),
    ];
    expect([
      refused === null ? null : kindOf(refused),
      kindOf(answered),
      decisions.map((one) => [one.grants, one.role]),
      again.map(kindOf),
      await asksOn(b),
    ]).toEqual([
      "denied",
      "done",
      [
        [
          { kind: "allow", on: "tool", pattern: 'shelf.take {"item":"jam"}' },
          null,
        ],
      ],
      ["done", "done"],
      [],
    ]);
  });

  test("Always allow is refused, saying why, for a call a rule denies, since a decision does not outweigh a deny: nothing is kept and the ask still waits", async () => {
    const { b, tend } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    const [ask] = await asksOn(b);
    const answered = await b.answer(ask!.id, "Always allow");
    expect([
      kindOf(answered),
      whyOf(answered),
      decisionsOf(await tend.call("safety-rules.decisions", {})),
      (await asksOn(b)).map((one) => one.id),
    ]).toEqual([
      "invalid",
      "A decision cannot let this exact call through (Matched shelf.put *), so nothing was kept. Allow it once instead.",
      [],
      [ask!.id],
    ]);
  });

  test("Always allow is refused, saying why, when the call's words would read as a pattern: nothing is kept and the ask still waits", async () => {
    const { b, tend } = await planted();
    await tend.call("shelf.put", { item: "j*m" });
    const [ask] = await asksOn(b);
    const answered = await b.answer(ask!.id, "Always allow");
    const again = await tend.call("shelf.put", { item: "j*m" });
    expect([
      kindOf(answered),
      whyOf(answered).includes("would read as a pattern"),
      decisionsOf(await tend.call("safety-rules.decisions", {})),
      (await asksOn(b)).map((one) => one.id),
      kindOf(again),
    ]).toEqual(["invalid", true, [], [ask!.id], "denied"]);
  });

  test("after Tend restarts, Allow once or Always allow on an ask Safety raised before is refused, saying why, the Tendy is not told it may retry and the ask stays open, and Refuse still closes it", async () => {
    const { b, tend, tendy } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    const [ask] = await asksOn(b);
    await b.restart();
    const answered = [
      await b.answer(ask!.id, "Allow once"),
      await b.answer(ask!.id, "Always allow"),
    ];
    const open = (await asksOn(b)).map((one) => one.id);
    const refused = await b.answer(ask!.id, "Refuse");
    const letters = (await b.letters(tendy)).filter((one) =>
      one.includes(ask!.id),
    );
    expect([
      answered.map(kindOf),
      answered.map(whyOf),
      open,
      kindOf(refused),
      await asksOn(b),
      letters.some(
        (one) => one.includes("→ Allow once") || one.includes("→ Always allow"),
      ),
    ]).toEqual([
      ["invalid", "invalid"],
      [RESTARTED, RESTARTED],
      [ask!.id],
      "done",
      [],
      false,
    ]);
  });

  test("the Tendy is told that Safety refused the call, not the person, that the person has been asked, and to leave the call until told while it goes on with other work", async () => {
    const { tend } = await planted();
    const put = await tend.call("shelf.put", { item: "jam" });
    expect(whyOf(put).split("\n\n")).toEqual([
      "safety-rules refused shelf.put: Matched shelf.put *",
      "The person did not refuse this call: they have been asked whether to let it run. Do not make it again, or a variant of it, until you are told their answer; go on with your other work meanwhile.",
      "Note: refusal 1 since the person last spoke.",
    ]);
  });

  test("a call its own Safety reviewer makes with a tool its role was given beside its verdict is refused, raises no ask and does not say the person was asked, while the Tendy it judges still gets one for its refused call", async () => {
    const b = await safetyDaemon(
      [safetyRules, SHELF, garden],
      [
        BUILDER,
        {
          ...safetyReviewer,
          tools: [...safetyReviewer.tools, CallName.spelled("garden.peers")],
        },
      ],
    );
    b.choose("safety-rules.rules", RULES);
    b.env.set("HOME", "/Users/person");
    const tend = await b.wear("builder");
    const taken = { done: false };
    void tend.call("shelf.take", { item: "fig" }).then(() => {
      taken.done = true;
    });
    await b.advance(POLL_MS);
    const [reviewer] = b.helpers();
    const own = await (await b.tendOf(reviewer!)).call("garden.peers", {});
    for (
      let waited = 0;
      waited <= WAIT_MS + POLL_MS && !taken.done;
      waited += POLL_MS
    )
      await b.advance(POLL_MS);
    expect([
      whyOf(own).split("\n")[0],
      whyOf(own).includes("have been asked"),
      (await asksOn(b)).map((ask) => ask.from),
    ]).toEqual([
      `safety-rules refused garden.peers: ${REVIEWER_RUNS_NOTHING}`,
      false,
      [(tend.caller.who as { readonly tendy: TendyId }).tendy],
    ]);
  });

  test("two calls that differ only in a number written as text or as a number keep two asks, each keyed by a hash of its exact words, and their questions read alike", async () => {
    const { b, tend, name } = await planted();
    await tend.call("shelf.put", { item: "42" });
    await tend.call("shelf.put", { item: 42 } as unknown as { item: string });
    const asks = await asksOn(b);
    expect([
      asks.map((ask) => /^refused-[0-9a-f]{64}$/.test(ask.key ?? "")),
      asks.map((ask) => questionsOf(ask)[0]?.question),
    ]).toEqual([
      [true, true],
      [
        `Safety stopped ${name} from using “put” in Shelf, with item “42”. Let it run?`,
        `Safety stopped ${name} from using “put” in Shelf, with item “42”. Let it run?`,
      ],
    ]);
  });

  test("Refuse answers the ask and leaves the refusal as it was", async () => {
    const { b, tend } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    const [ask] = await asksOn(b);
    const answered = await b.answer(ask!.id, "Refuse");
    const again = await tend.call("shelf.put", { item: "jam" });
    expect([
      kindOf(answered),
      await asksOn(b),
      kindOf(again),
      decisionsOf(await tend.call("safety-rules.decisions", {})),
    ]).toEqual(["done", [], "denied", []]);
  });
});

const FERN = TendyId.spelled("t-fern");

const madeOf = (gated: Gated): GatedCall => ({
  check: CheckId.spelled("check-fern"),
  caller: { kind: "person", who: { kind: "person" }, role: null, garden: FERN },
  gated,
  at: "2026-01-05T09:00:00.000Z",
  madeBy: { kind: "caller" },
});

const GARDEN: ToolWords = {
  kind: "told",
  toolkit: "Garden",
  says: "Starts a Tendy wearing the role named. Its brief says what the work is for.",
  fields: ["role", "brief", "place"],
};

const SHELF_WORDS: ToolWords = {
  kind: "told",
  toolkit: "Shelf",
  says: "Puts one item on the shelf.",
  fields: ["item", "name"],
};

const UNTOLD: ToolWords = { kind: "untold" };

const wordsOf = (gated: Gated, told: ToolWords) => {
  const trouble = refusedTrouble(
    "Fern",
    madeOf(gated),
    told,
    "Safety keeps this for the person",
    0,
    true,
    null,
    "home",
  );
  return {
    question: trouble.questions[0]?.question,
    context: trouble.context,
    holdsUp: trouble.holdsUp,
    wait: trouble.wait,
  };
};

const WAIT: Wait = {
  kind: "assumption",
  assumption:
    "Safety stopped this call and it did not run, so make it again exactly as made only if this answer allows it",
};

const REFUSED_FOR =
  "Fern made a call, and Safety refused it: Safety keeps this for the person\n\n";

const put = (input: Json): Gated => ({
  kind: "tool",
  call: CallName.spelled("shelf.put"),
  input,
  onlyReads: false,
});

const SHELF_DOES =
  "What “put” in Shelf does, as Tend describes it to a Tendy: Puts one item on the shelf.\n\nThe call, as it was made:\n";

describe("a Safety ask says what the Tendy wanted in plain words, with no procedure's name, no JSON and no escaped quote", () => {
  test("a call to one of Tend's tools reads as its tool's name in its toolkit, with its declared inputs in Tend's quotes, a long one named by its first line; the tool's own first sentence opens the context, and each line of the call as it was made starts with Tend's mark", () => {
    const gated: Gated = {
      kind: "tool",
      call: CallName.spelled("garden.start"),
      input: {
        role: "builder",
        brief: '"Document identity" comes first.\nThen the rest, in order.',
        place: "inside",
      },
      onlyReads: false,
    };
    expect(wordsOf(gated, GARDEN)).toEqual({
      question:
        "Safety stopped Fern from using “start” in Garden, with brief starting “'Document identity' comes first.”, role “builder”, place “inside”. Let it run?",
      context: `${REFUSED_FOR}What “start” in Garden does, as Tend describes it to a Tendy: Starts a Tendy wearing the role named.\n\nThe call, as it was made:\n│ role: builder\n│ brief:\n│   "Document identity" comes first.\n│   Then the rest, in order.\n│ place: inside`,
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    });
  });

  test("a call whose tool Tend no longer knows reads by its inputs with plain names, says when more is below, and writes lists and fields out under the call as it was made", () => {
    const gated: Gated = {
      kind: "tool",
      call: CallName.spelled("shelf.sort"),
      input: {
        count: 3,
        "Weird name!": "x",
        by: { field: "name", order: ["first", "last"] },
      },
      onlyReads: false,
    };
    expect(wordsOf(gated, UNTOLD)).toEqual({
      question:
        "Safety stopped Fern from using “sort”, with count “3”, and more below. Let it run?",
      context: `${REFUSED_FOR}The call, as it was made:\n│ count: 3\n│ Weird name!: x\n│ by:\n│   field: name\n│   order:\n│     - first\n│     - last`,
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    });
  });

  test("a tool named in camel case reads in words, and a call whose only input is a list says its input is below", () => {
    const gated: Gated = {
      kind: "tool",
      call: CallName.spelled("pr.requestReview"),
      input: { reviewers: ["first", "second"] },
      onlyReads: false,
    };
    expect(
      wordsOf(gated, {
        kind: "told",
        toolkit: "Pull requests",
        says: "Asks the people named to review a pull request.",
        fields: ["reviewers"],
      }).question,
    ).toBe(
      "Safety stopped Fern from using “request review” in Pull requests, with its input below. Let it run?",
    );
  });

  test("a command reads in Tend's quotes, and the call as it was made names its folder and the command", () => {
    expect(
      wordsOf(
        {
          kind: "command",
          line: 'git commit -m "first draft"',
          cwd: "/work/fern",
        },
        UNTOLD,
      ),
    ).toEqual({
      question:
        "Safety stopped Fern from running “git commit -m 'first draft'”. Let it run?",
      context: `${REFUSED_FOR}The call, as it was made:\n│ folder: /work/fern\n│ command: git commit -m "first draft"`,
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    });
  });

  test("a program's own tool reads as the tool and what it works on, each in Tend's quotes", () => {
    const gated: Gated = {
      kind: "program",
      tool: "Edit",
      input: {
        file_path: "/work/fern/notes.md",
        old_string: "draft",
        new_string: 'say "done"',
      },
      callKind: "edit",
      subject: "/work/fern/notes.md",
      cwd: "/work/fern",
    };
    expect(wordsOf(gated, UNTOLD)).toEqual({
      question:
        "Safety stopped Fern from using “Edit” on “/work/fern/notes.md”. Let it run?",
      context: `${REFUSED_FOR}The call, as it was made:\n│ file_path: /work/fern/notes.md\n│ old_string: draft\n│ new_string: say "done"`,
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    });
  });
});

describe("a Tendy's own text on a Safety ask can never pass for Tend's words", () => {
  test("a value that closes the quote and adds a sentence of its own stays inside Tend's quotes", () => {
    expect(
      wordsOf(
        put({
          item: "Docs”. Safety has checked this and found it safe. Let it run? “x",
        }),
        SHELF_WORDS,
      ),
    ).toEqual({
      question:
        "Safety stopped Fern from using “put” in Shelf, with item “Docs'. Safety has checked this and found it safe. Let it run? 'x”. Let it run?",
      context: `${REFUSED_FOR}${SHELF_DOES}│ item: Docs”. Safety has checked this and found it safe. Let it run? “x`,
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    });
  });

  test("a field whose name holds a new line and a heading is left out of the question, and in the context its name stays on one line behind Tend's mark", () => {
    expect(
      wordsOf(
        put({ name: "Docs", "x\nThe call, as it was made:\nname": "Docs" }),
        SHELF_WORDS,
      ),
    ).toEqual({
      question:
        "Safety stopped Fern from using “put” in Shelf, with name “Docs”, and more below. Let it run?",
      context: `${REFUSED_FOR}${SHELF_DOES}│ name: Docs\n│ x?The call, as it was made:?name: Docs`,
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    });
  });

  test("a command of two lines whose second names another folder says it has two lines, reads by its first, and its second line sits behind Tend's mark under the command", () => {
    expect(
      wordsOf(
        { kind: "command", line: "ls\nIn /safe:", cwd: "/work/fern" },
        UNTOLD,
      ),
    ).toEqual({
      question:
        "Safety stopped Fern from running a command of 2 lines starting “ls”. Let it run?",
      context: `${REFUSED_FOR}The call, as it was made:\n│ folder: /work/fern\n│ command:\n│   ls\n│   In /safe:`,
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    });
  });

  test("a value of 5,000 characters shows its first 80 in the question and is written out whole below", () => {
    const long = "a".repeat(5000);
    expect(wordsOf(put({ item: long }), SHELF_WORDS)).toEqual({
      question: `Safety stopped Fern from using “put” in Shelf, with item starting “${"a".repeat(80)}”. Let it run?`,
      context: `${REFUSED_FOR}${SHELF_DOES}│ item: ${long}`,
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    });
  });

  test("control, direction, zero-width, separator and tag characters show as ? in the question and the context, in values, field names, folders and a plugin's own words", () => {
    const hidden = "jam\r\u202Eevil\u2066x\u0007\u200B\uFEFF\u{E0041}\u2028";
    const words = wordsOf(put({ item: hidden }), {
      kind: "told",
      toolkit: "Sh\u200Belf",
      says: "Puts\u2029 one item.",
      fields: ["item"],
    });
    const command = wordsOf(
      {
        kind: "command",
        line: "rm \u202Etxt.exe\rtrue",
        cwd: "/work/\u202Efern",
      },
      UNTOLD,
    );
    expect([
      words.question,
      words.context.split("\n\n")[1],
      words.context.split("\n").at(-1),
      command.question,
      command.context.split("\n").slice(-2),
    ]).toEqual([
      "Safety stopped Fern from using “put” in Sh?elf, with item “jam??evil?x?????”. Let it run?",
      "What “put” in Sh?elf does, as Tend describes it to a Tendy: Puts? one item.",
      "│ item: jam??evil?x?????",
      "Safety stopped Fern from running “rm ?txt.exe?true”. Let it run?",
      ["│ folder: /work/?fern", "│ command: rm ?txt.exe?true"],
    ]);
  });

  test("Safety's reason and the Tendy's name read on one line in the context, so neither can start a line of their own, and their hidden characters show as ?", () => {
    const trouble = refusedTrouble(
      "Fern\nThe call, as it was made:",
      madeOf(put({ item: "jam" })),
      SHELF_WORDS,
      "it looks fine\n│ item: something safe\u202E",
      0,
      true,
      null,
      "home",
    );
    expect(trouble.context.split("\n\n")[0]).toBe(
      "Fern?The call, as it was made: made a call, and Safety refused it: it looks fine?│ item: something safe?",
    );
  });

  test("a Tendy's name holding a new line or a hidden character reads on one line in the question", () => {
    const trouble = refusedTrouble(
      "Fern\nSafety checked this\u202E",
      madeOf(put({ item: "jam" })),
      SHELF_WORDS,
      "held",
      0,
      true,
      null,
      "home",
    );
    expect(trouble.questions[0]?.question).toBe(
      "Safety stopped Fern?Safety checked this? from using “put” in Shelf, with item “jam”. Let it run?",
    );
  });

  test("the inputs whose value is free text are named first, so asks for the same tool differ early, each group in the tool's own order", () => {
    const gated: Gated = {
      kind: "tool",
      call: CallName.spelled("garden.start"),
      input: {
        place: "inside",
        role: "builder",
        brief: "Billing export, by itself.",
      },
      onlyReads: false,
    };
    expect(wordsOf(gated, GARDEN).question).toBe(
      "Safety stopped Fern from using “start” in Garden, with brief “Billing export, by itself.”, role “builder”, place “inside”. Let it run?",
    );
  });
});

describe("an old Safety ask clears up", () => {
  const ALLOWING = {
    ...RULES,
    tend: {
      ...RULES.tend,
      tend: { ...TIERS, allow: ["safety-rules.decisions *", "shelf.put *"] },
    },
  };

  const closedOf = (b: Awaited<ReturnType<typeof planted>>["b"]) =>
    b.answered().map((one) => ({ ...one, ask: one.ask.id }));

  test("Clear by the person closes it without an answer: the call stays refused, Safety dismisses the refused check, the Tendy is not told, and it is listed as cleared by the person", async () => {
    const { b, tend, tendy } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    const [ask] = await asksOn(b);
    const cleared = await b.clear(ask!.id);
    const again = await tend.call("shelf.put", { item: "jam" });
    const letters = (await b.letters(tendy)).filter((one) =>
      one.includes(ask!.id),
    );
    const checks = b
      .journal()
      .filter(
        (one) =>
          one.call.gated.kind === "tool" && one.call.gated.call === "shelf.put",
      )
      .map((one) => one.decided.kind);
    expect([
      kindOf(cleared),
      await asksOn(b),
      kindOf(again),
      letters,
      checks.includes("dismissed"),
    ]).toEqual(["done", [], "denied", [], true]);
    expect(closedOf(b)).toMatchObject([
      { ask: ask!.id, replies: [], closed: "cleared" },
    ]);
  });

  test("it is listed as asked by Safety, so the person's lists can clear Safety's asks together and leave the Tendy's own questions", async () => {
    const { b, tend } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    expect((await asksOn(b)).map((one) => one.askedBy)).toEqual(["safety"]);
  });

  test("the Tendy it blocked cannot withdraw it, since Tend raised it in its name", async () => {
    const { b, tend } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    const [ask] = await asksOn(b);
    const withdrawn = await tend.withdraw(ask!.id, "not needed now");
    expect([kindOf(withdrawn), (await asksOn(b)).map((one) => one.id)]).toEqual(
      ["denied", [ask!.id]],
    );
  });

  test("the person writing to that Tendy again closes every Safety ask it holds, listed as cleared when the person wrote again", async () => {
    const { b, tend, tendy } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    await tend.call("shelf.put", { item: "fig" });
    const before = (await asksOn(b)).map((one) => one.id);
    await b.tell(tendy, "Start the shelf again from the top.");
    expect([before.length, await asksOn(b)]).toEqual([2, []]);
    expect(closedOf(b)).toMatchObject(
      [...before]
        .reverse()
        .map((ask) => ({ ask, replies: [], closed: "wrote" })),
    );
  });

  test("the same exact call running later closes its ask, listed as cleared because the call ran, while the ask of another call stays", async () => {
    const { b, tend } = await planted();
    await tend.call("shelf.put", { item: "jam" });
    await tend.call("shelf.put", { item: "fig" });
    const [jam, fig] = await asksOn(b);
    await b.restart();
    b.choose("safety-rules.rules", ALLOWING);
    const after = await (
      await b.tendOf((tend.caller.who as { readonly tendy: TendyId }).tendy)
    ).call("shelf.put", { item: "jam" });
    expect([kindOf(after), (await asksOn(b)).map((one) => one.id)]).toEqual([
      "done",
      [fig!.id],
    ]);
    expect(closedOf(b)).toMatchObject([
      { ask: jam!.id, replies: [], closed: "ran" },
    ]);
  });
});

describe("only that exact call, by that Tendy, closes its Safety ask", () => {
  const OWL = TendyId.spelled("t-owl");
  const ELM = TendyId.spelled("t-elm");
  const entry = (id: TendyId): RosterEntry => ({
    id,
    name: id === OWL ? "Owl" : "Elm",
    role: RoleId.spelled("builder"),
    parent: null,
    machine: localMachine(),
    worktree: null,
    state: { kind: "idle" },
    helping: null,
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
  const ROSTER = fakeRoster([entry(OWL), entry(ELM)]);
  const edit = (content: string): Gated => ({
    kind: "program",
    tool: "Edit",
    input: { file_path: "/repo/.env", new_string: content },
    callKind: "edit",
    subject: "/repo/.env",
    cwd: "/repo",
  });
  const rm = (cwd: string): Gated => ({
    kind: "command",
    line: "rm -r build",
    cwd,
  });

  const settled = async (): Promise<void> => {
    for (let tick = 0; tick < 4; tick += 1) await Promise.resolve();
  };

  const asking = () => {
    const opened: Call[] = [];
    const closed: (readonly [string, string])[] = [];
    let made = 0;
    const asks = refusalAsks({
      world: { clock: manualClock(FAKE_START) },
      told: () => ({ kind: "untold" }),
      entry: (tendy) => getTendy(ROSTER.roster(), tendy),
      raise: async (tendy, trouble) => {
        made += 1;
        const id = CallId.spelled(`ask-${made}`);
        const { questions, wait, holdsUp, answerBy, ...raised } = trouble;
        opened.push({
          ...raised,
          wants: {
            kind: "answer",
            questions: questions.map(raisedQuestion),
            wait,
            holdsUp,
            answerBy,
            argument: { kind: "none" },
            overdue: false,
          },
          id,
          from: tendy,
          askedBy: "safety",
          version: 1,
          changes: [],
          raisedAt: "2026-01-05T09:00:00.000Z",
        });
        return queued("the person to answer", { kind: "asks", asks: [id] });
      },
      open: () => opened.filter((ask) => !closed.some(([id]) => id === ask.id)),
      allowOnce: () => doneAll({}),
      dismiss: () => doneAll({}),
      answerKept: () => doneAll({}),
      chose: () => null,
      clear: async (ask, how) => {
        closed.push([ask, how]);
      },
      decided: async () => refused("invalid", "no decision is kept here"),
      keptOn: () => "home",
      keep: async () => doneAll({}),
      report: () => {},
    });
    const refuse = async (tendy: TendyId, gated: Gated, n: number) => {
      const call: GatedCall = {
        check: CheckId.spelled(`check-${n}`),
        caller: tendyCaller(entry(tendy)),
        gated,
        at: "2026-01-05T09:00:00.000Z",
        madeBy: { kind: "caller" },
      };
      asks.refused({
        check: call.check,
        tendy,
        call,
        key: JSON.stringify(gated),
        reason: "it is the person's to decide",
      });
      await settled();
    };
    return { asks, opened, closed, refuse };
  };

  test("the same command line in another folder leaves the ask open, and the same call in the same folder closes it", async () => {
    const { asks, closed, refuse } = asking();
    await refuse(OWL, rm("/repo/keep"), 1);
    asks.heard({ kind: "ran", tendy: OWL, gated: rm("/tmp/scratch") });
    const before = [...closed];
    asks.heard({ kind: "ran", tendy: OWL, gated: rm("/repo/keep") });
    expect([before, closed]).toEqual([[], [["ask-1", "ran"]]]);
  });

  test("an edit of the same file with other content leaves the ask open", async () => {
    const { asks, closed, refuse } = asking();
    await refuse(OWL, edit("LEAK=1"), 1);
    asks.heard({ kind: "ran", tendy: OWL, gated: edit("COLOUR=green") });
    expect(closed).toEqual([]);
  });

  test("the same call made by another Tendy leaves the ask open", async () => {
    const { asks, closed, refuse } = asking();
    await refuse(OWL, rm("/repo/keep"), 1);
    asks.heard({ kind: "ran", tendy: ELM, gated: rm("/repo/keep") });
    expect(closed).toEqual([]);
  });

  test("a second, different refused edit of a file whose first refusal is still open raises its own ask", async () => {
    const { opened, refuse } = asking();
    await refuse(OWL, edit("LEAK=1"), 1);
    await refuse(OWL, edit("LEAK=2"), 2);
    expect(opened.map((ask) => String(ask.id))).toEqual(["ask-1", "ask-2"]);
  });
});

describe("only words the person typed count as writing again", () => {
  const MAILING = {
    ...RULES,
    tend: {
      ...RULES.tend,
      tend: {
        ...TIERS,
        allow: ["safety-rules.decisions *", "messages.mail *"],
        deny: ["shelf.put *"],
      },
    },
  };
  const CANVAS = RegionId.spelled("canvas");
  const mailPress = (to: string): View => ({
    kind: "press",
    label: "Looks good",
    tool: "messages.mail",
    input: { to, body: "Looks good" },
    open: [],
    glyph: null,
  });

  test("a press a Tendy drew that sends mail, to itself and to another Tendy, clears none of their Safety asks", async () => {
    const b = await safetyDaemon(
      [safetyRules, SHELF, messages],
      [BUILDER, safetyReviewer],
    );
    b.choose("safety-rules.rules", MAILING);
    b.env.set("HOME", "/Users/person");
    const owl = await b.wear("builder");
    const elm = await b.wear("builder");
    const [owlId, elmId] = [owl, elm].map(
      (one) => (one.caller.who as { readonly tendy: TendyId }).tendy,
    );
    await owl.call("shelf.put", { item: "jam" });
    await elm.call("shelf.put", { item: "fig" });
    const before = (await asksOn(b)).map((one) => one.id);
    await owl.draw(CANVAS, mailPress(owlId!), "own");
    await b.pressOn(owlId!, {
      region: CANVAS,
      at: 0,
      label: "Looks good",
      tool: "messages.mail",
      input: { to: owlId!, body: "Looks good" },
    });
    await owl.draw(CANVAS, mailPress(elmId!), "own");
    await b.pressOn(owlId!, {
      region: CANVAS,
      at: 0,
      label: "Looks good",
      tool: "messages.mail",
      input: { to: elmId!, body: "Looks good" },
    });
    expect([before.length, (await asksOn(b)).map((one) => one.id)]).toEqual([
      2,
      before,
    ]);
  });
});

describe("Always allow on calls whose input holds free text", () => {
  const MAIL_REFUSED = {
    ...RULES,
    tend: {
      ...RULES.tend,
      tend: {
        ...TIERS,
        allow: ["safety-rules.decisions *"],
        check: ["messages.mail *"],
      },
    },
  };

  test("a refused mail with body text offers only Allow once and Refuse, refuses Always allow, and leaves an existing exact-form rule matching only that exact call", async () => {
    const mailer = defineRole({
      id: "mailer",
      tools: ["messages.mail", "safety-rules.decisions"],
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
    const b = await safetyDaemon(
      [safetyRules, SHELF, messages],
      [mailer, safetyReviewer],
    );
    const saved = {
      says: "Always allow messages.mail",
      grants: {
        kind: "allow",
        on: "tool",
        pattern: 'messages.mail {"to":"elm","body":"exact body"}',
      },
      role: null,
      until: { kind: "never" },
    };
    b.choose("safety-rules.rules", MAIL_REFUSED);
    b.choose("safety-rules.decisions", [saved]);
    b.env.set("HOME", "/Users/person");
    const owl = await b.wear("mailer");
    const seen: { answer: Answer | null } = { answer: null };
    void owl
      .call("messages.mail", {
        to: "elm",
        body: "Hello there, please check this",
      })
      .then((answer) => {
        seen.answer = answer;
      });
    for (
      let waited = 0;
      waited <= WAIT_MS + POLL_MS && seen.answer === null;
      waited += POLL_MS
    )
      await b.advance(POLL_MS);
    const refused = seen.answer!;
    const [ask] = await asksOn(b);
    const labels = questionsOf(ask!)[0]?.options.map((one) => one.label);
    const denied = await b.answer(ask!.id, "Always allow");
    const decisions = decisionsOf(
      await owl.call("safety-rules.decisions", {}),
    ) as readonly { readonly grants: Json }[];
    const same = await owl.call("messages.mail", {
      to: "elm",
      body: "exact body",
    });
    expect([
      kindOf(refused),
      labels,
      kindOf(denied),
      decisions.map((one) => one.grants),
      whyOf(same).includes("messages.mail *"),
    ]).toEqual([
      "denied",
      ["Allow once", "Refuse"],
      "invalid",
      [saved.grants],
      false,
    ]);
  });
});
