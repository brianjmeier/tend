import { describe, expect, test } from "bun:test";

import {
  decodeView,
  DRAWN_KINDS,
  pressesOf,
  pressKept,
  progressRefusal,
  undrawnIn,
  undrawnRefusal,
  unreadIn,
  VIEW_DEPTH,
  type PressKept,
  type View,
} from "./view";
import { decodeWith, type At } from "./decode";
import type { RegionId } from "./ids";
import type { Json } from "./decode";
import type { TendyId } from "./ids";

describe("the catalogue a Tendy draws into a region", () => {
  test("A drawn face names only its Tendy, so it always shows the Tendy's live state; a face drawn with its own state, role slot or callsign is the \"can't show this\" box", () => {
    expect(decodeView({ kind: "face", tendy: "t-quiet-heron" })).toEqual({
      kind: "face",
      tendy: "t-quiet-heron" as TendyId,
    });
    const drawnWithMore: Json[] = [
      { kind: "face", tendy: "t-quiet-heron", state: { kind: "idle" } },
      { kind: "face", tendy: "t-quiet-heron", slot: 3 },
      { kind: "face", tendy: "t-quiet-heron", callsign: "Rowan" },
    ];
    drawnWithMore.forEach((entry) =>
      expect(decodeView(entry)).toEqual({ kind: "unknown", value: entry }),
    );
  });

  test('A prose entry carries markdown, never HTML; a prose drawn with its own html is the "can\'t show this" box', () => {
    expect(decodeView({ kind: "prose", markdown: "**2** of 6" })).toEqual({
      kind: "prose",
      markdown: "**2** of 6",
    });
    const html = { kind: "prose", html: "<b>2</b> of 6" };
    expect(decodeView(html)).toEqual({ kind: "unknown", value: html });
    const both = { kind: "prose", markdown: "2", html: "<b>2</b>" };
    expect(decodeView(both)).toEqual({ kind: "unknown", value: both });
  });

  test("an entry this build does not know, or cannot read, decodes as unknown carrying what came, and an unknown entry sent on decodes as itself", () => {
    const entries: Json[] = [
      { kind: "sparkline", points: [1, 2] },
      { kind: "heading", text: "x" },
      { items: [] },
      "prose",
      null,
      7,
    ];
    entries.forEach((entry) => {
      const decoded = decodeView(entry);
      expect(decoded).toEqual({ kind: "unknown", value: entry });
      expect(decodeView(JSON.parse(JSON.stringify(decoded)))).toEqual(decoded);
    });
  });

  test('a chip whose state is in the serde spelling is the "can\'t show this" box', () => {
    const old = { kind: "chip", state: { state: "idle" } };
    expect(decodeView(old)).toEqual({ kind: "unknown", value: old });
  });

  test("one bad draw inside a stack leaves the rest of the stack showing", () => {
    expect(
      decodeView({
        kind: "stack",
        items: [{ kind: "prose", markdown: "ok" }, { kind: "face" }],
      }),
    ).toEqual({
      kind: "stack",
      items: [
        { kind: "prose", markdown: "ok" },
        { kind: "unknown", value: { kind: "face" } },
      ],
    });
  });
});

describe("what a view holds that the board cannot read", () => {
  test("each entry that names no kind or lacks a field is named with what was written, nested in stacks and grids too, and a view read whole names none", () => {
    const drawn = decodeView({
      kind: "stack",
      items: [
        { kind: "prose", markdown: "fine" },
        { kind: "press", label: "Merge" },
        {
          kind: "grid",
          columns: [{ label: "a", beside: [{ kind: "carousel" }] }],
          rows: [
            {
              header: "r",
              beside: [],
              cells: [{ kind: "heading", text: "no level" }],
              press: null,
              menu: [],
            },
          ],
        },
      ],
    });
    expect([
      unreadIn(drawn),
      unreadIn(decodeView({ kind: "prose", markdown: "fine" })),
    ]).toEqual([
      [
        { kind: "press", label: "Merge" },
        { kind: "carousel" },
        { kind: "heading", text: "no level" },
      ],
      [],
    ]);
  });
});

