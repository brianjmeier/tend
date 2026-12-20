import { describe, expect, test } from "bun:test";

import type { Json } from "./decode";
import { lockedBoard, type RegionTrouble } from "./garden-board";
import type { Region } from "./garden-template";
import type { ComponentId } from "./ids";
import { pressesIn, type BoardShown } from "./region-presses";

const BOTH = "ledger.both" as ComponentId;

const SHELF = "ledger.shelf" as ComponentId;

const rows = (shelf: string): Json => ({
  from: shelf,
  groups: [{ name: "Rows", waits: false }],
  items: ["a", "b"].map((item) => ({
    id: `${shelf}/${item}`,
    title: item,
    end: "",
    word: null,
    tone: "plain",
    group: "Rows",
    tags: [],
    progress: null,
    press: {
      label: `Open ${shelf}/${item}`,
      tool: "ledger.open",
      input: { item: `${shelf}/${item}` },
      open: [],
      glyph: null,
    },
  })),
});

const shownWith = (
  troubles: readonly RegionTrouble[],
  inside: readonly RegionTrouble[],
): BoardShown => ({
  board: lockedBoard({
    id: "garden",
    regions: [{ id: "shelves", title: null, component: BOTH } as Region],
  }),
  troubles,
  components: [
    {
      id: BOTH,
      params: [],
      regions: [
        {
          id: "top",
          title: null,
          component: SHELF,
          params: { shelf: "top" },
        } as Region,
        {
          id: "low",
          title: null,
          component: SHELF,
          params: { shelf: "low" },
        } as Region,
      ],
      troubles: inside,
    },
    {
      id: SHELF,
      params: ["shelf"],
      regions: [
        {
          id: "items",
          title: null,
          component: "bound-list",
          source: { name: "ledger.items", params: { shelf: "{shelf}" } },
        },
      ],
      troubles: [],
    },
  ],
  readings: ["low", "top"].map((shelf) => ({
    source: { name: "ledger.items", params: { shelf } },
    every: 60_000,
    read: { at: "2026-11-11T11:30:00.000Z", kind: "read", value: rows(shelf) },
  })),
});

const labels = (shown: BoardShown): readonly string[] | string => {
  const presses = pressesIn(shown, "shelves");
  return presses.kind === "listed"
    ? presses.presses.map((one) => one.press.label)
    : presses.kind;
};

describe("the presses a board's region holds", () => {
  test("an inner region in trouble holds no press and is skipped in the numbering, and the region beside it keeps its own", () => {
    expect(
      labels(
        shownWith(
          [],
          [
            {
              region: "low",
              why: "ledger.shelf is declared by no toolkit loaded now",
            },
          ],
        ),
      ),
    ).toEqual(["Open top/a", "Open top/b"]);
  });

  test("only the region's own trouble empties it", () => {
    expect([
      labels(shownWith([], [])),
      labels(
        shownWith([{ region: "shelves", why: "the board's own trouble" }], []),
      ),
    ]).toEqual([
      ["Open top/a", "Open top/b", "Open low/a", "Open low/b"],
      "none",
    ]);
  });

  test("only a region bound to a drawing or a canvas holds the presses drawn on it; a region bound to another of Tend's own sources holds none", () => {
    const bound = (id: string, source: string): Region =>
      ({
        id,
        title: null,
        component: "drawn",
        source: { name: source, params: {} },
      }) as Region;
    const shown: BoardShown = {
      board: lockedBoard({
        id: "garden",
        regions: [
          bound("drawing", "garden.drawing"),
          bound("canvas", "garden.canvas"),
          bound("tendies", "garden.tendies"),
        ],
      }),
      troubles: [],
      components: [],
      readings: [],
    };
    expect(
      ["drawing", "canvas", "tendies"].map(
        (region) => pressesIn(shown, region).kind,
      ),
    ).toEqual(["drawn", "drawn", "none"]);
  });

  test("a row's second press is held right after its first, and a row with only a second holds that one", () => {
    const press = (label: string) => ({
      label,
      tool: "ledger.open",
      input: { item: label },
      open: [],
      glyph: null,
    });
    const items: readonly Json[] = [
      {
        id: "a",
        title: "a",
        end: "",
        word: null,
        tone: "plain",
        group: "Rows",
        tags: [],
        progress: null,
        press: press("Release a"),
        also: press("Keep a"),
      },
      {
        id: "b",
        title: "b",
        end: "",
        word: null,
        tone: "plain",
        group: "Rows",
        tags: [],
        progress: null,
        press: null,
        also: press("Keep b"),
      },
      {
        id: "c",
        title: "c",
        end: "",
        word: null,
        tone: "plain",
        group: "Rows",
        tags: [],
        progress: null,
        press: press("Release c"),
      },
    ];
    const shown: BoardShown = {
      board: lockedBoard({
        id: "garden",
        regions: [
          {
            id: "shelves",
            title: null,
            component: "bound-list",
            source: { name: "ledger.items", params: {} },
          } as Region,
        ],
      }),
      troubles: [],
      components: [],
      readings: [
        {
          source: { name: "ledger.items", params: {} },
          every: 60_000,
          read: {
            at: "2026-11-11T11:30:00.000Z",
            kind: "read",
            value: {
              from: "ledger",
              groups: [{ name: "Rows", waits: false }],
              items,
            },
          },
        },
      ],
    };
    expect(labels(shown)).toEqual([
      "Release a",
      "Keep a",
      "Keep b",
      "Release c",
    ]);
  });
});
