import { describe, expect, test } from "bun:test";

import {
  TendyId,
  type AskHeld,
  type Described,
  type Reading,
  type SourceBinding,
  type SourceRead,
} from "../../../../packages/protocol/src/index";
import { KIT_DESCRIBER } from "../../../../packages/kit/src/index";
import {
  describedBy,
  type Describing,
} from "../../../../packages/tend/src/describe";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { openWriter, type Writer } from "../state/index";
import { notes, type Notes } from "./index";

const DIR = "/home/someone/tend/state";
const FERN = TendyId.spelled("t-fern");
const REED = TendyId.spelled("t-reed");
const AT = "2026-12-16T10:00:00.000Z";

const PLAN = [
  'root = Stack("stack", [release, started, decision, summary])',
  'release = Fact("release", "Release", "shop.change", "change=41", "state")',
  'started = Fact("started", "Started", "shop.jobs", "", "counts.started")',
  'decision = Fact("decision", "Decision", "garden.ask", "ask=ask-7", "state")',
  'summary = Cited("summary", ["release", "decision"], "Waiting for your decision before the release.")',
].join("\n");

const SHOP_TAKES = (name: string): readonly string[] | null =>
  ({ "shop.change": ["change"], "shop.jobs": [] })[name] ?? null;

const GARDEN = 'root = Stack("stack", [page])\npage = Stack("stack", [])';

type Bench = {
  readonly notes: Notes;
  readonly values: Map<string, SourceRead>;
  readonly asks: Map<string, AskHeld>;
  readonly reads: () => number;
  readonly shown: Map<TendyId, Described>;
  readonly gone: Set<string>;
  write(tendy: TendyId, describing: Describing): Promise<void>;
};

const keyOf = (binding: SourceBinding): string =>
  `${binding.name}?${new URLSearchParams(binding.params).toString()}`;

const bench = async (describer = KIT_DESCRIBER): Promise<Bench> => {
  const opened = await openWriter(
    fakeWorld(FAKE_START).world,
    DIR,
    "notes test",
  );
  if (opened.kind !== "opened")
    throw new Error("the state folder did not open");
  const writer: Writer = opened.writer;
  const shown = new Map<TendyId, Described>([
    [FERN, { kind: "described", text: GARDEN, kit: 8 }],
    [REED, { kind: "described", text: GARDEN, kit: 8 }],
  ]);
  const values = new Map<string, SourceRead>();
  const asks = new Map<string, AskHeld>();
  const gone = new Set<string>();
  let reads = 0;
  const made = notes({
    describer,
    writer,
    described: (tendy) => shown.get(tendy) ?? { kind: "none" },
    readings: (_garden, sources): readonly Reading[] => {
      reads += 1;
      return sources.flatMap((source) => {
        const read = values.get(keyOf(source));
        return read === undefined ? [] : [{ source, every: 60_000, read }];
      });
    },
    ask: (id) => asks.get(id) ?? null,
    takes: (name) => (gone.has(name) ? null : SHOP_TAKES(name)),
  });
  return {
    notes: made,
    values,
    asks,
    reads: () => reads,
    shown,
    gone,
    write: async (tendy, describing) => {
      await writer.commit((doc) => {
        const written = describedBy(
          KIT_DESCRIBER,
          (shown.get(tendy) as { text: string }).text,
          describing,
          { standingOf: () => "here", kept: () => [] },
          SHOP_TAKES,
        );
        if (written.described === null)
          throw new Error(JSON.stringify(written.answer));
        shown.set(tendy, written.described);
        return made.written(doc, tendy, written.described, describing);
      });
    },
  };
};

const read = (value: Record<string, unknown>): SourceRead => ({
  kind: "read",
  value: value as never,
  at: AT,
});

const releaseIs = (on: Bench, state: string, change = "41"): void => {
  on.values.set(
    keyOf({ name: "shop.change", params: { change } }),
    read({ state }),
  );
};

const plan = (statements: string = PLAN): Describing => ({
  kind: "note",
  name: "plan",
  title: "Plan",
  statements,
});