describe("what a view holds that the board does not draw inside a view", () => {
  const face: View = { kind: "face", tendy: "t-quiet-heron" as TendyId };

  test("the board draws fourteen kinds inside a view, and a view holding only those holds none it does not draw", () => {
    const drawn: View = {
      kind: "card",
      items: [
        { kind: "heading", text: "Ready", level: 2 },
        { kind: "word", words: "late", tone: "amber" },
        { kind: "progress", value: 2, max: 5 },
      ],
    };
    expect([DRAWN_KINDS, undrawnIn(drawn), undrawnRefusal(drawn)]).toEqual([
      [
        "stack",
        "row",
        "card",
        "heading",
        "prose",
        "list",
        "word",
        "note",
        "chip",
        "progress",
        "timeLeft",
        "opens",
        "press",
        "grid",
      ],
      [],
      null,
    ]);
  });

  test("each kind it does not draw is named, at every depth, in a grid's cells too, in the order the view is read", () => {
    const drawn: View = {
      kind: "stack",
      items: [
        face,
        {
          kind: "row",
          items: [{ kind: "desk", tendy: "t-quiet-heron" as TendyId }],
        },
        {
          kind: "grid",
          columns: [],
          rows: [
            {
              header: "a",
              beside: [],
              cells: [{ kind: "unknown", value: { kind: "carousel" } }],
              press: null,
              menu: [],
            },
          ],
        },
      ],
    };
    expect([undrawnIn(drawn), undrawnIn(face)]).toEqual([
      ["face", "desk", "unknown"],
      ["face"],
    ]);
  });

  test("a page handed in as the view is refused in words naming the calls that put a page up, and a view the board does not read is called that", () => {
    expect([
      undrawnRefusal({
        kind: "page",
        tendy: "t-quiet-heron" as TendyId,
        page: "plan" as never,
      }),
      undrawnRefusal({
        kind: "stack",
        items: [{ kind: "unknown", value: { kind: "carousel" } }],
      }),
    ]).toEqual([
      "the view is a page, and a page is not drawn as a view: a toolkit puts it up with tend.page, an agent with board.page",
      "the view holds a view the board does not read; the kinds it draws are stack, row, card, heading, prose, list, word, note, chip, progress, timeLeft, opens, press and grid",
    ]);
  });

  test("is refused in words that name the first such kind and list the kinds the board draws", () => {
    expect(undrawnRefusal({ kind: "list", items: [face] })).toBe(
      "the view holds a view of kind face, which the board does not draw inside a view; the kinds it draws are stack, row, card, heading, prose, list, word, note, chip, progress, timeLeft, opens, press and grid",
    );
  });
});

describe("a progress drawn in a view", () => {
  test("is refused when its max is 0 or its value is past its max, at any depth, in words that say why, and one within its max is not", () => {
    const inCard = (value: number, max: number): View => ({
      kind: "card",
      items: [{ kind: "row", items: [{ kind: "progress", value, max }] }],
    });
    expect([
      progressRefusal(inCard(2, 0)),
      progressRefusal(inCard(7, 5)),
      progressRefusal(inCard(5, 5)),
      progressRefusal(inCard(0, 5)),
    ]).toEqual([
      "a progress's max is 0, and a progress counts toward a max above 0",
      "a progress at 7 of 5 is past its max, and a progress's value is at most its max",
      null,
      null,
    ]);
  });
});

describe("a view of a kind this version no longer draws", () => {
  test("a board or a placed view kept in the shape main wrote reads as unknown, keeping what was kept, and the views around it still read", () => {
    const kept: readonly Json[] = [
      { kind: "board", tendy: "t-quiet-heron", board: "plan" },
      {
        kind: "placed",
        component: "lease-count",
        source: {
          name: "tendy.drawing",
          params: { tendy: "t-larder", drawing: "state" },
        },
      },
    ];
    expect(kept.map(decodeView)).toEqual(
      kept.map((value) => ({ kind: "unknown", value })) as never,
    );
    expect(
      decodeView({
        kind: "stack",
        items: [kept[0]!, { kind: "prose", markdown: "ready" }],
      }),
    ).toEqual({
      kind: "stack",
      items: [
        { kind: "unknown", value: kept[0]! },
        { kind: "prose", markdown: "ready" },
      ],
    } as never);
  });
});

