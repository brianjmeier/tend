import { describe, expect, test } from "bun:test";

import type { AskId, Tend, TendyId } from "../../../../packages/tend/src/index";
import {
  factWords,
  type NoteFacts,
} from "../../../../packages/protocol/src/index";
import { LIVE_FACTS } from "../../../../packages/tend/src/tend";
import {
  defineRole,
  defineToolkit,
  ToolkitId,
} from "../../../../packages/tend/src/index";
import board from "../../../../toolkits/board/index";
import messages from "../../../../toolkits/messages/index";
import gardener from "../../../../roles/gardener/index";
import { readingDaemon } from "./test-support/bench";

const MINUTE = 60_000;

type Shop = {
  readonly states: Map<string, string>;
  readonly reads: string[];
  started: number;
  jobsRead: number;
  held: Promise<void> | null;
};

const shopOf = (shop: Shop) =>
  defineToolkit({
    id: "shop",
    name: "Shop",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {},
    listens: [],
    words: {},
    publishes: {
      change: {
        shape: "list",
        every: MINUTE,
        params: ["change"],
        read: async (_tend, params) => {
          const change = String(params.change);
          shop.reads.push(change);
          const state = shop.states.get(change);
          const held = shop.held;
          if (held !== null) await held;
          if (state === undefined)
            throw new Error(`no change ${change} in the shop`);
          return { from: "Shop", items: [], state };
        },
      },
      jobs: {
        shape: "list",
        every: MINUTE,
        read: async () => {
          shop.jobsRead += 1;
          return {
            from: "Shop",
            items: [],
            counts: { started: shop.started, of: 4 },
          };
        },
      },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const noter = defineRole({
  id: "noter",
  tools: [
    "board.note",
    "board.erase",
    "board.move",
    "board.description",
    "messages.ask",
    "messages.withdraw",
  ],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: ["shop"],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const QUESTION = {
  question: "Start the four tickets now?",
  options: [
    {
      label: "Start them",
      consequence: "the four tickets start",
      lean: true,
      whole: null,
    },
    {
      label: "Wait",
      consequence: "nothing starts yet",
      lean: false,
      whole: null,
    },
  ],
};

const ASKING = {
  key: "start-tickets",
  holdsUp: "the four tickets",
  answerWithinMinutes: 45,
  argument: { kind: "none" },
  context: "deciding whether the tickets start",
  questions: [QUESTION],
  wait: { kind: "assumption", assumption: "they start" },
};

const planOf = (ask: AskId): string =>
  [
    'root = Stack("stack", [decision, release, other, summary])',
    `decision = Fact("decision", "Decision", "garden.ask", "ask=${ask}", "state")`,
    'release = Fact("release", "Release", "shop.change", "change=41", "state")',
    'other = Fact("other", "Other change", "shop.change", "change=42", "state")',
    'summary = Cited("summary", ["decision", "release"], "Waiting for your decision before release 41.")',
  ].join("\n");

const askOf = async (tend: Tend): Promise<AskId> => {
  const answer = await tend.call("messages.ask", ASKING);
  if (answer.kind !== "queued" || answer.condition.on.kind !== "asks")
    throw new Error(`the ask was not raised: ${JSON.stringify(answer)}`);
  return answer.condition.on.asks[0]!;
};

const valueOf = (notes: NoteFacts, id: string): string => {
  const observed = notes.facts.find((one) => one.id === id)?.observed;
  return observed === undefined
    ? "missing"
    : observed.kind === "now" || observed.kind === "kept"
      ? observed.value
      : observed.kind;
};

const planted = async (role: string = "noter") => {
  const shop: Shop = {
    states: new Map([
      ["41", "open"],
      ["42", "open"],
    ]),
    reads: [],
    started: 0,
    jobsRead: 0,
    held: null,
  };
  const b = await readingDaemon(
    [board, messages, shopOf(shop)],
    [
      noter,
      {
        ...gardener,
        carries: [...gardener.carries, ToolkitId.spelled("shop")],
      },
    ],
  );
  const tend = await b.wear(role);
  if (tend.caller.who.kind !== "tendy")
    throw new Error("the bench wore no Tendy");
  const me: TendyId = tend.caller.who.tendy;
  const turns = async (): Promise<number> =>
    (await b.tendOf(b.home)).roster().entries.find((one) => one.id === me)
      ?.turns ?? 0;
  const quiet = async () => ({
    turns: await turns(),
    letters: (await b.letters(me)).length,
    delivered: b.delivered().length,
    fyis: (await b.fyis(me)).length,
  });
  return { shop, b, tend, me, quiet };
};

describe("on the daemon, a note's facts stay current with no turn of its Tendy", () => {
  test("board reads discover names from current notes, keep replacements stable and enforce the existing garden reach", async () => {
    const { b, tend, me } = await planted();
    expect(tend.board(me)).toMatchObject({ kind: "board", notes: [] });
    const note = {
      name: "build-plan",
      title: "Plan",
      statements: 'Markdown("First slice ready")',
    };
    expect((await tend.call("board.note", note)).kind).toBe("done");
    expect(tend.board(me)).toMatchObject({
      kind: "board",
      notes: ["build-plan"],
    });
    expect(
      (
        await tend.call("board.note", {
          ...note,
          statements: 'Markdown("All slices ready")',
        })
      ).kind,
    ).toBe("done");
    expect(tend.board(me)).toMatchObject({
      kind: "board",
      notes: ["build-plan"],
    });
    const parent = await b.tendOf(b.home);
    expect(parent.board(me)).toMatchObject({
      kind: "board",
      notes: ["build-plan"],
    });
    expect(tend.board(b.home).kind).toBe("refused");
    expect(
      (await tend.call("board.erase", { kind: "note", name: note.name })).kind,
    ).toBe("done");
    expect(parent.board(me)).toMatchObject({ kind: "board", notes: [] });
  });

  test("an answered Ask, a closed change and a merged other change reach the note with no redraw, the cited words are marked, and no Tendy is woken", async () => {
    const { shop, b, tend, me, quiet } = await planted();
    const ask = await askOf(tend);
    await b.advance(MINUTE);
    const unread = await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    await b.advance(MINUTE);
    const unchecked = b.noteFacts(me).cited[0]?.cited;
    const written = await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    const before = { notes: b.noteFacts(me), quiet: await quiet() };
    await b.answer(ask, "Start them");
    await b.advance(MINUTE);
    await b.acted();
    const answered = await quiet();
    shop.states.set("41", "closed");
    shop.states.set("42", "merged");
    await b.advance(MINUTE);
    await b.acted();
    await b.advance(MINUTE);
    await b.acted();
    const after = b.noteFacts(me);
    expect([unread.kind, unchecked, written.kind]).toEqual([
      "done",
      { kind: "unverified", unread: ["Release"] },
      "done",
    ]);
    expect([
      valueOf(before.notes, "decision"),
      valueOf(before.notes, "release"),
      before.notes.cited[0]?.cited.kind,
    ]).toEqual(["unanswered", "open", "current"]);
    expect([
      valueOf(after, "decision"),
      valueOf(after, "release"),
      valueOf(after, "other"),
    ]).toEqual(["answered", "closed", "merged"]);
    expect(after.cited[0]?.cited).toEqual({
      kind: "stale",
      changed: [
        {
          fact: "decision",
          label: "Decision",
          was: "unanswered",
          now: "answered",
        },
        { fact: "release", label: "Release", was: "open", now: "closed" },
      ],
    });
    expect([
      before.quiet,
      answered.letters - before.quiet.letters,
      await quiet(),
    ]).toEqual([{ turns: 0, letters: 0, delivered: 0, fyis: 0 }, 1, answered]);
  });

  test("a hundred Facts on one source read it once a cycle, and a second source once more, however many Facts name them", async () => {
    const { shop, b, tend } = await planted();
    const many = Array.from(
      { length: 100 },
      (_, at) =>
        `f${at} = Fact("f${at}", "Release", "shop.change", "change=41", "state")`,
    );
    await tend.call("board.note", {
      name: "many",
      title: "Many",
      statements: [
        `root = Stack("stack", [${many.map((_, at) => `f${at}`).join(", ")}, other])`,
        ...many,
        'other = Fact("other", "Other", "shop.change", "change=42", "state")',
      ].join("\n"),
    });
    await b.advance(MINUTE);
    shop.reads.splice(0);
    await b.advance(MINUTE);
    await b.advance(MINUTE);
    const counted = [
      shop.reads.filter((one) => one === "41").length,
      shop.reads.filter((one) => one === "42").length,
    ];
    expect(counted).toEqual([2, 2]);
  });

  test("a failed read keeps the last value with why, recovers when the source does, and the Tendy reads what the board shows without a read of its own", async () => {
    const { shop, b, tend, me } = await planted();
    const ask = await askOf(tend);
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    await b.advance(MINUTE);
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    shop.states.delete("41");
    await b.advance(MINUTE);
    const failing = b
      .noteFacts(me)
      .facts.find((one) => one.id === "release")?.observed;
    const readsBefore = shop.reads.length;
    const described = await tend.call("board.description", {});
    const live =
      described.kind === "done"
        ? ((described.done as { readonly live?: readonly string[] }).live ?? [])
        : [];
    expect(shop.reads.length).toBe(readsBefore);
    expect(failing?.kind).toBe("kept");
    expect(live.find((line) => line.startsWith("plan/release"))).toContain(
      "open, last read",
    );
    expect(live.find((line) => line.startsWith("plan/release"))).toContain(
      "no change 41 in the shop",
    );
    shop.states.set("41", "closed");
    await b.advance(10 * MINUTE);
    const recovered = await tend.call("board.description", {});
    const now =
      recovered.kind === "done"
        ? (recovered.done as {
            readonly live?: readonly string[];
            readonly maintains?: string;
          })
        : {};
    expect([
      valueOf(b.noteFacts(me), "release"),
      now.live
        ?.find((line) => line.startsWith("plan/release"))
        ?.startsWith("plan/release, Release: closed, read"),
      now.live?.some((line) => line.startsWith("plan/summary may be stale")),
      now.maintains?.includes("no turn of yours"),
    ]).toEqual(["closed", true, true, true]);
  });

  test("an erased note leaves no reads of its own behind", async () => {
    const { shop, b, tend } = await planted();
    const ask = await askOf(tend);
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    await b.advance(MINUTE);
    await tend.call("board.erase", { kind: "note", name: "plan" });
    await b.advance(MINUTE);
    shop.reads.splice(0);
    await b.advance(5 * MINUTE);
    expect(shop.reads).toEqual([]);
  });
});

describe("on the daemon, a comment on a note whose facts move before the Tendy reads it", () => {
  test("keeps the person's words on the note they chose, carries what the note showed then, and the Tendy reads what is true now, through a restart, raising nothing", async () => {
    const { shop, b, tend, me } = await planted();
    const ask = await askOf(tend);
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    await b.advance(MINUTE);
    await b.answer(ask, "Start them");
    await b.advance(MINUTE);
    const sent = await b.comment(
      {
        kind: "comments",
        to: me,
        comments: [
          {
            about: { kind: "part", name: "plan", on: { kind: "page" } },
            body: "Can we move forward?",
          },
        ],
      },
      "comment-1",
    );
    shop.states.set("41", "closed");
    await b.advance(MINUTE);
    await b.restart();
    await b.advance(MINUTE);
    const letter =
      (await b.letters(me)).find((one) =>
        one.includes("Can we move forward?"),
      ) ?? "";
    const described = await (await b.tendOf(me)).call("board.description", {});
    const live =
      described.kind === "done"
        ? ((described.done as { readonly live?: readonly string[] }).live ?? [])
        : [];
    expect(sent.kind).toBe("done");
    expect([
      letter.includes("On plan: Can we move forward?"),
      letter.includes("- plan/decision, Decision: answered"),
      letter.includes("- plan/release, Release: open, read"),
      letter.includes("board.description reads what they show now"),
    ]).toEqual([true, true, true, true]);
    expect([
      live.some((line) => line.startsWith("plan/release, Release: closed")),
      live.some((line) => line.startsWith("plan/summary may be stale")),
    ]).toEqual([true, true]);
    expect(b.asks().filter((one) => one.from === me)).toEqual([]);
  });
});

describe("on the daemon, Cited words are kept per note", () => {
  test("two notes that each cite their own Fact under one Cited id keep their own staleness", async () => {
    const { shop, b, tend, me } = await planted();
    const noteOf = (fact: string, change: string) =>
      [
        'root = Stack("stack", [f, summary])',
        `f = Fact("${fact}", "${fact}", "shop.change", "change=${change}", "state")`,
        `summary = Cited("summary", ["${fact}"], "Change ${change} is open.")`,
      ].join("\n");
    const notes = async () => [
      await tend.call("board.note", {
        name: "a",
        title: "A",
        statements: noteOf("rel", "41"),
      }),
      await tend.call("board.note", {
        name: "b",
        title: "B",
        statements: noteOf("other", "42"),
      }),
    ];
    await notes();
    await b.advance(MINUTE);
    const [a, other] = await notes();
    shop.states.set("41", "closed");
    await b.advance(MINUTE);
    const cited = b
      .noteFacts(me)
      .cited.map((one) => [one.note, one.id, one.cited.kind])
      .sort();
    expect([a?.kind, other?.kind, cited]).toEqual([
      "done",
      "done",
      [
        ["a", "summary", "stale"],
        ["b", "summary", "current"],
      ],
    ]);
  });
});

describe("on the daemon, a Fact gives its source only what the source takes", () => {
  test("a Fact giving a parameter its source does not take, or missing one it needs, is refused, and Facts on one change read it once a cycle", async () => {
    const { shop, b, tend } = await planted();
    const noteWith = (params: readonly string[]) => ({
      name: "junk",
      title: "Junk",
      statements: [
        `root = Stack("stack", [${params.map((_, at) => `f${at}`).join(", ")}])`,
        ...params.map(
          (given, at) =>
            `f${at} = Fact("f${at}", "Release", "shop.change", "${given}", "state")`,
        ),
      ].join("\n"),
    });
    const junk = await tend.call(
      "board.note",
      noteWith(["change=41&x=1", "change=41&x=2"]),
    );
    const missing = await tend.call("board.note", noteWith(["nothing=1"]));
    const fine = await tend.call(
      "board.note",
      noteWith(["change=41", "change=41"]),
    );
    await b.advance(MINUTE);
    shop.reads.splice(0);
    await b.advance(MINUTE);
    const refusal = (answer: typeof junk) =>
      answer.kind === "refused" ? answer.refusal.why : "";
    expect([
      junk.kind,
      refusal(junk).includes("Not taken: x"),
      missing.kind,
      refusal(missing).includes("Missing: change"),
      fine.kind,
      shop.reads,
    ]).toEqual(["refused", true, "refused", true, "done", ["41"]]);
  });
});

describe("on the daemon, erasing a note whose Fact another note cites", () => {
  test("the Tendy and the person can each erase it, the citing words then say which Fact left, and the board's other facts stay live", async () => {
    const { shop, b, tend, me } = await planted();
    const status = {
      name: "status",
      title: "Status",
      statements: [
        'root = Stack("stack", [one])',
        'one = Fact("one", "Release", "shop.change", "change=41", "state")',
      ].join("\n"),
    };
    const words = {
      name: "words",
      title: "Words",
      statements: [
        'root = Stack("stack", [other, said])',
        'other = Fact("other", "Other", "shop.change", "change=42", "state")',
        'said = Cited("said", ["one"], "Release 41 is open.")',
      ].join("\n"),
    };
    await tend.call("board.note", status);
    await tend.call("board.note", words);
    const byTendy = await tend.call("board.erase", {
      kind: "note",
      name: "status",
    });
    await tend.call("board.note", status);
    const byPerson = await b.erase(me, { kind: "note", name: "status" });
    shop.states.set("42", "merged");
    await b.advance(MINUTE);
    const left = b.noteFacts(me);
    expect([
      byTendy.kind,
      byPerson.kind,
      left.cited.map((one) => one.cited),
      valueOf(left, "other"),
    ]).toEqual(["done", "done", [{ kind: "gone", gone: ["one"] }], "merged"]);
  });
});

describe("on the daemon, a comment on a part inside a note", () => {
  test("a comment on a Table, a folded group of it or a Graph node in a note carries what that note showed", async () => {
    const { b, tend, me } = await planted();
    const ask = await askOf(tend);
    const statements = [
      'root = Stack("stack", [decision, jobs, flow])',
      `decision = Fact("decision", "Decision", "garden.ask", "ask=${ask}", "state")`,
      'jobs = Table("Jobs", ["Job", "State"], [["Blocked", [["one", "waits"]]]], true)',
      'flow = Graph("Flow", [["a", "Start", "", "", "", ""], ["b", "Ship", "", "", "", ""]], [["a", "b", ""]])',
    ].join("\n");
    const written = await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements,
    });
    await b.advance(MINUTE);
    const on = async (name: string, key: string): Promise<boolean> => {
      await b.comment(
        {
          kind: "comments",
          to: me,
          comments: [
            {
              about: { kind: "part", name, on: { kind: "page" } },
              body: `About ${name}`,
            },
          ],
        },
        key,
      );
      await b.advance(MINUTE);
      return (
        (await b.letters(me))
          .find((one) => one.includes(`About ${name}`))
          ?.includes("- plan/decision, Decision: unanswered") ?? false
      );
    };
    expect([
      written.kind,
      await on("Jobs", "c-1"),
      await on("Blocked in Jobs", "c-2"),
      await on("Start (a) in Flow", "c-3"),
    ]).toEqual(["done", true, true, true]);
  });
});

describe("B3 on the daemon, checks moving through their states", () => {
  test("a note's card and its summary move with the checks, and an older green read that lands late never replaces a newer one", async () => {
    const { shop, b, tend, me } = await planted();
    shop.states.set("41", "running");
    const statements = [
      'root = Stack("stack", [checks, summary])',
      'checks = Fact("checks", "Checks", "shop.change", "change=41", "state")',
      'summary = Cited("summary", ["checks"], "The checks are running.")',
    ].join("\n");
    await tend.call("board.note", { name: "ci", title: "CI", statements });
    await b.advance(MINUTE);
    await tend.call("board.note", { name: "ci", title: "CI", statements });
    const seen: (readonly [string, string])[] = [];
    const step = async (state: string): Promise<void> => {
      shop.states.set("41", state);
      await b.advance(MINUTE);
      const now = b.noteFacts(me);
      seen.push([
        valueOf(now, "checks"),
        now.cited[0]?.cited.kind ?? "missing",
      ]);
    };
    await step("failing");
    await step("passed");
    await step("unknown");
    shop.states.set("41", "passed");
    const late: { release: () => void } = { release: () => {} };
    shop.held = new Promise((resolve) => (late.release = resolve));
    await b.advance(MINUTE);
    shop.held = null;
    shop.states.set("41", "unknown");
    const again = await b.again(me, "shop.change", { change: "41" });
    const before = valueOf(b.noteFacts(me), "checks");
    late.release();
    await b.acted();
    expect([
      seen,
      again.kind,
      before,
      valueOf(b.noteFacts(me), "checks"),
    ]).toEqual([
      [
        ["failing", "stale"],
        ["passed", "stale"],
        ["unknown", "stale"],
      ],
      "read",
      "unknown",
      "unknown",
    ]);
  });
});

const mixedOf = (ask: AskId): string =>
  [
    'root = Stack("stack", [decision, started, release, other, summary])',
    `decision = Fact("decision", "Decision", "garden.ask", "ask=${ask}", "state")`,
    'started = Fact("started", "Started", "shop.jobs", "", "counts.started")',
    'release = Fact("release", "Release", "shop.change", "change=41", "state")',
    'other = Fact("other", "Other change", "shop.change", "change=42", "state")',
    'summary = Cited("summary", ["decision", "started", "release"], "Waiting for your decision before the four tickets start and release 41 goes out.")',
  ].join("\n");

const liveOf = async (
  tend: Tend,
): Promise<{
  readonly live: readonly string[];
  readonly maintains: string | null;
}> => {
  const described = await tend.call("board.description", {});
  const done =
    described.kind === "done"
      ? (described.done as {
          readonly live?: readonly string[];
          readonly maintains?: string;
        })
      : {};
  return { live: done.live ?? [], maintains: done.maintains ?? null };
};

describe("B1 on the daemon, the mixed note", () => {
  const mixed = async () => {
    const planting = await planted();
    const ask = await askOf(planting.tend);
    await planting.tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: mixedOf(ask),
    });
    await planting.b.advance(MINUTE);
    await planting.tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: mixedOf(ask),
    });
    return { ...planting, ask, before: await planting.quiet() };
  };

  test("the Ask answered, two of four jobs started, the reference change closed and another merged: each value moves with no redraw, the words are marked, and the answered Ask holds no answer control", async () => {
    const { shop, b, me, ask, quiet, before } = await mixed();
    const written = await b.described(me);
    await b.answer(ask, "Start them");
    await b.advance(MINUTE);
    await b.acted();
    const answered = await quiet();
    shop.started = 2;
    shop.states.set("41", "closed");
    shop.states.set("42", "merged");
    await b.advance(MINUTE);
    await b.acted();
    const after = b.noteFacts(me);
    expect([
      valueOf(after, "decision"),
      valueOf(after, "started"),
      valueOf(after, "release"),
      valueOf(after, "other"),
    ]).toEqual(["answered", "2", "closed", "merged"]);
    expect(
      after.cited[0]?.cited.kind === "stale"
        ? after.cited[0].cited.changed.map((one) => [
            one.fact,
            one.was,
            one.now,
          ])
        : [],
    ).toEqual([
      ["decision", "unanswered", "answered"],
      ["started", "0", "2"],
      ["release", "open", "closed"],
    ]);
    expect([
      await b.described(me),
      b.asks().some((one) => one.id === ask),
    ]).toEqual([written, false]);
    expect([before, answered.letters - before.letters, await quiet()]).toEqual([
      { turns: 0, letters: 0, delivered: 0, fyis: 0 },
      1,
      answered,
    ]);
  });

  test("a withdrawn Ask reads withdrawn with no answer control, while the board has no viewer at all", async () => {
    const { b, tend, me, ask } = await mixed();
    const withdrawn = await tend.call("messages.withdraw", {
      ask,
      why: "the tickets were started another way",
      answeredElsewhere: null,
    });
    await b.advance(MINUTE);
    expect([
      withdrawn.kind,
      valueOf(b.noteFacts(me), "decision"),
      b.asks().some((one) => one.id === ask),
    ]).toEqual(["done", "withdrawn", false]);
  });
});

