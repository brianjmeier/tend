import { describe, expect, test } from "bun:test";

import { KIT_DESCRIBER, staticNote } from "./describer";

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

  const note = (...lines: readonly string[]) =>
    KIT_DESCRIBER.prepareNote("plan", "plan__", "Plan", lines.join("\n"));

  test("two roots cannot silently replace the evidence in a decision or board note", () => {
    const results =
      'Table("Trial", ["Version", "Visible"], [["New", "120"]], false)';
    const risks =
      'Table("Rollback", ["Version", "Hidden"], [["Old", "18"]], false)';
    const duplicate = `root = ${results}\nroot = ${risks}`;
    const visual = staticNote(duplicate);
    const board = note(duplicate);
    expect(visual.kind).toBe("refused");
    expect(board.kind).toBe("refused");
    if (visual.kind === "refused" && board.kind === "refused") {
      expect(visual.why).toContain('root = Stack("stack",');
      expect(board.reasons).toContain(visual.why);
    }
  });

  test("a second helper cannot replace the result shown on both sides of a comparison", () => {
    const duplicate = [
      'root = Compare("Outcomes", [Side("Before", "plain", [out]), Side("After", "plain", [out])])',
      'out = Text("Did not pass")',
      'out = Text("Passed")',
    ].join("\n");
    const visual = staticNote(duplicate);
    expect(visual.kind === "refused" && visual.why).toContain('"out"');
    expect(note(duplicate).kind).toBe("refused");
    expect(staticNote(duplicate.split("\n").slice(0, 2).join("\n")).kind).toBe(
      "drawn",
    );
  });

  test("a single root can group parts that quote the assignment syntax", () => {
    const grouped = [
      'root = Stack("stack", [trial, risks])',
      'trial = Text("The example starts with root = Stack")',
      'risks = Text("The old version hides 18 orders.")',
    ].join("\n");
    expect(staticNote(grouped).kind).toBe("drawn");
    expect(note(grouped).kind).toBe("prepared");
  });

  const WAITING_TABLE =
    'tickets = Table("Tickets", ["Ticket", "What happens"], [["GDN-1", ["waits on you", "waits"]]], false)';

  const WAITS_UNASKED =
    'the waits tone says the person must act, and this note holds nothing they can answer: draw an Ask beside it, or show an ask you raised with Fact(id, label, "garden.ask", "ask=<its id>", "state"); what waits on no one takes another tone';

  test("refuses the waits tone on any part when the note holds nothing to answer, saying what to draw instead", () => {
    const waiting = [
      WAITING_TABLE.replace("tickets = ", ""),
      'Graph("Work", [["cut", "Cut the branch", "", ["your call", "waits"], "", ""]], [])',
      'Badge("Your call", "waits")',
      'Board("Standup", [Column("Waits on you", [Card([Title("Pick a name")])], "waits")])',
      'Diagram("Flow", "flow", [Node("q", "Queue", [], ["your call", "waits"], "same")])',
      'Diagram("Flow", "flow", [Node("q", "Queue", [], "", "same"), Pin("q", "1", "Pick a size.", "waits")])',
      'Code("Flush", "pseudocode", ["send(batch)"], [[1, "Pick a size.", "waits"]])',
      'Compare("Sync", [Side("Before", "plain", [Text("Polls.")]), Side("Your pick", "waits", [Text("Pushes.")])])',
      'Diagram("Model", "erd", [Entity("asks", "asks", [["id", "uuid", "PK"]], ["your call", "waits"], "same")])',
      'Branches("Retry", "options", [Branch("Option A", "Queues.", ["your call", "waits"], [Text("Coalesces.")]), Branch("Option B", "Logs.", "", [Text("Replays.")])])',
    ].map((statements) => note(statements));
    expect(
      waiting.map((one) => (one.kind === "refused" ? one.reasons : one.kind)),
    ).toEqual(waiting.map(() => [WAITS_UNASKED]));
  });

  test("leaves the waits tone to a save proposal's own checks, which refuse an Ask", () => {
    expect(
      staticNote(
        'Graph("Work", [["cut", "Cut the branch", "", ["your call", "waits"], "", ""]], [])',
      ).kind,
    ).toBe("drawn");
  });

  test("draws a waits state beside an Ask, the Decision it becomes, or a garden.ask Fact, and any other tone alone", () => {
    expect(
      [
        note(
          'root = Stack("stack", [tickets, first])',
          WAITING_TABLE,
          'first = Ask("gdn-1", "Ship GDN-1 now?", [["Ship it", "It lands today.", "lean"], ["Wait", "It waits a week.", ""]], "GDN-1", "", 60, [tickets])',
        ),
        note(
          'root = Stack("stack", [tickets, first])',
          WAITING_TABLE,
          'first = Decision("ask-7", [tickets])',
        ),
        note(
          'root = Stack("stack", [tickets, asked])',
          WAITING_TABLE,
          'asked = Fact("asked", "Your call", "garden.ask", "ask=ask-7", "state")',
        ),
        note(
          'Table("Tickets", ["Ticket", "What happens"], [["GDN-1", ["blocked", "warn"]]], false)',
        ),
      ].map((one) => (one.kind === "refused" ? one.reasons : one.kind)),
    ).toEqual(["prepared", "prepared", "prepared", "prepared"]);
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