describe("a press drawn in a view", () => {
  test("a press names the tool it calls, and one kept before, with the action id it was drawn with, reads that action as its tool", () => {
    const drawn = {
      kind: "press",
      label: "Approve",
      tool: "plan.approve",
      input: { plan: "p-1" },
      open: [],
      glyph: null,
    };
    expect(decodeView(drawn)).toEqual(drawn as never);
    expect(
      decodeView({
        kind: "press",
        label: "Approve",
        action: "plan.approve",
        input: { plan: "p-1" },
        glyph: null,
      }),
    ).toEqual(drawn as never);
    const both = {
      kind: "press",
      label: "Approve",
      tool: "plan.approve",
      action: "plan.reject",
      input: null,
      glyph: null,
    };
    expect(decodeView(both)).toEqual({ kind: "unknown", value: both });
  });

  test("a press names the top-level fields of its input its drawer left open, and one kept before it could reads as leaving none open", () => {
    const open = {
      kind: "press",
      label: "Merge",
      tool: "pr.merge",
      input: { pr: 42 },
      open: ["method"],
      glyph: null,
    };
    const kept = {
      kind: "press",
      label: "Merge",
      tool: "pr.merge",
      input: { pr: 42 },
      glyph: null,
    };
    expect([decodeView(open), decodeView(kept)]).toEqual([
      open as never,
      { ...kept, open: [] } as never,
    ]);
    expect(pressesOf(decodeView(open)).map((one) => one.open)).toEqual([
      ["method"],
    ]);
  });

  test("the presses of a view are read in the order it is read, a row's cells before its own press and its menu", () => {
    const press = (label: string): Json => ({
      kind: "press",
      label,
      tool: `t.${label}`,
      input: null,
      glyph: null,
    });
    const row = (label: string): Json => ({
      header: label,
      beside: [],
      cells: [press(`${label}-cell`)],
      press: { label: `${label}-row`, tool: "t.row", input: null, glyph: null },
      menu: [
        { label: `${label}-menu`, tool: "t.menu", input: null, glyph: null },
      ],
    });
    const drawn = decodeView({
      kind: "stack",
      items: [
        press("first"),
        { kind: "card", items: [press("inner")] },
        {
          kind: "grid",
          columns: [{ label: "c", beside: [press("column")] }],
          rows: [row("a")],
        },
        press("last"),
      ],
    });
    expect(pressesOf(drawn).map((one) => one.label)).toEqual([
      "first",
      "inner",
      "column",
      "a-cell",
      "a-row",
      "a-menu",
      "last",
    ]);
  });
});

describe("how deep a view may be", () => {
  const nested = (views: number): Json => {
    let drawn: Json = { kind: "prose", markdown: "ready" };
    for (let at = 1; at < views; at += 1)
      drawn = { kind: "stack", items: [drawn] };
    return drawn;
  };

  test("a view 16 views deep reads whole; one deeper, however deep, reads as a view the board does not read, saying how deep it may be", () => {
    const deeper: View = {
      kind: "unknown",
      value:
        "a view nested more than 16 views deep, which the board does not read",
    };
    expect([
      VIEW_DEPTH,
      unreadIn(decodeView(nested(16))),
      decodeView(nested(17)),
      decodeView(nested(100_000)),
    ]).toEqual([16, [], deeper, deeper]);
  });

  test("a grid's cells and the views beside its rows and columns count as nested in it", () => {
    const inGrid = (cell: Json): Json => ({
      kind: "grid",
      columns: [],
      rows: [{ header: "a", beside: [], cells: [cell], press: null, menu: [] }],
    });
    const besideColumn = (view: Json): Json => ({
      kind: "grid",
      columns: [{ label: "c", beside: [view] }],
      rows: [],
    });
    expect([
      decodeView(inGrid(nested(15))).kind,
      decodeView(inGrid(nested(16))).kind,
      decodeView(besideColumn(nested(16))).kind,
    ]).toEqual(["grid", "unknown", "unknown"]);
  });
});

describe("a press kept with how it ended", () => {
  test("a press that waits is kept as waiting, with what it waits for, and reads back the same", () => {
    const kept: PressKept = {
      pressed: {
        label: "Merge",
        tool: "pr.merge",
        input: { pr: 42 },
        region: "plan" as RegionId,
        drawnBy: { kind: "unknown" },
        at: "2026-01-05T09:00:00.000Z" as At,
      },
      ended: { kind: "waits", waitsFor: "the devbox" },
    };
    expect(decodeWith(pressKept, kept)).toEqual({
      kind: "decoded",
      value: kept,
    });
  });
});