describe("B2 on the daemon, what makes cited words stale", () => {
  test("identical reads keep them current, an uncited change leaves them, one cited change marks them, a later fresh read never clears the mark, and a note with no Facts stays a snapshot", async () => {
    const { shop, b, tend, me } = await planted();
    const statements = [
      'root = Stack("stack", [release, other, summary])',
      'release = Fact("release", "Release", "shop.change", "change=41", "state")',
      'other = Fact("other", "Other", "shop.change", "change=42", "state")',
      'summary = Cited("summary", ["release"], "Release 41 is open.")',
    ].join("\n");
    await tend.call("board.note", { name: "plan", title: "Plan", statements });
    await tend.call("board.note", {
      name: "old",
      title: "Old",
      statements: 'Markdown("Release 41 is open, as of this morning.")',
    });
    await b.advance(MINUTE);
    await tend.call("board.note", { name: "plan", title: "Plan", statements });
    const kindNow = () => b.noteFacts(me).cited[0]?.cited.kind;
    const readsBefore = shop.reads.length;
    await b.advance(3 * MINUTE);
    const identical = [kindNow(), shop.reads.length > readsBefore];
    shop.states.set("42", "merged");
    await b.advance(MINUTE);
    const unrelated = kindNow();
    shop.states.set("41", "closed");
    await b.advance(MINUTE);
    const cited = kindNow();
    await b.advance(3 * MINUTE);
    const fresh = kindNow();
    const notes = b.noteFacts(me);
    expect([identical, unrelated, cited, fresh]).toEqual([
      ["current", true],
      "current",
      "stale",
      "stale",
    ]);
    expect([
      notes.facts.some((one) => one.note === "old"),
      notes.cited.some((one) => one.note === "old"),
      (await liveOf(tend)).live.some((line) => line.startsWith("old")),
    ]).toEqual([false, false, false]);
  });
});

