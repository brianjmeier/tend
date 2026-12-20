import { describe, expect, test } from "bun:test";

import { lockedBoard } from "./garden-board";
import { CORE_SOURCES, own } from "./garden-starter-boards";
import type { Catalogue, Region } from "./garden-template";
import type { ComponentId } from "./ids";
import { decodeWith } from "./decode";
import {
  listed as listedValue,
  reading,
  readingOf,
  readsOf,
  type Reading,
} from "./readings";

const named = (component: string): ComponentId => component as ComponentId;

const listed: Region = {
  id: "list",
  title: null,
  component: "bound-list",
  source: { name: "notes.kept", params: { kind: "{kind}" } },
};

const showing = (
  id: string,
  component: string,
  column: number,
  row: number,
  params: Record<string, string>,
): Region =>
  ({ id, title: null, component: named(component), params }) as Region;

const CATALOGUE: Catalogue = {
  sources: {
    ...CORE_SOURCES,
    "notes.kept": { shape: "list", params: ["kind"] },
    "notes.count": { shape: "list", params: [] },
  },
  components: {
    "notes.kind": { params: ["kind"], regions: [listed] },
    "notes.desk": {
      params: ["first"],
      regions: [
        showing("one", "notes.kind", 1, 1, { kind: "{first}" }),
        showing("two", "notes.kind", 7, 1, { kind: "done" }),
      ],
    },
  },
};

describe("what a board reads of the sources toolkits publish", () => {
  test("each binding once, through the components it shows, with what each region gave, and none of Tend's own", () => {
    const board = lockedBoard({
      id: "g",
      regions: [
        showing("todo", "notes.kind", 1, 1, { kind: "todo" }),
        showing("again", "notes.kind", 7, 1, { kind: "todo" }),
        showing("desk", "notes.desk", 1, 2, { first: "later" }),
        {
          id: "count",
          title: null,
          component: "bound-list",
          source: own("notes.count"),
        },
        {
          id: "asks",
          title: null,
          component: "needs-you",
          source: own("garden.asks"),
        },
      ],
    });
    expect(readsOf(board, CATALOGUE)).toEqual([
      { name: "notes.kept", params: { kind: "todo" } },
      { name: "notes.kept", params: { kind: "later" } },
      { name: "notes.kept", params: { kind: "done" } },
      own("notes.count"),
    ]);
  });

  test("a region in trouble reads nothing", () => {
    const board = lockedBoard({
      id: "g",
      regions: [
        showing("todo", "notes.kind", 1, 1, {}),
        showing("gone", "notes.gone", 7, 1, { kind: "todo" }),
      ],
    });
    expect(readsOf(board, CATALOGUE)).toEqual([]);
  });

  test("a reading is found by its binding, whatever order its parameters were written in", () => {
    const readings: readonly Reading[] = [
      {
        source: { name: "notes.pair", params: { kind: "todo", shelf: "top" } },
        every: 60_000,
        read: { at: "2026-11-11T11:30:00.000Z", kind: "read", value: ["jam"] },
      },
    ];
    expect([
      readingOf(readings, {
        name: "notes.pair",
        params: { shelf: "top", kind: "todo" },
      }),
      readingOf(readings, {
        name: "notes.pair",
        params: { shelf: "low", kind: "todo" },
      }),
    ]).toEqual([
      { kind: "read", value: ["jam"], at: "2026-11-11T11:30:00.000Z" },
      null,
    ]);
  });

  test("a reading carries how often its source is read and when it read, and rows kept through a failure carry why and since when, with any rest its source asked for; one from a machine on an older Tend reads with no times", () => {
    const source = { name: "shed.tickets", params: { team: "Shed" } };
    const fresh = {
      source,
      every: 60_000,
      read: { kind: "read", value: ["jam"], at: "2026-12-02T14:02:00.000Z" },
    };
    const kept = {
      source,
      every: 60_000,
      read: {
        kind: "kept",
        value: ["jam"],
        at: "2026-12-02T14:02:00.000Z",
        why: "the Shed is shut",
        since: "2026-12-02T14:20:00.000Z",
        rests: "2026-12-02T14:50:00.000Z",
      },
    };
    const failed = {
      source,
      every: 60_000,
      read: {
        kind: "failed",
        why: "the Shed is shut",
        since: "2026-12-02T14:20:00.000Z",
        rests: null,
      },
    };
    const untimed = { source, read: { kind: "read", value: ["jam"] } };
    const decoded = (value: unknown): unknown =>
      decodeWith(reading, value).kind;
    const valueOf = (value: unknown): unknown =>
      (decodeWith(reading, value) as unknown as { readonly value: unknown })
        .value;
    const olderKept = {
      source,
      read: { kind: "kept", value: ["jam"], why: "the Shed is shut" },
    };
    expect([fresh, kept, failed, untimed, olderKept].map(decoded)).toEqual([
      "decoded",
      "decoded",
      "decoded",
      "decoded",
      "decoded",
    ]);
    expect([valueOf(kept), valueOf(untimed), valueOf(olderKept)]).toEqual([
      kept,
      { source, every: null, read: { kind: "read", value: ["jam"], at: null } },
      {
        source,
        every: null,
        read: {
          kind: "kept",
          value: ["jam"],
          at: null,
          why: "the Shed is shut",
          since: null,
          rests: null,
        },
      },
    ]);
  });

  test("a list a source says is not here reads as that, beside the rows of one that is", () => {
    const rows = {
      from: "Notes",
      groups: [{ name: "Kept", waits: false }],
      items: [],
    };
    const away = { from: "Notes", kind: "not here" } as const;
    expect([
      decodeWith(listedValue, rows) as unknown,
      decodeWith(listedValue, away),
    ]).toEqual([
      { kind: "decoded", value: rows },
      { kind: "decoded", value: away },
    ]);
  });
});

