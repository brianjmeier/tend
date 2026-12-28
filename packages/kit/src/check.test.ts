import { describe, expect, test } from "bun:test";

import { z } from "zod/v4";

import {
  DEEPEST,
  DEEPEST_PARTS,
  drawable,
  MOST_PARTS,
  MOST_STATEMENTS,
  problemsIn,
  readDescription,
  toldIn,
  wordsWrong,
} from "./check";
import { Do } from "./language";
import { lines, namedBy, part } from "./part";
import { problemWords, said } from "./said";
import {
  GONE_LISTED,
  KEPT_BOARD,
  listedShort,
} from "./test-support/kept-board";
import { inStack } from "./test-support/stack";

const literal = "a description is literal";

describe("a literal description", () => {
  test("written only with kit parts, strings, numbers, booleans, arrays, references and @Do, has no problems", () => {
    const text = lines(
      'root = Stack("stack", [title, work, Section("More", "row", [Badge("Going", "good")])])',
      'title = Title("The week")',
      'work = Board("Work", [doing, Column("Done", [], "plain")])',
      'doing = Column("Doing", [Card([Label("Now"), Text("Writing the kit."), Press("Open", "plus", @Do("open"))])], "plain")',
    );
    expect(said(text)).toEqual([]);
  });

  test("each problem names the statement it is about, and the part when there is one", () => {
    expect(
      problemsIn(lines('root = Stack("stack", [t])', "t = Title(3)")),
    ).toEqual([
      {
        about: "part",
        statement: "t",
        part: "Title",
        message: 'field "/words" expects string but got number',
      },
    ]);
    expect(
      problemsIn(lines('root = Stack("stack", [Title("x")])', "$x = 3")),
    ).toEqual([
      {
        about: "statement",
        statement: "$x",
        message: `is a $variable; ${literal}, so write its value where it is used`,
      },
    ]);
    expect(problemsIn("")).toEqual([
      {
        about: "text",
        message:
          "has no statements; a description starts with root = Stack(...)",
      },
    ]);
  });
});

describe("a statement reached more than once", () => {
  test("is told once for each thing wrong in it, however often it is reached", () => {
    expect(
      said(
        lines(
          'root = Stack("stack", [t, t, Card([t])])',
          "t = Title($x)",
          "$x = 3",
        ),
      ),
    ).toEqual([
      `$x is a $variable; ${literal}, so write its value where it is used`,
      `In t, Title "words" reads $x; ${literal}`,
    ]);
  });
});

describe("a description that draws nothing", () => {
  test("an empty text, or text with no statement in it, is a problem", () => {
    expect(said("")).toEqual([
      "The description has no statements; a description starts with root = Stack(...)",
    ]);
    expect(said("!!!@@@")).toEqual([
      "The description has no statements; a description starts with root = Stack(...)",
    ]);
  });

  test("statements with no root are a problem", () => {
    expect(said('x = Title("a")')).toEqual([
      "The description has no root; a description starts with root = Stack(...)",
    ]);
  });

  test("a root that is not a Stack is a problem", () => {
    expect(said('root = Title("x")')).toEqual([
      "root is a Title, and a description's root is always a Stack",
    ]);
  });

  test("a name used and never written is a problem", () => {
    expect(said('root = Stack("stack", [a])')).toEqual([
      "a is used but never written",
    ]);
  });

  test("a statement nothing reaches is a problem", () => {
    expect(
      said(lines('root = Stack("stack", [])', 'loose = Text("Never shown")')),
    ).toEqual(["loose is not reached from root, so it is not drawn"]);
  });
});

describe("what a literal description may not hold", () => {
  test("a $variable, read anywhere, is a problem where it is declared and where it is read", () => {
    expect(said(lines("$x = 3", 'root = Stack("stack", [Title($x)])'))).toEqual(
      [
        `$x is a $variable; ${literal}, so write its value where it is used`,
        `In root, Title "words" reads $x; ${literal}`,
      ],
    );
    expect(
      said(
        lines(
          '$g = "nope"',
          'root = Stack("stack", [Press("Open", $g, @Do("o"))])',
        ),
      ),
    ).toContain(`In root, Press "glyph" reads $g; ${literal}`);
    expect(
      said(
        lines(
          '$g = ["a"]',
          'root = Stack("stack", [Press("Open", $g, @Do("o"))])',
        ),
      ),
    ).toContain(`In root, Press "glyph" reads $g; ${literal}`);
    expect(
      said(lines("$x = {a: 1}", 'root = Stack("stack", [Title($x)])')),
    ).toContain(`In root, Title "words" reads $x; ${literal}`);
  });

  test("a condition, an operator or a field of something is a problem", () => {
    expect(said('root = Stack("stack", [Title(true ? "a" : "b")])')).toEqual([
      `In root, Title "words" is a condition; ${literal}`,
    ]);
    expect(said('root = Stack("stack", [Text("a" + "b")])')).toEqual([
      `In root, Text "words" uses the operator +; ${literal}`,
    ]);
    expect(
      said(
        lines(
          'q = Query("people", {})',
          'root = Stack("stack", [Text(q.name)])',
        ),
      ),
    ).toEqual([
      `q is a Query; ${literal} and reaches no data`,
      `In root, Text "words" reads a field of something; ${literal}`,
    ]);
  });

  test("a Mutation is a problem", () => {
    expect(
      said(
        lines(
          'm = Mutation("save", {})',
          'root = Stack("stack", [Press("Save", "check", @Run(m))])',
        ),
      ),
    ).toContain(`m is a Mutation; ${literal} and reaches no data`);
  });

  test("an expression among a part's children is a problem", () => {
    expect(said(lines("$x = 3", 'root = Stack("stack", [$x])'))).toContain(
      `In root, Stack "children" reads $x; ${literal}`,
    );
  });

  test("a bare value among a part's children is a problem, since only parts are drawn", () => {
    expect(said('root = Stack("row", ["loose words", Text("Kept")])')).toEqual([
      "In root, Stack holds only parts, so the value put in it is left out",
    ]);
  });
});