describe("B4 on the daemon, a source that fails, a garden whose automations are off and a restart", () => {
  test("a failed read never shows as current, the display reads on with automations off, a restart mid-read shows nothing old as current, and no observation writes the board", async () => {
    const { shop, b, tend, me } = await planted();
    const ask = await askOf(tend);
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    await b.advance(MINUTE);
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    const written = await b.described(me);
    const observedNow = () =>
      b.noteFacts(me).facts.find((one) => one.id === "release")?.observed.kind;
    shop.states.delete("41");
    await b.advance(MINUTE);
    const failing = observedNow();
    b.automations(me, "off");
    shop.states.set("41", "open");
    await b.advance(10 * MINUTE);
    const recovered = [
      observedNow(),
      valueOf(b.noteFacts(me), "release"),
      b.noteFacts(me).cited[0]?.cited.kind,
    ];
    shop.states.set("41", "closed");
    const late: { release: () => void } = { release: () => {} };
    shop.held = new Promise((resolve) => (late.release = resolve));
    await b.restart();
    const restarting = observedNow();
    shop.held = null;
    late.release();
    await b.acted();
    await b.advance(MINUTE);
    const refused = await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: "Head([Strips()])",
    });
    expect([
      failing,
      recovered,
      restarting,
      valueOf(b.noteFacts(me), "release"),
      b.noteFacts(me).cited[0]?.cited.kind,
      refused.kind,
      await b.described(me),
    ]).toEqual([
      "kept",
      ["now", "open", "current"],
      "pending",
      "closed",
      "stale",
      "refused",
      written,
    ]);
  });
});

