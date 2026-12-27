import { describe, expect, test } from "bun:test";

import {
  appliedTo,
  dataLine,
  lineBetween,
  textsOf,
  type Parts,
} from "./data-line";
import { decodeWith, struct, text, whole } from "./decode";

type Jar = { readonly name: string; readonly jars: number };

type Shelf = {
  readonly jams: readonly Jar[];
  readonly labels: readonly string[];
};

const PARTS: Parts<Shelf> = {
  jams: struct<Jar>({ name: text, jars: whole }),
  labels: text,
};

const jar = (name: string, jars: number): Jar => ({ name, jars });

const SHELF: Shelf = {
  jams: [jar("plum", 2), jar("fig", 1), jar("quince", 4)],
  labels: ["top", "middle"],
};

type Applied = ReturnType<typeof appliedTo<Shelf>>;

const read = (held: Shelf | null, line: string): Applied => {
  const decoded = decodeWith(dataLine, JSON.parse(line));
  if (decoded.kind === "refused") throw new Error(decoded.why);
  return appliedTo(held, decoded.value, PARTS);
};

const documentOf = (applied: Applied): Shelf => {
  if (applied.kind === "refused") throw new Error(applied.why);
  return applied.document;
};

const after = (
  before: Shelf,
  now: Shelf,
): { readonly line: string; readonly document: Shelf } => {
  const line = lineBetween(textsOf(before), textsOf(now), 1);
  return { line, document: documentOf(read(before, line)) };
};

const refusalOf = (held: Shelf | null, line: unknown): string => {
  const applied = read(held, JSON.stringify(line));
  return applied.kind === "refused" ? applied.why : "applied";
};

describe("a line of the data stream, written and read back", () => {
  test("the first line is the whole document", () => {
    const line = lineBetween(null, textsOf(SHELF), 0);
    expect(JSON.parse(line)).toEqual({
      kind: "whole",
      sequence: 0,
      data: SHELF,
    });
    expect(documentOf(read(null, line))).toEqual(SHELF);
  });

  const edits: readonly (readonly [string, Shelf])[] = [
    [
      "one item changed",
      { ...SHELF, jams: [jar("plum", 2), jar("fig", 3), jar("quince", 4)] },
    ],
    ["an item appended", { ...SHELF, jams: [...SHELF.jams, jar("damson", 1)] }],
    [
      "an item removed from the end",
      { ...SHELF, jams: SHELF.jams.slice(0, 2) },
    ],
    ["an item removed from the front", { ...SHELF, jams: SHELF.jams.slice(1) }],
    ["a part emptied", { ...SHELF, labels: [] }],
    ["nothing changed", SHELF],
    [
      "two parts changed at once",
      { jams: [jar("plum", 0)], labels: ["top", "middle", "bottom"] },
    ],
  ];

  test.each(edits)("%s gives back the document", (_name, now) => {
    expect(after(SHELF, now).document).toEqual(now);
  });

  test("a line that names no part gives back the very document held, and is refused with none held", () => {
    const line = lineBetween(textsOf(SHELF), textsOf(SHELF), 1);
    expect(documentOf(read(SHELF, line))).toBe(SHELF);
    expect(read(null, line)).toMatchObject({
      kind: "refused",
      cause: "malformed",
    });
  });

  test("a later line names only the items that differ, each by its index, with its part's new length", () => {
    expect(JSON.parse(after(SHELF, edits[0]![1]).line)).toEqual({
      kind: "changed",
      sequence: 1,
      parts: [
        { part: "jams", length: 3, items: [{ at: 1, item: jar("fig", 3) }] },
      ],
    });
    expect(JSON.parse(after(SHELF, edits[2]![1]).line)).toEqual({
      kind: "changed",
      sequence: 1,
      parts: [{ part: "jams", length: 2, items: [] }],
    });
  });

  test("a touch that changed nothing is a line with no parts", () => {
    expect(JSON.parse(after(SHELF, SHELF).line)).toEqual({
      kind: "changed",
      sequence: 1,
      parts: [],
    });
  });

  test("over a run of made-up edits, each line read onto the last document gives the next", () => {
    const run: readonly Shelf[] = [
      SHELF,
      { jams: [], labels: [] },
      { jams: [jar("apple", 1)], labels: ["only"] },
      { jams: [jar("pear", 1), jar("apple", 1)], labels: ["only"] },
      {
        jams: [jar("pear", 1), jar("apple", 2), jar("lime", 9), jar("kiwi", 0)],
        labels: ["a", "b", "c"],
      },
      { jams: [jar("kiwi", 0)], labels: ["c", "b", "a"] },
    ];
    const ends = run.slice(1).reduce(
      (held, now, at) => {
        const line = lineBetween(textsOf(run[at]!), textsOf(now), at + 1);
        return [...held, documentOf(read(held.at(-1)!, line))];
      },
      [documentOf(read(null, lineBetween(null, textsOf(SHELF), 0)))],
    );
    expect(ends).toEqual([...run]);
  });
});