describe("rows a toolkit publishes in named groups", () => {
  const card = (id: string, group: string) => ({
    id,
    title: `Shelf ${id}`,
    end: "",
    word: null,
    tone: "plain",
    press: null,
    also: null,
    address: null,
    opens: null,
    asks: null,
    group,
    tags: [],
    progress: null,
  });
  const readAs = (value: unknown): unknown => decodeWith(listedValue, value);
  const GROUPS = [
    { name: "Waits on you", waits: true },
    { name: "Not started", waits: false },
    { name: "In work", waits: false },
  ];

  test("each row names its group, its tags with their tones and its progress with its words, and the groups come in the order the toolkit gives", () => {
    const working = {
      ...card("b", "In work"),
      tags: [
        { word: "Needs paint", tone: "waits" },
        { word: "Oak", tone: "plain" },
      ],
      progress: { done: 3, of: 5, words: "3 of 5 shelves sanded" },
    };
    const value = {
      from: "Workshop",
      groups: GROUPS,
      items: [card("a", "Not started"), working],
    };
    expect(readAs(value)).toEqual({
      kind: "decoded",
      value: {
        ...value,
        items: value.items.map((row) => ({ ...row, reference: row.id })),
      },
    });
  });

  test("what a row draws before its title is its reference: one given is kept, null draws nothing, and a row from a toolkit written before references, in either shape, draws its id as before", () => {
    const given = {
      ...card("call:lamp.light:the shelf", "Not started"),
      reference: "#12",
    };
    const none = {
      ...card("words:the lamp hums", "Not started"),
      reference: null,
    };
    const older = card("#41", "Not started");
    const read = readAs({
      from: "Workshop",
      groups: GROUPS,
      items: [given, none, older],
    }) as {
      readonly kind: string;
      readonly value: {
        readonly items: readonly {
          readonly id: string;
          readonly reference: string | null;
        }[];
      };
    };
    const before = readAs({
      from: "Pull requests",
      items: [
        { id: "42", title: "Fix rounding", end: "", word: null, tone: "ok" },
      ],
    }) as typeof read;
    expect(
      [...read.value.items, ...before.value.items].map((row) => [
        row.id,
        row.reference,
      ]),
    ).toEqual([
      ["call:lamp.light:the shelf", "#12"],
      ["words:the lamp hums", null],
      ["#41", "#41"],
      ["42", "42"],
    ]);
    expect(
      refusedWith({
        from: "Workshop",
        groups: GROUPS,
        items: [{ ...older, reference: 12 }],
      }),
    ).not.toBe("decoded");
  });

  const refusedWith = (value: unknown): string => {
    const read = decodeWith(listedValue, value);
    return read.kind === "refused" ? read.why : "decoded";
  };

  test("a row without its group, its tags or its progress in a grouped list is refused, so a toolkit says none of them by a value and never by leaving one out", () => {
    const { group: _group, ...noGroup } = card("a", "Not started");
    const { tags: _tags, ...noTags } = card("a", "Not started");
    const { progress: _progress, ...noProgress } = card("a", "Not started");
    const ungrouped = { ...card("a", "Not started"), group: null };
    expect(
      [noGroup, noTags, noProgress, ungrouped]
        .map((row) =>
          refusedWith({ from: "Workshop", groups: GROUPS, items: [row] }),
        )
        .every((why) => why !== "decoded"),
    ).toBe(true);
  });

  test("a listing in the shape before groups, tags and progress still reads, filled with no groups, no tags and no progress", () => {
    const release = {
      label: "Release",
      tool: "databases.releaseFor",
      input: { tendy: "t-moss" },
      open: [],
      glyph: "trash",
    };
    const lease = {
      id: "t-moss",
      title: "Moss",
      end: "database only",
      word: "ready",
      tone: "ok",
      address: "127.0.0.1:54322",
      opens: "t-moss",
      asks: null,
      press: release,
      also: null,
    };
    const sparse = {
      id: "42",
      title: "Fix rounding",
      end: "a1b2c3d",
      word: "may merge",
      tone: "ok",
    };
    expect(readAs({ from: "Databases", items: [lease] })).toEqual({
      kind: "decoded",
      value: {
        from: "Databases",
        groups: [],
        items: [
          {
            ...lease,
            reference: lease.id,
            group: null,
            tags: [],
            progress: null,
          },
        ],
      },
    });
    expect(readAs({ from: "Pull requests", items: [sparse] })).toEqual({
      kind: "decoded",
      value: {
        from: "Pull requests",
        groups: [],
        items: [
          {
            ...sparse,
            reference: sparse.id,
            press: null,
            also: null,
            address: null,
            opens: null,
            asks: null,
            group: null,
            tags: [],
            progress: null,
          },
        ],
      },
    });
    expect(readAs({ from: "Workshop", items: [] })).toEqual({
      kind: "decoded",
      value: { from: "Workshop", groups: [], items: [] },
    });
  });

  test("a row naming a group the toolkit did not give is refused, and says which group", () => {
    expect(
      refusedWith({
        from: "Workshop",
        groups: GROUPS,
        items: [card("a", "Done")],
      }),
    ).toContain('"Done"');
  });

  test("two groups of one name, or two groups that wait on the person, are refused", () => {
    expect(
      refusedWith({
        from: "Workshop",
        groups: [...GROUPS, { name: "In work", waits: false }],
        items: [],
      }),
    ).toContain('"In work"');
    expect(
      refusedWith({
        from: "Workshop",
        groups: [...GROUPS, { name: "Also waits", waits: true }],
        items: [],
      }),
    ).not.toBe("decoded");
  });

  test("a progress of nothing, or past its end, is refused", () => {
    const progressed = (done: number, of: number) => ({
      from: "Workshop",
      groups: GROUPS,
      items: [
        { ...card("a", "In work"), progress: { done, of, words: "sanding" } },
      ],
    });
    expect(
      [
        refusedWith(progressed(0, 0)),
        refusedWith(progressed(6, 5)),
        refusedWith(progressed(5, 5)),
      ].map((why) => why === "decoded"),
    ).toEqual([false, false, true]);
  });
});