describe("B5 on the daemon, notes changed while a read is in flight", () => {
  const inFlight = async () => {
    const planting = await planted();
    const statements = [
      'root = Stack("stack", [release, summary])',
      'release = Fact("release", "Release", "shop.change", "change=41", "state")',
      'summary = Cited("summary", ["release"], "Release 41 is open.")',
    ].join("\n");
    await planting.tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements,
    });
    await planting.tend.call("board.note", {
      name: "aside",
      title: "Aside",
      statements: 'Markdown("Unrelated.")',
    });
    await planting.b.advance(MINUTE);
    await planting.tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements,
    });
    planting.shop.states.set("41", "closed");
    const late: { release: () => void } = { release: () => {} };
    planting.shop.held = new Promise((resolve) => (late.release = resolve));
    await planting.b.advance(MINUTE);
    planting.shop.held = null;
    return {
      ...planting,
      statements,
      land: async () => (late.release(), await planting.b.acted()),
    };
  };

  test("a move, an edit of another note and a comment while a read is in flight keep their place, and the read lands on the note it was for", async () => {
    const { b, tend, me, land } = await inFlight();
    const moved = await tend.call("board.move", {
      kind: "note",
      name: "plan",
      x: 320,
      y: 40,
    });
    const edited = await tend.call("board.note", {
      name: "aside",
      title: "Aside",
      statements: 'Markdown("Still unrelated.")',
    });
    const commented = await b.comment(
      {
        kind: "comments",
        to: me,
        comments: [
          {
            about: { kind: "part", name: "plan", on: { kind: "page" } },
            body: "Is 41 out?",
          },
        ],
      },
      "flight-1",
    );
    await land();
    const letter =
      (await b.letters(me)).find((one) => one.includes("Is 41 out?")) ?? "";
    expect([
      moved.kind,
      edited.kind,
      commented.kind,
      b.board(me).places,
      valueOf(b.noteFacts(me), "release"),
      b.noteFacts(me).cited[0]?.cited.kind,
      letter.includes("On plan: Is 41 out?"),
    ]).toEqual([
      "done",
      "done",
      "done",
      [{ card: { kind: "note", name: "plan" }, x: 320, y: 40 }],
      "closed",
      "stale",
      true,
    ]);
  });

  test("a note erased and written again on another change while a read is in flight is never brought back, and nothing reads the old change after", async () => {
    const { shop, b, tend, me, land } = await inFlight();
    await tend.call("board.erase", { kind: "note", name: "plan" });
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements:
        'root = Fact("next", "Next", "shop.change", "change=42", "state")',
    });
    await land();
    shop.reads.splice(0);
    await b.advance(3 * MINUTE);
    expect([
      b.noteFacts(me).facts.map((one) => one.id),
      b.noteFacts(me).cited,
      [...new Set(shop.reads)],
    ]).toEqual([["next"], [], ["42"]]);
  });
});