describe("what a changed line keeps of what was held", () => {
  test("an item the line does not name is the same object, and a part it does not name is the same array", () => {
    const held = documentOf(read(null, lineBetween(null, textsOf(SHELF), 0)));
    const now = documentOf(
      read(
        held,
        lineBetween(
          textsOf(SHELF),
          textsOf({
            ...SHELF,
            jams: [jar("plum", 2), jar("fig", 9), jar("quince", 4)],
          }),
          1,
        ),
      ),
    );
    expect([
      now.jams[0] === held.jams[0],
      now.jams[2] === held.jams[2],
      now.jams[1] === held.jams[1],
      now.labels === held.labels,
    ]).toEqual([true, true, false, true]);
  });
  test("an item or list changed in place between calls is serialized again and sent in the diff", () => {
    const first = { name: "plum", jars: 2 };
    const jams = [first];
    const doc = { jams, labels: ["top"] };
    const before = textsOf(doc);
    first.jars = 5;
    jams.push({ name: "fig", jars: 1 });
    const now = textsOf(doc);
    const held = documentOf(read(null, lineBetween(null, before, 0)));
    const applied = documentOf(read(held, lineBetween(before, now, 1)));
    expect(applied.jams).toEqual([jar("plum", 5), jar("fig", 1)]);
  });
});

describe("a line that cannot be read onto what is held", () => {
  test("is refused in a sentence that says why", () => {
    const changed = (parts: unknown): unknown => ({
      kind: "changed",
      sequence: 2,
      parts,
    });
    expect(refusalOf(null, changed([]))).toBe(
      "a changed line came before any whole line, so there is nothing to change",
    );
    expect(
      refusalOf(SHELF, changed([{ part: "lids", length: 0, items: [] }])),
    ).toBe(
      "a changed line names a part, lids, that the document does not have",
    );
    expect(
      refusalOf(null, {
        kind: "whole",
        sequence: 0,
        data: { ...SHELF, lids: [] },
      }),
    ).toBe(
      "the whole line names a part, lids, that the document does not have",
    );
    expect(
      refusalOf(null, { kind: "whole", sequence: 0, data: { jams: [] } }),
    ).toBe("the whole line is missing the part labels");
    expect(
      refusalOf(
        SHELF,
        changed([
          { part: "jams", length: 3, items: [{ at: 3, item: jar("lime", 1) }] },
        ]),
      ),
    ).toBe("item 3 of jams is past its length, 3");
    expect(
      refusalOf(
        SHELF,
        changed([
          { part: "jams", length: 5, items: [{ at: 4, item: jar("lime", 1) }] },
        ]),
      ),
    ).toBe("item 3 of jams is neither held nor sent, so jams would have a gap");
    expect(
      refusalOf(
        SHELF,
        changed([
          {
            part: "jams",
            length: 3,
            items: [{ at: 0, item: { name: "plum" } }],
          },
        ]),
      ),
    ).toBe('item 0 of jams does not decode: jams[0] is missing "jars"');
    expect(
      refusalOf(null, {
        kind: "whole",
        sequence: 0,
        data: { jams: [], labels: [7] },
      }),
    ).toBe("item 0 of labels does not decode: labels[0] must be a string");
  });

  test("is refused as an unknown part only when it names a part the document does not have", () => {
    const causeOf = (held: Shelf | null, line: unknown): string => {
      const applied = read(held, JSON.stringify(line));
      return applied.kind === "refused" ? applied.cause : "applied";
    };
    expect([
      causeOf(SHELF, {
        kind: "changed",
        sequence: 2,
        parts: [{ part: "lids", length: 0, items: [] }],
      }),
      causeOf(null, {
        kind: "whole",
        sequence: 0,
        data: { ...SHELF, lids: [] },
      }),
      causeOf(null, { kind: "whole", sequence: 0, data: { jams: [] } }),
      causeOf(null, { kind: "changed", sequence: 2, parts: [] }),
      causeOf(null, {
        kind: "whole",
        sequence: 0,
        data: { jams: [], labels: [7] },
      }),
    ]).toEqual([
      "unknown-part",
      "unknown-part",
      "malformed",
      "malformed",
      "malformed",
    ]);
  });

  test("a line of neither kind does not decode", () => {
    expect(decodeWith(dataLine, { sequence: 0, data: SHELF }).kind).toBe(
      "refused",
    );
    expect(
      decodeWith(dataLine, {
        kind: "changed",
        sequence: 0,
        parts: [{ part: "jams", length: -1, items: [] }],
      }).kind,
    ).toBe("refused");
  });
});
