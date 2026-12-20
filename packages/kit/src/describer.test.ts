import { describe, expect, test } from "bun:test";

import { KIT_DESCRIBER } from "./describer";

describe("KIT_DESCRIBER.prepareNote and tendiesIn", () => {
  test("namespaces multi-statement composed notes and extracts TendyNode IDs", () => {
    const prepared = KIT_DESCRIBER.prepareNote(
      "syncPlan",
      "syncPlan__",
      "Sync plan",
      [
        'root = Split("wide-left", [arch, code])',
        'arch = Diagram("Pipeline", "flow", [TendyNode("t-alder", "Working"), Node("r", "RPC", [], "", "same"), Edge("t-alder", "r", "sends", "solid", "", "same")])',
        'code = Code("Flush", "pseudocode", ["send(batch)"], [])',
      ].join("\n"),
    );
    expect(prepared.kind).toBe("prepared");
    if (prepared.kind === "prepared") {
      expect(prepared.card).toBe(
        'syncPlan = Card([Title("Sync plan"), syncPlan__root])',
      );
      expect(prepared.helpers).toContain("syncPlan__root = Split");
      expect(prepared.helpers).toContain("[syncPlan__arch, syncPlan__code]");
      const full = [
        'root = Stack("stack", [syncPlan])',
        prepared.card,
        prepared.helpers,
      ].join("\n");
      expect(KIT_DESCRIBER.tendiesIn(full)).toEqual(["t-alder"]);
    }
  });

  test("refuses ASCII box-art diagrams inside Markdown notes and directs the agent to Diagram", () => {
    const box = KIT_DESCRIBER.prepareNote(
      "plan",
      "plan__",
      "Flow",
      'Markdown("```\\n┌──────┐   ┌──────┐\\n│ Auth │──▶│ Sync │\\n└──────┘   └──────┘\\n```")',
    );
    expect(box.kind).toBe("refused");
    if (box.kind === "refused")
      expect(box.reasons.join("\n")).toContain("Diagram(...)");

    const arrows = KIT_DESCRIBER.prepareNote(
      "plan",
      "plan__",
      "Flow",
      'Markdown("Watcher --> Queue\\nQueue --> Receiver")',
    );
    expect(arrows.kind).toBe("refused");
    if (arrows.kind === "refused")
      expect(arrows.reasons.join("\n")).toContain("Diagram(...)");
  });

  test("refuses non-note chrome parts inside a note", () => {
    const chrome = KIT_DESCRIBER.prepareNote(
      "plan",
      "plan__",
      "Chrome",
      "Head([Strips()])",
    );
    expect(chrome.kind).toBe("refused");
    if (chrome.kind === "refused")
      expect(chrome.reasons.join("\n")).toContain("is not a note part");
  });
});

describe("KIT_DESCRIBER.factsIn", () => {
  const plan = KIT_DESCRIBER.prepareNote(
    "plan",
    "plan__",
    "Plan",
    [
      'root = Stack("stack", [release, decision, summary])',
      'release = Fact("release", "Release", "shop.change", "change=41&repo=kiln", "state")',
      'decision = Fact("decision", "Decision", "garden.ask", "ask=ask-7", "state")',
      'summary = Cited("summary", ["release", "decision"], "Waiting for your decision.")',
    ].join("\n"),
  );

  const described = (...more: readonly string[]): string => {
    if (plan.kind !== "prepared") throw new Error(plan.reasons.join("; "));
    return [
      'root = Stack("stack", [plan, other])',
      plan.card,
      plan.helpers,
      ...more,
    ].join("\n");
  };

  test("each Fact and Cited of a note, under the note that holds them, with what its source is given", () => {
    expect(
      KIT_DESCRIBER.factsIn(
        described(
          'other = Fact("count", "Count", "shop.jobs", "", "counts.started")',
        ),
      ),
    ).toEqual({
      facts: [
        {
          id: "release",
          note: "plan",
          label: "Release",
          source: {
            kind: "source",
            binding: {
              name: "shop.change",
              params: { change: "41", repo: "kiln" },
            },
            field: "state",
          },
        },
        {
          id: "decision",
          note: "plan",
          label: "Decision",
          source: { kind: "ask", ask: "ask-7" },
        },
        {
          id: "count",
          note: null,
          label: "Count",
          source: {
            kind: "source",
            binding: { name: "shop.jobs", params: {} },
            field: "counts.started",
          },
        },
      ],
      cited: [
        {
          id: "summary",
          note: "plan",
          facts: ["release", "decision"],
          words: "Waiting for your decision.",
        },
      ],
      refusals: [],
    });
  });

  test("refuses two Facts with one id, a Cited naming a Fact the board does not hold, and a parameter given twice", () => {
    const refusals = (...more: readonly string[]) =>
      KIT_DESCRIBER.factsIn(described(...more)).refusals;
    expect(
      refusals(
        'other = Fact("release", "Again", "shop.change", "change=42", "state")',
      ),
    ).toEqual([
      'two Facts have the id "release": give each Fact on your board its own id',
    ]);
    expect(refusals('other = Cited("later", ["shipped"], "Shipped.")')).toEqual(
      [
        'Cited "later" names the Fact "shipped", and no Fact on your board has that id',
      ],
    );
    expect(
      refusals('other = Fact("count", "Count", "shop.jobs", "a=1&a=2", "n")'),
    ).toEqual([
      'the Fact "count" gives a twice: give each parameter once, as name=value pairs joined by &',
    ]);
  });

  test("refuses two Cited of one id in one note, and keeps one id in two notes apart", () => {
    const again = KIT_DESCRIBER.prepareNote(
      "again",
      "again__",
      "Again",
      [
        'root = Stack("stack", [one, two])',
        'one = Cited("summary", ["release"], "One.")',
        'two = Cited("summary", ["release"], "Two.")',
      ].join("\n"),
    );
    const elsewhere = KIT_DESCRIBER.prepareNote(
      "elsewhere",
      "elsewhere__",
      "Elsewhere",
      [
        'root = Stack("stack", [one])',
        'one = Cited("summary", ["release"], "Elsewhere.")',
      ].join("\n"),
    );
    if (again.kind !== "prepared" || elsewhere.kind !== "prepared")
      throw new Error("the notes were refused");
    const holding = (
      name: string,
      note: { readonly card: string; readonly helpers: string },
    ) =>
      KIT_DESCRIBER.factsIn(
        described(`other = Stack("stack", [${name}])`, note.card, note.helpers),
      ).refusals;
    expect([holding("again", again), holding("elsewhere", elsewhere)]).toEqual([
      [
        'two Cited passages in the note again have the id "summary": give each Cited in a note its own id',
      ],
      [],
    ]);
  });
});