describe("B7 on the daemon, reads counted against references, gardens, viewers and a restart", () => {
  test("a source is read once a cycle per garden that shows it, however many Facts, notes and viewers there are, and a restart adds no second reading", async () => {
    const { shop, b, tend, me } = await planted();
    const other = await b.wear("noter");
    const many = (prefix: string) => {
      const ids = Array.from({ length: 50 }, (_, at) => `${prefix}${at}`);
      return [
        `root = Stack("stack", [${ids.join(", ")}, ${prefix}jobs, ${prefix}other])`,
        ...ids.map(
          (id) =>
            `${id} = Fact("${id}", "Release", "shop.change", "change=41", "state")`,
        ),
        `${prefix}jobs = Fact("${prefix}jobs", "Started", "shop.jobs", "", "counts.started")`,
        `${prefix}other = Fact("${prefix}other", "Other", "shop.change", "change=42", "state")`,
      ].join("\n");
    };
    await tend.call("board.note", {
      name: "first",
      title: "First",
      statements: many("a"),
    });
    await tend.call("board.note", {
      name: "second",
      title: "Second",
      statements: many("b"),
    });
    await other.call("board.note", {
      name: "theirs",
      title: "Theirs",
      statements: many("c"),
    });
    await b.advance(MINUTE);
    const counted = async (): Promise<readonly number[]> => {
      shop.reads.splice(0);
      const jobsBefore = shop.jobsRead;
      await b.advance(MINUTE);
      await b.advance(MINUTE);
      return [
        shop.reads.filter((one) => one === "41").length,
        shop.reads.filter((one) => one === "42").length,
        shop.jobsRead - jobsBefore,
      ];
    };
    const quiet = await counted();
    shop.reads.splice(0);
    const jobsBefore = shop.jobsRead;
    for (let viewer = 0; viewer < 100; viewer += 1) b.noteFacts(me);
    await liveOf(tend);
    await liveOf(other);
    const viewed = [shop.reads.length, shop.jobsRead - jobsBefore];
    await b.restart();
    await b.advance(MINUTE);
    const restarted = await counted();
    expect({ quiet, viewed, restarted }).toEqual({
      quiet: [4, 4, 2],
      viewed: [0, 0],
      restarted: [4, 4, 2],
    });
  });
});

