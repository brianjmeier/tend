import { describe, expect, test } from "bun:test";

import { describedAnswer } from "../../tend/src/describe";
import { DESCRIPTION_CHARS, merged, refusedIn } from "./merge";
import { said } from "./said";
import { GONE_REMAINING, KEPT_BOARD } from "./test-support/kept-board";
import { KIT_VERSION } from "./version";

const GARDEN = [
  'root = Stack("stack", [title, ship])',
  'title = Title("The kitchen")',
  'ship = Press("Ship it", "play", @Do("ship"))',
].join("\n");

const keptOf = (kept: string, statements: string): string => {
  const written = merged(kept, statements);
  if (written.kind !== "described")
    throw new Error(
      `the description was refused: ${written.reasons.join(" ")}`,
    );
  return written.text;
};

describe("a garden's description, merged by statement name", () => {
  test("written over nothing, it keeps what root reaches, drops a statement root does not reach and names it, and leaves out a statement written as null", () => {
    expect(
      merged("", `${GARDEN}\nstray = Text("Nobody reaches me")\ngone = null`),
    ).toEqual({
      kind: "described",
      kit: KIT_VERSION,
      text: GARDEN,
      statements: ["root", "title", "ship"],
      dropped: ["stray"],
    });
  });

  test("two statements sent change those two and leave the rest as they were", () => {
    const patched = merged(
      GARDEN,
      'title = Title("The pantry")\nship = Press("Ship the pantry", "check", @Do("ship-pantry"))',
    );
    expect(patched).toEqual({
      kind: "described",
      kit: KIT_VERSION,
      text: 'root = Stack("stack", [title, ship])\ntitle = Title("The pantry")\nship = Press("Ship the pantry", "check", @Do("ship-pantry"))',
      statements: ["root", "title", "ship"],
      dropped: [],
    });
  });

  test("a new statement is added once root reaches it, and one root does not reach is dropped and named", () => {
    expect(
      keptOf(
        GARDEN,
        'root = Stack("stack", [title, ship, note])\nnote = Text("Lids are tight")',
      ),
    ).toBe(
      `${GARDEN.replace("[title, ship]", "[title, ship, note]")}\nnote = Text("Lids are tight")`,
    );
    expect(merged(GARDEN, 'note = Text("Lids are tight")')).toEqual({
      kind: "described",
      kit: KIT_VERSION,
      text: GARDEN,
      statements: ["root", "title", "ship"],
      dropped: ["note"],
    });
  });

  test("a statement written as null is taken out, and what only it reached goes with it", () => {
    const kept = `${GARDEN.replace("[title, ship]", "[title, ship, card]")}\ncard = Card([note])\nnote = Text("Lids are tight")`;
    expect(
      merged(kept, 'root = Stack("stack", [title, ship])\ncard = null'),
    ).toEqual({
      kind: "described",
      kit: KIT_VERSION,
      text: GARDEN,
      statements: ["root", "title", "ship"],
      dropped: ["note"],
    });
  });

  test("everything sent again rewrites the garden", () => {
    expect(
      keptOf(GARDEN, 'root = Stack("row", [hello])\nhello = Text("Hello")'),
    ).toBe('root = Stack("row", [hello])\nhello = Text("Hello")');
  });

  test("a statement taken out while root still names it leaves a gap, and the patch is refused naming the statement", () => {
    expect(merged(GARDEN, "ship = null")).toEqual({
      kind: "refused",
      reasons: ["ship is used but never written"],
    });
  });

  test("a Board holding a Card is refused", () => {
    expect(merged(GARDEN, 'root = Board("Work", [Card([title])])').kind).toBe(
      "refused",
    );
  });

  test("a description with problems is refused whole, each problem named by its statement", () => {
    const refused = merged(
      GARDEN,
      'ship = Press("Ship it", "rocket", @Do("ship"))',
    );
    expect(refused.kind).toBe("refused");
    const reasons = refused.kind === "refused" ? refused.reasons : [];
    expect([
      reasons.length,
      reasons[0]?.startsWith('In ship, Press field "/glyph" expects one of'),
    ]).toEqual([1, true]);
  });

  test("a part the kit does not have is refused in words that list the parts it has", () => {
    const refused = merged(
      GARDEN,
      'root = Stack("stack", [title, Wiggle("hi")])',
    );
    expect(
      refused.kind === "refused" &&
        refused.reasons.some(
          (reason) =>
            reason.startsWith('In root, Wiggle Unknown component "Wiggle"') &&
            reason.includes("Stack, Section, Card"),
        ),
    ).toBe(true);
  });

  test("a kept board that names parts the kit no longer has takes a change to any other statement, and its writer is told what is still not drawn", () => {
    const changed = merged(KEPT_BOARD, 'below = Text("After")');
    expect(changed.kind).toBe("described");
    expect(
      changed.kind === "described"
        ? [changed.text.includes('below = Text("After")'), changed.remaining]
        : [],
    ).toEqual([true, [...GONE_REMAINING]]);
  });

  test("a statement the kept board already left unreached is no reason to refuse a change to root, while one the change writes or leaves unreached is", () => {
    const root = merged(
      KEPT_BOARD,
      'root = Stack("stack", [above, keptMenu, note])\nnote = Text("A note")',
    );
    const reasonsOf = (sent: string): readonly string[] => {
      const answer = merged(KEPT_BOARD, sent);
      return answer.kind === "refused" ? answer.reasons : [];
    };
    expect([
      root.kind === "described" && root.text.includes("inMenu = Press("),
      reasonsOf('inMenu = Text("Written again")'),
      reasonsOf('above = Section("Above", "cards", [missing])'),
    ]).toEqual([
      true,
      ["inMenu is not reached from root, so it is not drawn"],
      ["missing is used but never written"],
    ]);
  });

  test("a description with no root is refused, whether never written or taken out, and so is one that would hold nothing", () => {
    expect(merged("", 'title = Title("The kitchen")').kind).toBe("refused");
    expect(merged("", "gone = null")).toEqual({
      kind: "refused",
      reasons: [
        "The description has no statements; a description starts with root = Stack(...)",
      ],
    });
    expect(merged(GARDEN, "root = null").kind).toBe("refused");
  });

  test("statements that hold no statement are refused, not taken as a change", () => {
    expect(merged(GARDEN, "this is no statement")).toEqual({
      kind: "refused",
      reasons: [
        "statements holds no statement: write one per line as name = Part(...), and name = null to take one out",
      ],
    });
  });

  test("a description longer than a garden keeps is refused, with the length it would have", () => {
    const kept = `root = Stack("stack", [note])\nnote = Text("${"a".repeat(DESCRIPTION_CHARS - 60)}")`;
    const sent = `root = Stack("stack", [note, more])\nmore = Text("${"b".repeat(80)}")`;
    const text = `root = Stack("stack", [note, more])\nnote = Text("${"a".repeat(DESCRIPTION_CHARS - 60)}")\nmore = Text("${"b".repeat(80)}")`;
    expect(merged(kept, sent)).toEqual({
      kind: "refused",
      reasons: [
        `the description would hold ${text.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: say it in fewer or shorter statements`,
      ],
    });
  });

  test("statements longer than a garden keeps are refused before they are read, with their length", () => {
    const sent = `note = Text("${"a".repeat(20 * DESCRIPTION_CHARS)}`;
    expect(merged("", sent)).toEqual({
      kind: "refused",
      reasons: [
        `the statements sent hold ${sent.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: say it in fewer or shorter statements`,
      ],
    });
  });
});