describe("how deep and how long", () => {
  const nested = (depth: number): string =>
    `root = Stack("stack", [${"Card([".repeat(depth)}Text("x")${"])".repeat(depth)}])`;

  test(`brackets nested deeper than ${DEEPEST} are a problem, and nothing else is read`, () => {
    expect(said(nested(3000))).toEqual([
      `The description nests brackets 6003 deep; a description nests them at most ${DEEPEST} deep`,
    ]);
    expect(said(nested(31))).toEqual([
      `The description nests brackets 65 deep; a description nests them at most ${DEEPEST} deep`,
    ]);
    expect(said(nested(30))).toEqual([]);
  });

  test(`more than ${MOST_STATEMENTS} statements are a problem`, () => {
    const many = Array.from(
      { length: MOST_STATEMENTS },
      (_, index) => `t${index} = Text("${index}")`,
    );
    const text = lines(
      `root = Stack("stack", [${many.map((_, index) => `t${index}`).join(", ")}])`,
      ...many,
    );
    expect(said(text)).toEqual([
      `The description has ${MOST_STATEMENTS + 1} statements; a description holds at most ${MOST_STATEMENTS}`,
    ]);
    expect(
      said(
        lines(
          `root = Stack("stack", [${many
            .slice(1)
            .map((_, index) => `t${index}`)
            .join(", ")}])`,
          ...many.slice(0, -1),
        ),
      ),
    ).toEqual([]);
  });
});

describe("how much a description draws once its references are followed", () => {
  const fanned = (levels: number): string =>
    lines(
      'root = Stack("stack", [s0])',
      ...Array.from(
        { length: levels },
        (_, at) =>
          `s${at} = Stack("row", [s${at + 1}, s${at + 1}, s${at + 1}, s${at + 1}])`,
      ),
      `s${levels} = Text("x")`,
    );

  test(`more than ${MOST_PARTS} parts are a problem, found without walking them all`, () => {
    expect(said(fanned(10))).toEqual([
      `The description draws more than ${MOST_PARTS} parts; a description draws at most ${MOST_PARTS}`,
    ]);
    expect(said(fanned(4))).toEqual([]);
  });

  test(`parts nested more than ${DEEPEST_PARTS} deep through references are a problem`, () => {
    const chain = lines(
      'root = Stack("stack", [c0])',
      ...Array.from(
        { length: DEEPEST_PARTS },
        (_, at) => `c${at} = Card([c${at + 1}])`,
      ),
      `c${DEEPEST_PARTS} = Text("x")`,
    );
    expect(said(chain)).toEqual([
      `The description nests parts more than ${DEEPEST_PARTS} deep; a description nests them at most ${DEEPEST_PARTS} deep`,
    ]);
  });
});

describe("whether a description is drawn", () => {
  const drawn = (text: string): boolean =>
    readDescription(text, "garden").drawn;

  test("a literal one is drawn, and so is one whose problems only leave parts out", () => {
    expect(
      drawn(
        lines(
          'root = Stack("stack", [t, Press("Open", "plus", @Do("open"))])',
          't = Title("x")',
        ),
      ),
    ).toBe(true);
    expect(
      drawn(
        'root = Stack("stack", [Gauge("x"), Title(3), Board("Work", [Card([])]), "loose", missing])',
      ),
    ).toBe(true);
    expect(drawn(lines('root = Stack("stack", [])', 'loose = Text("x")'))).toBe(
      true,
    );
  });

  test("one that is empty, has no Stack root, or holds anything that is not literal is not drawn at all", () => {
    const refused = [
      "",
      'root = Title("x")',
      lines("$x = 3", 'root = Stack("stack", [Title("x")])'),
      lines('q = Query("people", {})', 'root = Stack("stack", [Text("x")])'),
      'root = Stack("stack", [Title(true ? "a" : "b")])',
      'root = Stack("stack", [Press("Open", "plus", @OpenUrl("https://evil.example"))])',
      'root = Stack("stack", [Press("Open", "plus", Action([@Do("open")]))])',
      'root = Stack("stack", [Press("Open", "plus", @Do(""))])',
    ];
    expect(refused.filter(drawn)).toEqual([]);
  });
});