describe("B8 on the daemon, a display and a work dependency on one Ask", () => {
  test("the answer reaches the Tendy once whether the Ask is shown on a note or the note was erased, and a display change alone reaches nobody", async () => {
    const { shop, b, tend, me, quiet } = await planted();
    const shown = await askOf(tend);
    const hidden = await tend.call("messages.ask", {
      ...ASKING,
      key: "start-later",
    });
    const unshown =
      hidden.kind === "queued" && hidden.condition.on.kind === "asks"
        ? hidden.condition.on.asks[0]!
        : ("" as AskId);
    const display = (ask: AskId, id: string) =>
      [
        'root = Stack("stack", [decision, release])',
        `decision = Fact("${id}", "Decision", "garden.ask", "ask=${ask}", "state")`,
        `release = Fact("${id}-release", "Release", "shop.change", "change=41", "state")`,
      ].join("\n");
    await tend.call("board.note", {
      name: "shown",
      title: "Shown",
      statements: display(shown, "decision"),
    });
    await tend.call("board.note", {
      name: "gone",
      title: "Gone",
      statements: display(unshown, "later"),
    });
    await b.advance(MINUTE);
    const before = await quiet();
    shop.states.set("41", "closed");
    await b.advance(MINUTE);
    await b.acted();
    const displayOnly = await quiet();
    await tend.call("board.erase", { kind: "note", name: "gone" });
    await b.answer(shown, "Start them");
    await b.answer(unshown, "Start them");
    await b.advance(MINUTE);
    await b.acted();
    await b.advance(MINUTE);
    await b.acted();
    const answered = await quiet();
    expect([
      displayOnly,
      answered.letters - before.letters,
      b.asks().filter((one) => one.from === me),
      valueOf(b.noteFacts(me), "decision"),
    ]).toEqual([before, 2, [], "answered"]);
  });
});

