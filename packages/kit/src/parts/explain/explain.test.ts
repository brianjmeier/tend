import { describe, expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { WORD_CHARS } from "../../given";
import {
  CONTEXT_SENTENCES,
  CONTEXT_WORDS,
  EXPLAIN_ROWS,
  EXPLAIN_WORDS,
  FINDING_WORDS,
  LINE_WORDS,
  QUESTION_WORDS,
  UNSPACED_CHARS_PER_WORD,
  WHO_WORDS,
} from "./explain";

const words = (count: number): string =>
  Array.from({ length: count }, (_, at) => `w${at}`).join(" ");

type Fields = {
  readonly finding: string;
  readonly questions: string;
  readonly context: string;
  readonly uses: string;
  readonly change: string;
  readonly open: string;
  readonly risks: string;
  readonly untested: string;
};

const NONE: Fields = {
  finding: '["Rows in Moss hang by their number.", "tested"]',
  questions: "[]",
  context: "[]",
  uses: "[]",
  change: "[]",
  open: "[]",
  risks: "[]",
  untested: "[]",
};

const FULL: Fields = {
  finding:
    '["Nets in Orchard are now ordered before they are hung, so a row never hangs out of turn.", "tested"]',
  questions:
    '[["Does Fern see the change?", "Only in the order of her rows, nothing else moves.", "read in code"]]',
  context:
    '[["Orchard hung nets in the order they arrived.", "read in code"], ["Two crews saw rows out of turn last week.", "assumed"]]',
  uses: '[["A crew reads the rows top to bottom and hangs them in that order.", "tested"]]',
  change:
    '[["Rows hung as they arrived.", "Rows hung by their number.", "tested"]]',
  open: '["Whether the phone list follows the same order."]',
  risks:
    '[["A crew on an old app", "Rows show in the old order until it updates.", "unseen", "assumed"]]',
  untested: '["A garden of more than forty rows."]',
};

const explain = (fields: Fields): string =>
  inStack(
    `Explain(${[fields.finding, fields.questions, fields.context, fields.uses, fields.change, fields.open, fields.risks, fields.untested].join(", ")})`,
  );

const marked = (said: string): string => JSON.stringify([said, "tested"]);

describe("an Explain", () => {
  test("takes every field in its order, each claim carrying how it is known", () => {
    expect(said(explain(FULL))).toEqual([]);
  });

  test("takes only some fields, the rest written []", () => {
    expect(
      said(explain({ ...NONE, finding: FULL.finding, open: FULL.open })),
    ).toEqual([]);
  });

  test("takes a finding alone, and refuses an Explain with no finding, since the finding is always given", () => {
    expect(said(explain(NONE))).toEqual([]);
    expect(said(explain({ ...NONE, finding: "[]", uses: FULL.uses }))).toEqual([
      'In root, Explain "finding": the finding is one sentence and is always given, written ["one sentence of what you found", "tested"]',
    ]);
  });

  test(`refuses a finding of more than one sentence or more than ${FINDING_WORDS} words, saying what was given`, () => {
    expect(
      said(
        explain({ ...NONE, finding: marked(`${words(FINDING_WORDS - 1)}.`) }),
      ),
    ).toEqual([]);
    expect(
      said(
        explain({
          ...NONE,
          finding: marked("Nets are ordered. Rows hang in turn."),
        }),
      ),
    ).toEqual([
      'In root, Explain "finding": the finding is one sentence, and "Nets are ordered. Rows hang in turn." holds 2: say the rest in context or in the rows',
    ]);
    expect(
      said(explain({ ...NONE, finding: marked(words(FINDING_WORDS + 2)) })),
    ).toEqual([
      `In root, Explain "finding": the finding is at most ${FINDING_WORDS} words, and "${words(FINDING_WORDS + 2)}" holds ${FINDING_WORDS + 2}`,
    ]);
  });

  test(`refuses a fourth sentence of context, and a sentence of context past ${CONTEXT_WORDS} words`, () => {
    const sentences = (count: number): string =>
      JSON.stringify(
        Array.from({ length: count }, (_, at) => [
          `Orchard grew row ${at}.`,
          "read in code",
        ]),
      );
    expect(
      said(explain({ ...NONE, context: sentences(CONTEXT_SENTENCES) })),
    ).toEqual([]);
    expect(
      said(explain({ ...NONE, context: sentences(CONTEXT_SENTENCES + 1) })),
    ).toEqual([
      `In root, Explain "context": context is at most ${CONTEXT_SENTENCES} sentences, and this one holds ${CONTEXT_SENTENCES + 1}: keep the ${CONTEXT_SENTENCES} the person needs`,
    ]);
    expect(
      said(
        explain({
          ...NONE,
          context: JSON.stringify([[words(CONTEXT_WORDS + 1), "assumed"]]),
        }),
      ),
    ).toEqual([
      `In root, Explain "context": sentence 1 of context is at most ${CONTEXT_WORDS} words, and "${words(CONTEXT_WORDS + 1)}" holds ${CONTEXT_WORDS + 1}`,
    ]);
  });

  test(`refuses a row that is a paragraph: more than one sentence, or more than ${LINE_WORDS} words`, () => {
    expect(
      said(
        explain({
          ...NONE,
          uses: JSON.stringify([[words(LINE_WORDS), "tested"]]),
        }),
      ),
    ).toEqual([]);
    expect(
      said(
        explain({
          ...NONE,
          uses: JSON.stringify([
            [
              "A crew reads the rows. Then it hangs them. Then it goes home.",
              "tested",
            ],
          ]),
        }),
      ),
    ).toEqual([
      'In root, Explain "uses": row 1 of uses is one sentence, and "A crew reads the rows. Then it hangs them. Then it goes home." holds 3: a row is a line, never a paragraph',
    ]);
    expect(
      said(
        explain({
          ...NONE,
          open: JSON.stringify(["Fine.", words(LINE_WORDS + 4)]),
        }),
      ),
    ).toEqual([
      `In root, Explain "open": row 2 of open is at most ${LINE_WORDS} words, and "${words(LINE_WORDS + 4)}" holds ${LINE_WORDS + 4}`,
    ]);
  });

  test(`refuses more than ${EXPLAIN_ROWS} rows in a field`, () => {
    const rows = (count: number): string =>
      JSON.stringify(
        Array.from({ length: count }, (_, at) => `Row ${at} is open.`),
      );
    expect(said(explain({ ...NONE, untested: rows(EXPLAIN_ROWS) }))).toEqual(
      [],
    );
    expect(
      said(explain({ ...NONE, untested: rows(EXPLAIN_ROWS + 2) })),
    ).toEqual([
      `In root, Explain "untested": untested holds at most ${EXPLAIN_ROWS} rows, and this one holds ${EXPLAIN_ROWS + 2}: keep the ones the person needs`,
    ]);
  });

  test("refuses a claim without one of the three marks, naming them", () => {
    expect(
      said(explain({ ...NONE, finding: '["Nets are ordered.", "checked"]' })),
    ).toEqual([
      'In root, Explain "finding": the finding is marked "checked", and a claim is marked "read in code", "tested" or "assumed": say how you know it',
    ]);
    expect(
      said(explain({ ...NONE, uses: '[["A crew hangs rows in order."]]' })),
    ).toEqual([
      'In root, Explain "uses": row 1 of uses is written ["one line", "how you know it"], how you know it being "read in code", "tested" or "assumed", and this one is ["A crew hangs rows in order."]',
    ]);
  });

  test("refuses a row written bare, outside its own brackets, saying how one row alone is written", () => {
    expect(
      said(
        explain({ ...NONE, uses: '["A crew hangs rows in order.", "tested"]' }),
      ),
    ).toEqual([
      'In root, Explain "uses": row 1 of uses is "A crew hangs rows in order.", words alone: every row is a list in its own brackets, so one row alone is written [["one line", "how you know it"]]',
      'In root, Explain "uses": row 2 of uses is "tested", words alone: every row is a list in its own brackets, so one row alone is written [["one line", "how you know it"]]',
    ]);
  });

  test(`a question is at most ${QUESTION_WORDS} words, a risk's who at most ${WHO_WORDS}, and a risk says seen or unseen`, () => {
    expect(
      said(
        explain({
          ...NONE,
          questions: JSON.stringify([
            [words(QUESTION_WORDS + 1), "Yes.", "tested"],
          ]),
        }),
      ),
    ).toEqual([
      `In root, Explain "questions": question 1 is at most ${QUESTION_WORDS} words, and "${words(QUESTION_WORDS + 1)}" holds ${QUESTION_WORDS + 1}`,
    ]);
    expect(
      said(
        explain({
          ...NONE,
          risks: JSON.stringify([
            [words(WHO_WORDS + 1), "Rows hang late.", "seen", "assumed"],
          ]),
        }),
      ),
    ).toEqual([
      `In root, Explain "risks": who meets risk 1 is at most ${WHO_WORDS} words, and "${words(WHO_WORDS + 1)}" holds ${WHO_WORDS + 1}`,
    ]);
    expect(
      said(
        explain({
          ...NONE,
          risks: '[["A crew", "Rows hang late.", "maybe", "assumed"]]',
        }),
      ),
    ).toEqual([
      'In root, Explain "risks": whether risk 1 would be seen is "seen" or "unseen", and this one is "maybe"',
    ]);
  });

  test(`refuses a word past ${WORD_CHARS} characters, since a phone cannot break it`, () => {
    const long = "w".repeat(WORD_CHARS + 1);
    expect(
      said(
        explain({
          ...NONE,
          uses: JSON.stringify([[`Ship ${long} now.`, "tested"]]),
        }),
      ),
    ).toEqual([
      `In root, Explain "uses": a word is at most ${WORD_CHARS} characters, and row 1 of uses has one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
  });

  test("names every fault at once, field by field, so one try mends them all", () => {
    expect(
      said(
        explain({
          ...FULL,
          finding: marked("Nets are ordered. Rows hang in turn."),
          context: JSON.stringify([
            ["One.", "tested"],
            ["Two.", "tested"],
            ["Three.", "tested"],
            ["Four.", "tested"],
          ]),
          uses: '[["It is ready. The list reads it.", "tested"]]',
        }),
      ),
    ).toEqual([
      'In root, Explain "finding": the finding is one sentence, and "Nets are ordered. Rows hang in turn." holds 2: say the rest in context or in the rows',
      `In root, Explain "context": context is at most ${CONTEXT_SENTENCES} sentences, and this one holds 4: keep the ${CONTEXT_SENTENCES} the person needs`,
      'In root, Explain "uses": row 1 of uses is one sentence, and "It is ready. The list reads it." holds 2: a row is a line, never a paragraph',
    ]);
  });

  test("a sentence ends at a stop followed by a space, whatever letter comes next, and at a stop of a script written without spaces", () => {
    const finding = (said: string) =>
      explain({ ...NONE, finding: marked(said) });
    expect(
      said(
        finding("Rows hang by number. then Fern sees it. and crews follow."),
      ),
    ).toEqual([
      'In root, Explain "finding": the finding is one sentence, and "Rows hang by number. then Fern sees it. and crews follow." holds 3: say the rest in context or in the rows',
    ]);
    expect(said(finding("Rows hang! then they stop? yes."))).toEqual([
      'In root, Explain "finding": the finding is one sentence, and "Rows hang! then they stop? yes." holds 3: say the rest in context or in the rows',
    ]);
    expect(
      said(finding("列は番号順に掛けます。乗組員は上から掛けます。")),
    ).toEqual([
      'In root, Explain "finding": the finding is one sentence, and "列は番号順に掛けます。乗組員は上から掛けます。" holds 2: say the rest in context or in the rows',
    ]);
  });

  test("a stop inside a number, a version, a path or a file name, or after e.g., i.e., etc., vs., Dr., Mr. or Ms., ends no sentence; semicolons and colons are words, bounded by the word cap", () => {
    const one = [
      "Dr. Fern hangs rows by number.",
      "Small gardens, e.g. Moss, hang rows by number.",
      "Tend 0.1.6 reads nets.ts in v1.2 now.",
      "Rows hang by number.Then Fern sees it.",
      "Rows hang by number; Fern sees it: nothing else moves.",
      "Mr. Reed and Ms. Fern hang rows, i.e. crews, etc. in turn.",
    ];
    expect(
      one.flatMap((said_) =>
        said(explain({ ...NONE, finding: marked(said_) })),
      ),
    ).toEqual([]);
  });

  test(`a line in a script written without spaces is capped by characters, ${UNSPACED_CHARS_PER_WORD} for each word of its cap, said so in words a Tendy can act on`, () => {
    const cap = LINE_WORDS * UNSPACED_CHARS_PER_WORD;
    expect(
      said(explain({ ...NONE, open: JSON.stringify(["列".repeat(cap)]) })),
    ).toEqual([]);
    expect(
      said(explain({ ...NONE, open: JSON.stringify(["列".repeat(cap + 1)]) })),
    ).toEqual([
      `In root, Explain "open": row 1 of open is at most ${cap} characters in a script written without spaces, and it holds ${cap + 1}: say it in fewer`,
    ]);
  });

  test("refuses a line break in any field, naming the field, so no list rides in on one", () => {
    expect(
      said(
        explain({
          ...NONE,
          finding: marked("Rows change\n- one\n- two"),
          open: JSON.stringify(["One\rtwo"]),
        }),
      ),
    ).toEqual([
      'In root, Explain "finding": the finding is one line, and it holds a line break: write each thing as its own row',
      'In root, Explain "open": row 1 of open is one line, and it holds a line break: write each thing as its own row',
    ]);
  });

  test("an empty finding is told to be written, and an empty row to be written or left out", () => {
    expect(
      said(
        explain({
          ...NONE,
          finding: marked("   "),
          open: JSON.stringify([" "]),
        }),
      ),
    ).toEqual([
      'In root, Explain "finding": the finding is empty: write the one sentence of what you found',
      'In root, Explain "open": row 1 of open is empty: write it, or leave the whole row out',
    ]);
  });

  test("refuses the same words said twice, in one field or across fields, naming both places", () => {
    expect(
      said(
        explain({
          ...NONE,
          context: '[["Rows hang by number.", "tested"]]',
          uses: '[["Rows hang by number.", "tested"]]',
        }),
      ),
    ).toEqual([
      'In root, Explain "Rows hang by number." is said in sentence 1 of context and in row 1 of uses: say each thing once',
    ]);
  });

  test(`refuses an Explain of more than ${EXPLAIN_WORDS} words in all, though each field is within its own limits`, () => {
    const row = (at: number) => [`${words(LINE_WORDS - 1)} r${at}.`, "tested"];
    const many = JSON.stringify(
      Array.from({ length: EXPLAIN_ROWS }, (_, at) => row(at)),
    );
    const total = said(
      explain({
        ...NONE,
        uses: many,
        change: JSON.stringify(
          Array.from({ length: EXPLAIN_ROWS }, (_, at) => [
            `${words(LINE_WORDS - 1)} b${at}.`,
            `${words(LINE_WORDS - 1)} a${at}.`,
            "tested",
          ]),
        ),
      }),
    );
    expect(total.length).toBe(1);
    expect(
      total[0]!.startsWith(
        `In root, Explain holds at most ${EXPLAIN_WORDS} words in all, and this one holds `,
      ),
    ).toBe(true);
    expect(total[0]!.endsWith(": keep what the person needs to decide")).toBe(
      true,
    );
  });
});

describe("a field written as words alone, where a list is asked", () => {
  test("is refused in words a Tendy can act on, the same way for an Explain, a Table and a Graph", () => {
    expect(said(explain({ ...NONE, finding: '"Rows hang."' }))).toEqual([
      'In root, Explain "finding": is words alone, "Rows hang.", and is written as a list in brackets, as ["one sentence of what you found", "tested"]',
    ]);
    expect(
      said(inStack('Table("Tickets", "Ticket", [["KIT-1"]], false)')),
    ).toEqual([
      'In root, Table "columns": is words alone, "Ticket", and is written as a list in brackets, as ["Ticket", "What happens"]',
    ]);
    expect(said(inStack('Graph("Work", "cut", [])'))).toEqual([
      'In root, Graph "nodes": is words alone, "cut", and is written as a list in brackets, as [["cut", "Cut the branch", "", "", "", ""]]',
    ]);
  });
});