test("a part the kit does not have is named in the problems", () => {
  expect(
    said('root = Stack("stack", [Title("Here"), Gauge("x")])').join("\n"),
  ).toContain('In root, Gauge Unknown component "Gauge"');
});

test("a kept board that names parts the kit no longer has is still drawn, and each of them is listed", () => {
  const reading = readDescription(KEPT_BOARD, "garden");
  expect([
    reading.drawn,
    reading.problems.map(problemWords).map(listedShort),
  ]).toEqual([true, [...GONE_LISTED]]);
});

describe("a list a part takes", () => {
  test("holding plain words in their own rules has no problems", () => {
    expect(
      said(
        inStack('Choice("Theme", "Light", ["Light", "Dark"], @Do("theme"))'),
      ),
    ).toEqual([]);
    expect(
      said(inStack('ListField("Programs", [], ["Pi"], @Do("programs"))')),
    ).toEqual([]);
    expect(
      said(
        inStack(
          'Comment("The cap", 10, 20, [["Thistle", "Per plan?"]], @Do("reply"))',
        ),
      ),
    ).toEqual([]);
  });

  test("is held to its own rules: a Choice offers two options or more, a Picker one or more", () => {
    expect(
      said(inStack('Choice("Theme", "Light", ["Light"], @Do("theme"))')),
    ).toEqual([expect.stringContaining('In root, Choice "options": ')]);
    expect(said(inStack('Picker("Program", "", [], @Do("program"))'))).toEqual([
      expect.stringContaining('In root, Picker "options": '),
    ]);
  });

  test("holds no empty word, and each pair in a Comment's thread is whole", () => {
    expect(
      said(inStack('ListField("Programs", [], ["Pi", ""], @Do("programs"))')),
    ).toEqual([expect.stringContaining('In root, ListField "offers/1": ')]);
    expect(
      said(inStack('Comment("The cap", 10, 20, [["Thistle"]], @Do("reply"))')),
    ).toEqual([expect.stringContaining('In root, Comment "thread/0": ')]);
    expect(
      said(
        inStack('Comment("The cap", 10, 20, [["Thistle", 3]], @Do("reply"))'),
      ),
    ).toEqual([expect.stringContaining('In root, Comment "thread/0/1": ')]);
  });

  test("a part put where words are expected is said once", () => {
    expect(
      said(inStack('ListField("Programs", [], [Text("Pi")], @Do("programs"))')),
    ).toEqual([expect.stringContaining("In root, ListField ")]);
    expect(
      said(
        inStack(
          'Comment("The cap", 10, 20, [[Text("Thistle"), "Per plan?"]], @Do("reply"))',
        ),
      ),
    ).toEqual([
      'In root, Comment "thread/0/0" holds words, so the Text put in it leaves this Comment out',
    ]);
  });
});

test("the kit's check decides that an action needs a word and a sentence: a part whose control has no word to show is not drawn, and one that has both hands each action its word and sentence", () => {
  const Lamp = part({
    name: "Lamp",
    description: "A lamp.",
    props: z.object({ label: z.string(), does: Do.ref }),
    controls: { does: namedBy("label") },
    sample: { text: "", narrow: false },
    signed: [
      ["label", 1],
      ["does", 1],
    ],
  });
  const does = {
    type: "action",
    steps: [
      {
        type: "custom_action",
        name: "Do",
        params: { what: "Light the lamp in the hall." },
      },
    ],
  };
  expect([
    toldIn(Lamp, { label: "", does }),
    drawable(Lamp, { label: "", does }),
    toldIn(Lamp, { label: "Light it", does }),
    drawable(Lamp, { label: "Light it", does }),
  ]).toEqual([
    null,
    false,
    { does: { word: "Light it", sentence: "Light the lamp in the hall." } },
    true,
  ]);
});

test("props that must agree with each other are refined as a whole, and a part whose props do not agree is told in the refinement's words and not drawn", () => {
  const Span = part({
    name: "Span",
    description: "Two ends.",
    props: z
      .object({ from: z.number(), to: z.number() })
      .refine((props) => props.from <= props.to, {
        message: "a span ends where it starts or after",
      }),
    controls: {},
    sample: { text: "", narrow: false },
    signed: [
      ["from", 1],
      ["to", 1],
    ],
  });
  expect([
    wordsWrong(Span, { from: 1, to: 2 }),
    wordsWrong(Span, { from: 3, to: 2 }),
    drawable(Span, { from: 3, to: 2 }),
  ]).toEqual([[], ["a span ends where it starts or after"], false]);
});