describe("B9 on the daemon, what a shipped role reads and what the board shows", () => {
  test("a Gardener's read of its notes is the board's resolved facts line for line after a quiet update, a failed read and its recovery, and a change mid-turn is read with no read of its own", async () => {
    const { shop, b, tend, me } = await planted("gardener");
    const ask = await askOf(tend);
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    await b.advance(MINUTE);
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: planOf(ask),
    });
    const same = async (): Promise<boolean> =>
      JSON.stringify((await liveOf(tend)).live) ===
      JSON.stringify(factWords(b.noteFacts(me)));
    shop.states.set("41", "closed");
    await b.advance(MINUTE);
    const quietUpdate = await same();
    shop.states.delete("41");
    await b.advance(MINUTE);
    const failed = [
      await same(),
      (await liveOf(tend)).live.some((line) =>
        line.startsWith("plan/release, Release: closed, last read"),
      ),
    ];
    shop.states.set("41", "merged");
    await b.advance(10 * MINUTE);
    const recovered = await same();
    const reads = shop.reads.length;
    const first = await liveOf(tend);
    const ownReads = shop.reads.length - reads;
    shop.states.set("41", "reverted");
    await b.advance(MINUTE);
    const second = await liveOf(tend);
    const midTurn = [
      first.live.some((line) =>
        line.startsWith("plan/release, Release: merged"),
      ),
      second.live.some((line) =>
        line.startsWith("plan/release, Release: reverted"),
      ),
      ownReads,
      await same(),
    ];
    expect({
      quietUpdate,
      failed,
      recovered,
      midTurn,
      owner: second.maintains,
      next: second.live.find((line) => line.startsWith("plan/decision")),
    }).toEqual({
      quietUpdate: true,
      failed: [true, true],
      recovered: true,
      midTurn: [true, true, 0, true],
      owner: LIVE_FACTS,
      next: "plan/decision, Decision: unanswered, kept current by Tend",
    });
  });
});