describe("a note's live facts", () => {
  test("identical board text is parsed once while source availability and edits stay live", async () => {
    let parses = 0;
    const on = await bench({
      ...KIT_DESCRIBER,
      factsIn: (text) => {
        parses++;
        return KIT_DESCRIBER.factsIn(text);
      },
    });
    on.shown.set(FERN, { kind: "described", text: PLAN, kit: 8 });
    on.shown.set(REED, { kind: "described", text: PLAN, kit: 8 });
    for (let i = 0; i < 100; i++) on.notes.sources(i % 2 === 0 ? FERN : REED);
    expect(parses).toBe(1);
    on.gone.add("shop.jobs");
    expect(on.notes.sources(FERN).map((s) => s.name)).toEqual(["shop.change"]);
    on.shown.set(FERN, { kind: "described", text: GARDEN, kit: 8 });
    expect(on.notes.sources(FERN)).toEqual([]);
    expect(parses).toBe(2);
    on.gone.clear();
    expect(on.notes.sources(REED)).toHaveLength(2);
  });

  test.each([128, 129, 256])(
    "%i different boards stay parsed while active and retire on removal",
    async (count) => {
      let parses = 0;
      const on = await bench({
        ...KIT_DESCRIBER,
        factsIn: (text) => {
          parses++;
          return KIT_DESCRIBER.factsIn(text);
        },
      });
      const boards = Array.from({ length: count }, (_, i) => {
        const garden = TendyId.spelled(`t-member-${i}`);
        on.shown.set(garden, {
          kind: "described",
          text: `root = Stack("stack", [Title("Board ${i}")])`,
          kit: 8,
        });
        return { garden, sources: [] };
      });
      for (let i = 0; i < 11; i++) on.notes.withSources(boards);
      expect(parses).toBe(count);
      on.notes.withSources(boards.slice(1));
      on.notes.withSources(boards);
      expect(parses).toBe(count + 1);
      on.shown.set(boards[0]!.garden, {
        kind: "described",
        text: PLAN,
        kit: 8,
      });
      expect(on.notes.withSources(boards)[0]!.sources).toHaveLength(2);
      expect(parses).toBe(count + 2);
    },
  );

  test("the sources a garden's notes read, each once however many Facts name it", async () => {
    const on = await bench();
    const many = Array.from(
      { length: 100 },
      (_, at) =>
        `f${at} = Fact("f${at}", "Release", "shop.change", "change=41", "state")`,
    );
    await on.write(
      FERN,
      plan(
        [
          `root = Stack("stack", [${many.map((_, at) => `f${at}`).join(", ")}, other])`,
          ...many,
          'other = Fact("other", "Other", "shop.change", "change=42", "state")',
        ].join("\n"),
      ),
    );
    expect(on.notes.sources(FERN)).toEqual([
      { name: "shop.change", params: { change: "41" } },
      { name: "shop.change", params: { change: "42" } },
    ]);
  });

  test("pending before the first read, then each value with when it was read, and an Ask by its state", async () => {
    const on = await bench();
    on.asks.set("ask-7", { from: FERN, state: "open" });
    await on.write(FERN, plan());
    expect(
      on.notes.facts(FERN).facts.map((one) => [one.id, one.observed.kind]),
    ).toEqual([
      ["release", "pending"],
      ["started", "pending"],
      ["decision", "now"],
    ]);
    on.values.set(
      keyOf({ name: "shop.change", params: { change: "41" } }),
      read({ state: "open" }),
    );
    on.values.set(
      keyOf({ name: "shop.jobs", params: {} }),
      read({ counts: { started: 2 } }),
    );
    expect(on.notes.facts(FERN).facts.map((one) => one.observed)).toEqual([
      { kind: "now", value: "open", at: AT },
      { kind: "now", value: "2", at: AT },
      { kind: "now", value: "unanswered", at: null },
    ]);
  });

  test("an answered or withdrawn Ask shows that, and an Ask of another garden shows nothing of it", async () => {
    const on = await bench();
    await on.write(FERN, plan());
    on.asks.set("ask-7", { from: FERN, state: "answered" });
    const answered = on.notes
      .facts(FERN)
      .facts.find((one) => one.id === "decision")?.observed;
    on.asks.set("ask-7", { from: FERN, state: "withdrawn" });
    const withdrawn = on.notes
      .facts(FERN)
      .facts.find((one) => one.id === "decision")?.observed;
    on.asks.set("ask-7", { from: REED, state: "open" });
    const others = on.notes
      .facts(FERN)
      .facts.find((one) => one.id === "decision")?.observed;
    expect([answered, withdrawn, others]).toEqual([
      { kind: "now", value: "answered", at: null },
      { kind: "now", value: "withdrawn", at: null },
      { kind: "unavailable", why: "ask-7 is not an ask of this garden" },
    ]);
  });

  test("a board kept from before Facts were checked reads each source with only what it takes, and one missing what it needs reads nothing", async () => {
    const on = await bench();
    on.shown.set(FERN, {
      kind: "described",
      text: [
        'root = Stack("stack", [a, b, c])',
        'a = Fact("a", "A", "shop.change", "change=41&x=1", "state")',
        'b = Fact("b", "B", "shop.change", "x=2&change=41", "state")',
        'c = Fact("c", "C", "shop.change", "nothing=1", "state")',
      ].join("\n"),
      kit: 8,
    });
    releaseIs(on, "open");
    expect([
      on.notes.sources(FERN),
      on.notes.facts(FERN).facts.map((one) => one.observed),
    ]).toEqual([
      [{ name: "shop.change", params: { change: "41" } }],
      [
        { kind: "now", value: "open", at: AT },
        { kind: "now", value: "open", at: AT },
        { kind: "unavailable", why: "shop.change is not given all it needs" },
      ],
    ]);
  });

  test("a source no toolkit publishes any longer is unavailable, never pending forever", async () => {
    const on = await bench();
    await on.write(
      FERN,
      plan('root = Fact("gone", "Gone", "shop.jobs", "", "state")'),
    );
    on.gone.add("shop.jobs");
    expect(on.notes.facts(FERN).facts.map((one) => one.observed)).toEqual([
      { kind: "unavailable", why: "no toolkit in use publishes shop.jobs" },
    ]);
  });
});