test("a description that draws the same region's Page twice is refused at write, in words that name the region", () => {
  const twice = merged(
    "",
    'root = Stack("stack", [page, Stack("row", [page])])\npage = Page("canvas")',
  );
  expect(twice).toEqual({
    kind: "refused",
    reasons: [
      'the region "canvas" is drawn by Page more than once: draw each region\'s Page once',
    ],
  });
  expect(
    merged("", 'root = Stack("stack", [Page("canvas"), Page("plan")])').kind,
  ).toBe("described");
});

test("a garden's description that names Archived or Reports is refused at write, in words that say the part belongs to Tend's own screens", () => {
  expect(
    ["Archived", "Reports"].map((part) =>
      merged("", `root = Stack("stack", [${part}("Ours")])`),
    ),
  ).toEqual(
    ["Archived", "Reports"].map((part) => ({
      kind: "refused",
      reasons: [
        `In root, ${part} belongs to Tend's own screens, so a garden's description cannot name it`,
      ],
    })),
  );
});

test("a garden's description that names Settings is refused at write as a part the kit does not have", () => {
  const written = merged("", 'root = Stack("stack", [Settings("Ours")])');
  expect(
    written.kind === "refused"
      ? written.reasons.map((reason) =>
          reason.startsWith('In root, Settings Unknown component "Settings"'),
        )
      : written,
  ).toEqual([true]);
});