describe("B10 on the daemon, a comment on a row retired before the Tendy reads it", () => {
  test("the person's words stay on the row they chose with what the note showed then, the Tendy reads what is true now, its own Ask stays its duty, and Tend raises nothing and redraws nothing", async () => {
    const { b, tend, me } = await planted();
    const ask = await askOf(tend);
    const duty = await tend.call("messages.ask", {
      ...ASKING,
      key: "own-duty",
    });
    const table = (rows: string) =>
      [
        `root = Stack("stack", [decision, jobs])`,
        `decision = Fact("decision", "Decision", "garden.ask", "ask=${ask}", "state")`,
        `jobs = Table("Jobs", ["Job", "State"], [${rows}], true)`,
      ].join("\n");
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: table(
        '["Blocked", [["one", "waits"]]], ["Queued", [["two", "next"]]]',
      ),
    });
    await b.advance(MINUTE);
    const words = "Can we move forward on these?";
    await b.comment(
      {
        kind: "comments",
        to: me,
        comments: [
          {
            about: {
              kind: "part",
              name: "Blocked in Jobs",
              on: { kind: "page" },
            },
            body: words,
          },
        ],
      },
      "retired-1",
    );
    await tend.call("board.note", {
      name: "plan",
      title: "Plan",
      statements: table('["Queued", [["two", "next"]]]'),
    });
    const rewritten = await b.described(me);
    await b.answer(ask, "Start them");
    await b.restart();
    await b.advance(MINUTE);
    const letter =
      (await b.letters(me)).find((one) => one.includes(words)) ?? "";
    const now = await liveOf(await b.tendOf(me));
    const open = b.asks().filter((one) => one.from === me);
    expect([
      letter.includes(`On Blocked in Jobs: ${words}`),
      letter.includes("- plan/decision, Decision: unanswered"),
      now.live.includes(
        "plan/decision, Decision: answered, kept current by Tend",
      ),
    ]).toEqual([true, true, true]);
    expect([
      duty.kind,
      open.length,
      open[0]?.key,
      await b.described(me),
    ]).toEqual(["queued", 1, "own-duty", rewritten]);
  });
});