describe("authored words on a note", () => {
  test("stay current while what they cite stays, and are marked when a cited value changes, not when an uncited one does", async () => {
    const on = await bench();
    on.asks.set("ask-7", { from: FERN, state: "open" });
    releaseIs(on, "open");
    await on.write(FERN, plan());
    const first = on.notes.facts(FERN).cited;
    on.values.set(
      keyOf({ name: "shop.jobs", params: {} }),
      read({ counts: { started: 2 } }),
    );
    const unrelated = on.notes.facts(FERN).cited;
    on.asks.set("ask-7", { from: FERN, state: "answered" });
    const answered = on.notes.facts(FERN).cited;
    expect([first[0]?.cited, unrelated[0]?.cited, answered[0]?.cited]).toEqual([
      { kind: "current" },
      { kind: "current" },
      {
        kind: "stale",
        changed: [
          {
            fact: "decision",
            label: "Decision",
            was: "unanswered",
            now: "answered",
          },
        ],
      },
    ]);
  });

  test("writing another note certifies nothing, and rewriting the note itself takes the values it was written against now", async () => {
    const on = await bench();
    on.asks.set("ask-7", { from: FERN, state: "open" });
    releaseIs(on, "open");
    await on.write(FERN, plan());
    releaseIs(on, "closed");
    await on.write(FERN, {
      kind: "note",
      name: "other",
      title: "Other",
      statements: 'Markdown("Something else")',
    });
    const after = on.notes.facts(FERN).cited[0]?.cited.kind;
    await on.write(FERN, plan());
    expect([after, on.notes.facts(FERN).cited[0]?.cited.kind]).toEqual([
      "stale",
      "current",
    ]);
  });

  test("a first read after the words were written never certifies them: they stay not checked until rewritten", async () => {
    const on = await bench();
    on.asks.set("ask-7", { from: FERN, state: "open" });
    await on.write(FERN, plan());
    on.values.set(keyOf({ name: "shop.change", params: { change: "41" } }), {
      kind: "read",
      value: { state: "closed" },
      at: "2026-12-16T10:01:00.000Z",
    });
    const read = on.notes.facts(FERN).cited[0]?.cited;
    await on.write(FERN, plan());
    expect([read, on.notes.facts(FERN).cited[0]?.cited]).toEqual([
      { kind: "unverified", unread: ["Release"] },
      { kind: "current" },
    ]);
  });

  test("a board edit that leaves the words alone keeps them stale", async () => {
    const on = await bench();
    on.asks.set("ask-7", { from: FERN, state: "open" });
    releaseIs(on, "open");
    await on.write(FERN, plan());
    on.asks.set("ask-7", { from: FERN, state: "answered" });
    await on.write(FERN, {
      kind: "statements",
      statements: 'page = Stack("stack", [other])\nother = Markdown("hello")',
    });
    const kept = on.notes.facts(FERN).cited[0]?.cited.kind;
    await on.write(FERN, {
      kind: "statements",
      statements:
        'plan__summary = Cited("summary", ["release", "decision"], "The release can go.")',
    });
    expect([kept, on.notes.facts(FERN).cited[0]?.cited.kind]).toEqual([
      "stale",
      "current",
    ]);
  });

  test("rewriting the note that holds a Fact never certifies words in another note that cite it", async () => {
    const on = await bench();
    releaseIs(on, "open");
    await on.write(FERN, {
      kind: "note",
      name: "status",
      title: "Status",
      statements:
        'root = Fact("release", "Release", "shop.change", "change=41", "state")',
    });
    await on.write(FERN, {
      kind: "note",
      name: "summary",
      title: "Summary",
      statements:
        'root = Cited("said", ["release"], "Waiting on the release.")',
    });
    releaseIs(on, "closed");
    await on.write(FERN, {
      kind: "note",
      name: "status",
      title: "Status",
      statements:
        'root = Fact("release", "Release state", "shop.change", "change=41", "state")',
    });
    expect(
      on.notes.facts(FERN).cited.map((one) => [one.id, one.cited]),
    ).toEqual([
      [
        "said",
        {
          kind: "stale",
          changed: [
            {
              fact: "release",
              label: "Release state",
              was: "open",
              now: "closed",
            },
          ],
        },
      ],
    ]);
  });

  test("words kept while a board edit binds their cited Fact to another source or field are not checked against it", async () => {
    const on = await bench();
    on.asks.set("ask-7", { from: FERN, state: "open" });
    releaseIs(on, "open");
    releaseIs(on, "open", "99");
    on.values.set(
      keyOf({ name: "shop.jobs", params: {} }),
      read({ counts: { started: 2 } }),
    );
    await on.write(FERN, plan());
    await on.write(FERN, {
      kind: "statements",
      statements:
        'plan__release = Fact("release", "Release", "shop.change", "change=99", "state")',
    });
    const elsewhere = on.notes.facts(FERN).cited[0]?.cited;
    on.values.set(
      keyOf({ name: "shop.change", params: { change: "41" } }),
      read({ state: "open", title: "open" }),
    );
    await on.write(FERN, plan());
    await on.write(FERN, {
      kind: "statements",
      statements:
        'plan__release = Fact("release", "Release", "shop.change", "change=41", "title")',
    });
    expect([elsewhere, on.notes.facts(FERN).cited[0]?.cited]).toEqual([
      { kind: "unverified", unread: ["Release"] },
      { kind: "unverified", unread: ["Release"] },
    ]);
  });

  test("an erased note keeps nothing of what it was written against, so the same name written again starts fresh", async () => {
    const on = await bench();
    on.asks.set("ask-7", { from: FERN, state: "open" });
    releaseIs(on, "open");
    await on.write(FERN, plan());
    await on.write(FERN, { kind: "unnote", name: "plan" });
    expect([on.notes.facts(FERN), on.notes.sources(FERN)]).toEqual([
      { facts: [], cited: [] },
      [],
    ]);
    releaseIs(on, "closed");
    await on.write(FERN, plan());
    expect(on.notes.facts(FERN).cited[0]?.cited).toEqual({ kind: "current" });
  });
});