test("the refusal of such a description is one sentence that says nothing was kept, and a stored description drawn without the part still says the part is left out", () => {
  const written = merged("", 'root = Stack("stack", [Archived("Ours")])');
  expect([
    describedAnswer(written),
    said('root = Stack("stack", [Archived("Ours")])'),
  ]).toEqual([
    {
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "The description was refused, so nothing was kept and your garden still shows what it did: In root, Archived belongs to Tend's own screens, so a garden's description cannot name it.",
      },
    },
    [
      "In root, Archived belongs to Tend's own screens, so a garden's description cannot name it and it is left out",
    ],
  ]);
});

describe("repairing an old description in steps", () => {
  const old = 'plan = Graph("The plan", [["a", "Cut", "", "", ""]], [])';
  const text = [
    'root = Stack("stack", [title, plan])',
    'title = Title("Before")',
    old,
  ].join("\n");

  test("keeps the untouched part and names what still needs repair", () => {
    const changed = merged(text, 'title = Title("After")');
    expect(changed.kind).toBe("described");
    if (changed.kind !== "described") return;
    expect(changed.text).toContain(old);
    expect(changed.text).toContain('"After"');
    expect(describedAnswer(changed)).toMatchObject({
      done: { remaining: refusedIn(text) },
    });
    const fixed = merged(
      changed.text,
      'plan = Graph("The plan", [["a", "Cut", "", "", "", ""]], [])',
    );
    expect(fixed.kind).toBe("described");
    expect(JSON.stringify(describedAnswer(fixed))).not.toContain("remaining");
  });

  test("no old problem can hide an invalid replacement, a new error, a repeated broken part or a repeated page", () => {
    const writes = [
      old.replace("The plan", "A new plan"),
      'title = NoSuchPart("new")',
      'root = Stack("stack", [title, plan, plan])',
      'root = Stack("stack", [title, plan, Page("canvas"), Page("canvas")])',
      'root = Stack("stack", [title, plan, missing])',
      "root = null",
    ];
    for (const sent of writes) expect(merged(text, sent).kind).toBe("refused");
  });
});

test("an edit cannot multiply one invalid row through a helper or draw another copy of a part the parser omitted", () => {
  const row = '["a", "Cut", "", "", ""]';
  const board = [
    'root = Stack("stack", [plan])',
    'plan = Graph("Plan", nodes, [])',
    `nodes = [${row}]`,
  ].join("\n");
  expect(merged(board, `nodes = [${row}, ${row}]`).kind).toBe("refused");
  for (const part of ['Gone("old")', "Text(1)"]) {
    const kept = `root = Stack("stack", [plan])\nplan = ${part}`;
    expect(merged(kept, 'root = Stack("stack", [plan, plan])').kind).toBe(
      "refused",
    );
  }
});
