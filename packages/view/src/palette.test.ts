import { describe, expect, test } from "bun:test";

import {
  tendJobId,
  GARDENER,
  NO_NOTE_FACTS,
  NOT_KEPT,
  HOLDS_NOTHING,
  RoleId,
  SettingId,
  TendyId,
  tendJobListed,
  ToolkitId,
  type ArchivedLine,
  type ListedSetting,
  type TendJob,
} from "../../protocol/src/index";
import { fixture } from "./fake";
import type { Tendy } from "./index";
import {
  NO_PALETTE_HISTORY,
  paletteHistoryOf,
  PALETTE_RUNS_KEPT,
  withRun,
  type PaletteHistory,
  type PaletteRunRecord,
} from "./palette-history";
import {
  DEVICE_SETTING,
  EVERY_SETTING,
  paletteView,
  withDeviceSettings,
  type DeviceSettings,
  type PaletteRun,
  type PaletteWorld,
} from "./palette";
import { startingBoard } from "../../protocol/test-support/garden-boards";
import { EVERY_CALL, offeredBy } from "./offered";
import { PHONE_CALLS } from "../../protocol/src/phone";

const NOW = Date.parse("2026-11-11T11:30:00.000Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const WORKERS = RoleId.spelled("workers");
const HOME = TendyId.spelled("t-juniper");

const tendy = (
  id: string,
  name: string,
  parent: TendyId | null,
  role: RoleId,
): Tendy => ({
  id: TendyId.spelled(id),
  name,
  role,
  parent,
  machine: "local",
  helping: null,
  kept: NOT_KEPT,
  state: { kind: "idle" },
  line: "",
  standing: { kind: "none" },
  startedAt: "2026-11-11T09:00:00.000Z",
  activeAt: "2026-11-11T09:00:00.000Z",
  board: startingBoard("garden"),
  troubles: [],
  components: [],
  holds: HOLDS_NOTHING,
  readings: [],
  knownBy: [],
  notes: NO_NOTE_FACTS,
});

const home = tendy("t-juniper", "Juniper", null, GARDENER);

const worker = (id: string, name: string, parent: TendyId = HOME) =>
  tendy(id, name, parent, WORKERS);

const archivedLine = (
  id: string,
  name: string,
  why: string | null,
  kept: boolean,
): ArchivedLine => ({
  id: TendyId.spelled(id),
  name,
  role: WORKERS,
  parent: HOME,
  startedAt: "2026-11-01T09:00:00.000Z",
  endedAt: "2026-11-02T09:00:00.000Z",
  endedBy: { kind: "person" },
  why,
  kept,
  machine: "local",
  deletion: null,
  leaves: { kind: "nothing" },
});

const world = (history: PaletteHistory = NO_PALETTE_HISTORY): PaletteWorld => ({
  data: {
    ...fixture(),
    machineRoles: [
      {
        machine: "local",
        roles: [
          {
            id: GARDENER,
            name: "Gardener",
            palette: "home",
            offeredFirst: false,
            pickable: false,
            worksIn: "folder",
          },
          {
            id: WORKERS,
            name: "Workers",
            palette: "role-1",
            offeredFirst: true,
            pickable: true,
            worksIn: "folder",
          },
        ],
      },
    ],
    tendies: [
      home,
      worker("t-rewrite", "Billing rewrite"),
      worker("t-retries", "Billing retries"),
      worker("t-pairing", "Phone pairing"),
    ],
  },
  home,
  onScreen: HOME,
  history,
  archived: [
    archivedLine("t-old", "Old migration", "the 2025 schema move", true),
    archivedLine("t-lost", "Lost migration", null, false),
  ],
  now: NOW,
  offered: offeredBy(EVERY_CALL),
  arrange: { split: true, window: true },
  moves: null,
  settings: [],
});

const sectionsOf = (query: string, held: PaletteWorld = world()) =>
  paletteView(query, held).sections;

const drawn = (query: string, held: PaletteWorld = world()) =>
  sectionsOf(query, held).map(
    (section) => [section.label, section.rows.map((row) => row.label)] as const,
  );

const runs = (
  ...records: readonly (readonly [
    row: string,
    query: string,
    minutesAgo: number,
  ])[]
): PaletteRunRecord[] =>
  records.map(([row, query, minutesAgo], at) => ({
    row,
    query,
    at: NOW - minutesAgo * MINUTE - at,
  }));

describe("the palette's rows", () => {
  test("it is titled as the jump box is, and asks for a Tendy's name", () => {
    expect(paletteView("", world())).toMatchObject({
      title: "Jump to a garden, a Tendy or a setting",
      placeholder: "A Tendy's name, or New Tendy",
    });
  });

  test("with nothing typed: the three actions, then Home and every Tendy, each Tendy with its role and the garden it grows in", () => {
    const sections = sectionsOf("");
    expect(
      sections.map((section) => [
        section.label,
        section.rows.map((row) => [row.label, row.sub]),
      ]),
    ).toEqual([
      [
        "Actions",
        [
          ["New Tendy", "in Home"],
          ["Archive", "Restore or delete"],
          ["Health", "Machine status and errors"],
          ["Split right", "Home"],
          ["Open in its own window", "Home"],
        ],
      ],
      [
        "Tendies",
        [
          ["Home", "3 Tendies"],
          ["Billing rewrite", "Workers in Home"],
          ["Billing retries", "Workers in Home"],
          ["Phone pairing", "Workers in Home"],
        ],
      ],
    ]);
  });

  test("a Tendy's Safety reviewer is no row of its own, and Home's count leaves it out", () => {
    const held = world();
    const reviewed = {
      ...held,
      data: {
        ...held.data,
        tendies: [
          ...held.data.tendies,
          {
            ...tendy(
              "t-sedge",
              "Sedge",
              TendyId.spelled("t-rewrite"),
              RoleId.spelled("safety-reviewer"),
            ),
            helping: ToolkitId.spelled("safety-rules"),
          },
        ],
      },
    };
    expect([
      sectionsOf("", reviewed)[1]!
        .rows.map((row) => [row.label, row.sub])
        .slice(0, 2),
      sectionsOf("sedge", reviewed),
    ]).toEqual([
      [
        ["Home", "3 Tendies"],
        ["Billing rewrite", "Workers in Home"],
      ],
      [],
    ]);
  });

  test("the gardens Tend keeps for Settings are no rows of their own, and Home's count leaves them out", () => {
    const held = world();
    const settings = {
      ...tendy(
        "t-settings",
        "Settings",
        HOME,
        RoleId.spelled("settings-keeper"),
      ),
      kept: { kind: "settings" } as const,
    };
    const kept = {
      ...held,
      data: {
        ...held.data,
        tendies: [
          ...held.data.tendies,
          settings,
          {
            ...tendy(
              "t-safety",
              "Safety",
              settings.id,
              RoleId.spelled("settings-keeper"),
            ),
            kept: { kind: "job", job: tendJobId("safety") } as const,
          },
        ],
      },
    };
    expect(
      sectionsOf("", kept)[1]!.rows.map((row) => [row.label, row.sub]),
    ).toEqual(sectionsOf("")[1]!.rows.map((row) => [row.label, row.sub]));
  });

  test("a Tendy whose role is not listed is named by its role in words that say it is not loaded, never by the role's id", () => {
    const held = world();
    const unlisted = {
      ...held,
      data: {
        ...held.data,
        tendies: [
          ...held.data.tendies,
          tendy(
            "t-night",
            "Night shift",
            HOME,
            RoleId.spelled("night-planner"),
          ),
        ],
      },
    };
    expect(
      sectionsOf("night", unlisted)[0]!.rows.map((row) => row.sub),
    ).toEqual(["Night planner, not loaded in Home"]);
  });

  test("a Tendy grown in another garden names that garden, and Home's own Tendy is Home, never a row of its own", () => {
    const held = world();
    const nested = {
      ...held,
      data: {
        ...held.data,
        tendies: [
          ...held.data.tendies,
          worker("t-nested", "Invoice nest", TendyId.spelled("t-rewrite")),
        ],
      },
    };
    expect(
      sectionsOf("invoice", nested)[0]!.rows.map((row) => row.sub),
    ).toEqual(["Workers in Billing rewrite"]);
    expect(drawn("Juniper")).toEqual([["Tendies", ["Home"]]]);
  });

  test("New Tendy and every Tendy's row show the sprout that stands for a Tendy, and Home's row keeps its house", () => {
    const [actions, tendies] = sectionsOf("");
    expect([
      actions!.rows[0]!.icon,
      ...tendies!.rows.slice(0, 2).map((row) => row.icon),
    ]).toEqual(["sprout", "home", "sprout"]);
  });

  test("a Tendy's row opens its tab, Home's opens Home", () => {
    const [, tendies] = sectionsOf("");
    expect(tendies!.rows.slice(0, 2).map((row) => row.run)).toEqual([
      { kind: "open", subject: { kind: "home" } },
      {
        kind: "open",
        subject: { kind: "tendy", tendy: TendyId.spelled("t-rewrite") },
      },
    ]);
  });

  test("on a garden's board, New Tendy reads in that garden and starts the Tendy there", () => {
    const [actions] = sectionsOf("> spawn", {
      ...world(),
      onScreen: TendyId.spelled("t-pairing"),
    });
    expect(actions!.rows.map((row) => [row.label, row.sub, row.run])).toEqual([
      [
        "New Tendy",
        "in Phone pairing",
        { kind: "spawn", parent: TendyId.spelled("t-pairing") },
      ],
    ]);
  });

  test("New Tendy from a garden the data no longer holds reads as in Home, and starts the Tendy there", () => {
    const [actions] = sectionsOf("> spawn", {
      ...world(),
      onScreen: TendyId.spelled("t-long-gone"),
    });
    expect(actions!.rows.map((row) => [row.label, row.sub, row.run])).toEqual([
      ["New Tendy", "in Home", { kind: "spawn", parent: HOME }],
    ]);
  });

  test("Archive is an action that opens the archive in a tab", () => {
    const [actions] = sectionsOf("> archive");
    expect(actions!.rows.map((row) => [row.label, row.run])).toEqual([
      ["Archive", { kind: "open", subject: { kind: "archive" } }],
    ]);
  });

  test("Split right and Open in its own window act on the garden in view, and only where the page can split or hand it a window", () => {
    const onPairing = { ...world(), onScreen: TendyId.spelled("t-pairing") };
    expect(
      sectionsOf("> split", onPairing)[0]!.rows.map((row) => [
        row.label,
        row.sub,
        row.run,
      ]),
    ).toEqual([["Split right", "Phone pairing", { kind: "split" }]]);
    expect(
      sectionsOf("> window", onPairing)[0]!.rows.map((row) => [
        row.label,
        row.sub,
        row.run,
      ]),
    ).toEqual([
      ["Open in its own window", "Phone pairing", { kind: "window" }],
    ]);
    expect(
      drawn("> split", {
        ...onPairing,
        arrange: { split: false, window: false },
      }),
    ).toEqual([]);
    expect(
      drawn("> ", {
        ...onPairing,
        arrange: { split: true, window: false },
      })[0]![1],
    ).toEqual(["New Tendy", "Archive", "Health", "Split right"]);
  });

  test("Move garden… moves the Tendy whose conversation is in view, and is offered only when that Tendy can move", () => {
    const moving = { ...world(), moves: TendyId.spelled("t-retries") };
    expect(
      sectionsOf("> move", moving)[0]!.rows.map((row) => [
        row.label,
        row.sub,
        row.run,
      ]),
    ).toEqual([
      [
        "Move garden…",
        "Billing retries into another garden",
        { kind: "move", tendy: TendyId.spelled("t-retries") },
      ],
    ]);
    expect(drawn("> ", moving)[0]![1]).toEqual([
      "New Tendy",
      "Archive",
      "Health",
      "Move garden…",
      "Split right",
      "Open in its own window",
    ]);
    expect(drawn("> ", world())[0]![1]).not.toContain("Move garden…");
  });

  test("Health is an action that opens the health page in a tab", () => {
    const [actions] = sectionsOf("> health");
    expect(actions!.rows.map((row) => [row.label, row.run])).toEqual([
      ["Health", { kind: "open", subject: { kind: "health" } }],
    ]);
  });

  test("each Tendy's terminal, Home's too, is found by typing terminal or shell, as Terminal: and its name, and opens the terminal in a tab; a name alone lists none", () => {
    const terminals = sectionsOf("terminal").find(
      (section) => section.label === "Terminals",
    );
    const opens = (tendy: TendyId): PaletteRun => ({
      kind: "open",
      subject: { kind: "terminal", tendy },
    });
    expect(
      terminals!.rows
        .map((row) => [row.label, row.icon, row.run] as const)
        .sort(),
    ).toEqual([
      [
        "Terminal: Billing retries",
        "terminal",
        opens(TendyId.spelled("t-retries")),
      ],
      [
        "Terminal: Billing rewrite",
        "terminal",
        opens(TendyId.spelled("t-rewrite")),
      ],
      ["Terminal: Home", "terminal", opens(HOME)],
      [
        "Terminal: Phone pairing",
        "terminal",
        opens(TendyId.spelled("t-pairing")),
      ],
    ]);
    expect(
      sectionsOf("shell phone")
        .find((section) => section.label === "Terminals")!
        .rows.map((row) => row.label),
    ).toEqual(["Terminal: Phone pairing"]);
    expect(
      [drawn(""), drawn("phone")].flat().map(([label]) => label),
    ).not.toContain("Terminals");
  });

  test("an archived Tendy is found by what was typed and offered to restore and open; nothing typed lists none", () => {
    const [archived] = sectionsOf("old migration");
    expect(archived!.label).toBe("Archived");
    expect(archived!.rows.map((row) => [row.label, row.sub, row.run])).toEqual([
      [
        "Old migration",
        "Restore and open archived Workers",
        {
          kind: "restore",
          tendy: TendyId.spelled("t-old"),
          name: "Old migration",
        },
      ],
    ]);
    expect(drawn("schema")).toEqual([["Archived", ["Old migration"]]]);
    expect(drawn("").some(([label]) => label === "Archived")).toBe(false);
  });

  test("an archived line whose earlier life was not kept is not offered", () => {
    expect(drawn("migration")).toEqual([["Archived", ["Old migration"]]]);
    expect(drawn("lost migration")).toEqual([]);
  });

  test("the Archived section lists at most five", () => {
    const many = Array.from({ length: 8 }, (_, at) =>
      archivedLine(`t-shelf-${at}`, `Shelved ${at}`, null, true),
    );
    expect(
      sectionsOf("shelved", { ...world(), archived: many })[0]!.rows,
    ).toHaveLength(5);
  });

  test("the Archived section comes last, however well it matched", () => {
    expect(
      drawn("bill", {
        ...world(),
        archived: [archivedLine("t-off", "Bill paid", null, true)],
      }),
    ).toEqual([
      ["Tendies", ["Billing rewrite", "Billing retries"]],
      ["Archived", ["Bill paid"]],
    ]);
  });

  test("a row found by something other than its name keeps its sub line as it is, and its id is never drawn", () => {
    expect(sectionsOf("schema")[0]!.rows.map((row) => row.sub)).toEqual([
      "Restore and open archived Workers",
    ]);
    const [found] = sectionsOf("t-pairing");
    expect(found!.rows.map((row) => [row.label, row.sub])).toEqual([
      ["Phone pairing", "Workers in Home"],
    ]);
  });

  test("the label carries its matched letters as parts", () => {
    expect(sectionsOf("billing re")[0]!.rows[0]!.parts).toEqual([
      { text: "Billing", matched: true },
      { text: " ", matched: false },
      { text: "re", matched: true },
      { text: "write", matched: false },
    ]);
    expect(sectionsOf("")[1]!.rows[1]!.parts).toEqual([
      { text: "Billing rewrite", matched: false },
    ]);
  });
});

describe("the palette's order", () => {
  test("with nothing typed, what was run before leads as Recent, newest first, and is not listed twice", () => {
    const history = paletteHistoryOf(
      runs(
        ["tendy-t-pairing", "", 30],
        ["tendy-t-retries", "", 5],
        ["tendy-t-gone", "", 1],
      ),
    );
    expect(drawn("", world(history))).toEqual([
      ["Recent", ["Billing retries", "Phone pairing"]],
      [
        "Actions",
        [
          "New Tendy",
          "Archive",
          "Health",
          "Split right",
          "Open in its own window",
        ],
      ],
      ["Tendies", ["Home", "Billing rewrite"]],
    ]);
  });

  test("with nothing typed, rows keep the order they are listed in, however often an action was run", () => {
    const history = paletteHistoryOf(
      runs(
        ...Array.from({ length: 4 }, (_, at) => ["archive", "", at] as const),
      ),
    );
    expect(drawn("", world(history))).toEqual(drawn(""));
  });

  test("a query that was answered with one Tendy before puts that Tendy first among equal matches", () => {
    expect(drawn("billing")).toEqual([
      ["Tendies", ["Billing rewrite", "Billing retries"]],
    ]);
    expect(
      drawn(
        "billing",
        world(paletteHistoryOf(runs(["tendy-t-retries", "billing", 1]))),
      ),
    ).toEqual([["Tendies", ["Billing retries", "Billing rewrite"]]]);
  });

  test("the query that picked a row in the last 21 days puts it first in its class, ahead of a frequent row", () => {
    const frequent = runs(
      ["tendy-t-rewrite", "", 0],
      ["tendy-t-rewrite", "", 0],
      ["tendy-t-rewrite", "", 0],
    );
    const picked = (daysAgo: number) =>
      world(
        paletteHistoryOf([
          ...frequent,
          ...runs(["tendy-t-retries", "billing ", (daysAgo * DAY) / MINUTE]),
        ]),
      );
    expect(drawn("billing", picked(1))).toEqual([
      ["Tendies", ["Billing retries", "Billing rewrite"]],
    ]);
    expect(drawn("billing", picked(22))).toEqual([
      ["Tendies", ["Billing rewrite", "Billing retries"]],
    ]);
  });

  test("typing ranks the row run often first within its match class", () => {
    const history = paletteHistoryOf(
      runs(["tendy-t-retries", "", 0], ["tendy-t-retries", "", 60]),
    );
    expect(drawn("billing", world(history))).toEqual([
      ["Tendies", ["Billing retries", "Billing rewrite"]],
    ]);
  });

  test("the lift fades: the same uses 30 days older no longer lift a weaker match past a stronger one", () => {
    const held = world();
    const at = {
      ...held,
      data: {
        ...held.data,
        tendies: [
          home,
          worker("t-beta", "Deploy beta"),
          worker("t-fast", "Fast deploy"),
        ],
      },
    };
    const used = (daysAgo: number) =>
      paletteHistoryOf(
        runs(
          ...Array.from(
            { length: 5 },
            () => ["tendy-t-fast", "", (daysAgo * DAY) / MINUTE] as const,
          ),
        ),
      );
    expect(drawn("deploy", { ...at, history: used(0) })).toEqual([
      ["Tendies", ["Fast deploy", "Deploy beta"]],
    ]);
    expect(drawn("deploy", { ...at, history: used(30) })).toEqual([
      ["Tendies", ["Deploy beta", "Fast deploy"]],
    ]);
  });

  test("the section with the closest match leads: a Tendy named by what was typed comes before an action that only mentions it", () => {
    expect(
      drawn("retries", { ...world(), onScreen: TendyId.spelled("t-retries") }),
    ).toEqual([
      ["Tendies", ["Billing retries"]],
      ["Actions", ["New Tendy", "Split right", "Open in its own window"]],
    ]);
  });

  test("a Tendy's exact name lists only that Tendy, and so does its id", () => {
    expect(drawn("billing rewrite")).toEqual([
      ["Tendies", ["Billing rewrite"]],
    ]);
    expect(drawn("BILLING REWRITE")).toEqual([
      ["Tendies", ["Billing rewrite"]],
    ]);
    expect(drawn("t-pairing")).toEqual([["Tendies", ["Phone pairing"]]]);
  });

  test("'>' lists actions only, with the rest of what was typed", () => {
    expect(drawn(">")).toEqual([
      [
        "Actions",
        [
          "New Tendy",
          "Archive",
          "Health",
          "Split right",
          "Open in its own window",
        ],
      ],
    ]);
    expect(drawn("> new")).toEqual([["Actions", ["New Tendy"]]]);
    for (const query of ["start", "start a tendy", "new garden", "new Tendy"]) {
      expect(drawn(`> ${query}`)[0]?.[1][0]).toBe("New Tendy");
    }
    expect(drawn("> billing")).toEqual([]);
  });

  test("'>' lists actions alone, even when something was run before", () => {
    expect(
      drawn(">", world(paletteHistoryOf(runs(["tendy-t-pairing", "", 1])))),
    ).toEqual([
      [
        "Actions",
        [
          "New Tendy",
          "Archive",
          "Health",
          "Split right",
          "Open in its own window",
        ],
      ],
    ]);
  });
});

describe("what was run before", () => {
  test("keeps the newest runs, at most as many as it holds", () => {
    const full = Array.from({ length: PALETTE_RUNS_KEPT }, (_, at) => ({
      row: `row-${at}`,
      query: "",
      at,
    }));
    const kept = withRun(full, {
      row: "newest",
      query: "",
      at: PALETTE_RUNS_KEPT,
    });
    expect(kept).toHaveLength(PALETTE_RUNS_KEPT);
    expect(kept[0]!.row).toBe("row-1");
    expect(kept.at(-1)!.row).toBe("newest");
  });

  test("a row's uses are newest first, and a query remembers the row it last picked", () => {
    expect(
      paletteHistoryOf([
        { row: "a", query: "Bill ", at: 1 },
        { row: "b", query: "bill", at: 2 },
        { row: "a", query: "", at: 3 },
      ]),
    ).toEqual({
      rows: [
        { row: "a", uses: [3, 1] },
        { row: "b", uses: [2] },
      ],
      picks: [{ query: "bill", row: "b", at: 2 }],
    });
  });
});

test("a PR number typed lists the Tendies that name it and never a number one digit off (R-714)", () => {
  const numbered: PaletteWorld = {
    ...world(),
    data: {
      ...world().data,
      tendies: [
        home,
        worker("t-overview", "EX-7411 overview table · PR #4455"),
        worker("t-holds", "#3455 settle holds"),
        worker("t-blueprint", "#4459 blueprint covers holds"),
      ],
    },
  };
  expect(drawn("4455", numbered)).toEqual([
    ["Tendies", ["EX-7411 overview table · PR #4455"]],
  ]);
});

describe("a Tendy found by what a toolkit says it is known by", () => {
  const LINK = "https://github.com/acme/shop/pull/1234";
  const fixer: Tendy = {
    ...worker("t-ash", "Ash"),
    knownBy: ["Holds acme/shop #1234", LINK],
  };
  const holding: PaletteWorld = {
    ...world(),
    data: {
      ...world().data,
      tendies: [home, fixer, worker("t-pairing", "Phone pairing")],
    },
  };
  const found = (query: string) =>
    sectionsOf(query, holding).flatMap((section) =>
      section.rows.map((row) => [row.label, row.sub]),
    );

  test("a PR number, with or without its #, finds the Tendy holding it, and the line under it says why", () => {
    expect([found("1234"), found("#1234")]).toEqual([
      [["Ash", "Holds acme/shop #1234"]],
      [["Ash", "Holds acme/shop #1234"]],
    ]);
  });

  test("a pull request's link pasted in finds the Tendy holding it", () => {
    expect(found(LINK)).toEqual([["Ash", LINK]]);
  });

  test("a Tendy found by its own name keeps its usual line", () => {
    expect(found("ash")).toEqual([["Ash", "Workers in Home"]]);
  });

  test("a number one digit off finds nothing", () => {
    expect(found("1235")).toEqual([]);
  });
});

test("through a door that offers no spawning, archive, health or terminal, the palette jumps to gardens and Tendies alone and says so", () => {
  const door: PaletteWorld = {
    ...world(),
    archived: [],
    offered: offeredBy(
      (name) => PHONE_CALLS.has(name) && name !== "tendies.start",
    ),
    arrange: { split: false, window: false },
  };
  expect([
    paletteView("", door).placeholder,
    drawn("", door).map(([label]) => label),
    drawn("term", door),
    drawn("arch", door),
  ]).toEqual(["A Tendy's name", ["Tendies"], [], []]);
});

test("through a paired phone's door the palette starts a Tendy too, and still offers no archive, health or terminal", () => {
  const phone: PaletteWorld = {
    ...world(),
    archived: [],
    offered: offeredBy((name) => PHONE_CALLS.has(name)),
    arrange: { split: false, window: false },
  };
  expect([
    paletteView("", phone).placeholder === paletteView("", world()).placeholder,
    drawn("new tendy", phone),
    drawn("term", phone),
    drawn("arch", phone),
  ]).toEqual([true, [["Actions", ["New Tendy"]]], [], []]);
});

describe("settings in the palette", () => {
  const listed = (
    id: string,
    label: string,
    heading: string,
    job: TendJob,
    control: ListedSetting["setting"]["control"],
  ): ListedSetting => ({
    setting: {
      id: SettingId.spelled(id),
      path: [],
      label,
      value: null,
      control,
    },
    heading,
    job: tendJobListed(job),
    chosen: false,
    from: { kind: "default" },
    above: { kind: "default" },
    passes: null,
    aboveValue: null,
    default: null,
    items: null,
    critical: null,
  });
  const SPENT = listed(
    "models.spent",
    "Errors that mean a key is spent",
    "Models",
    "models",
    {
      kind: "list",
      titledBy: "status",
      shows: [],
      starts: { status: 0 },
      fields: [
        {
          path: ["status"],
          label: "Status",
          control: { kind: "count", least: 100, most: 599 },
          when: null,
        },
      ],
    },
  );
  const OWN = listed(
    "code.own",
    "Your folder of toolkits/ and roles/",
    "Tend",
    "gardens",
    { kind: "text", trims: true },
  );
  const holding: PaletteWorld = {
    ...world(),
    settings: [
      { listed: SPENT, where: "Home" },
      { listed: OWN, where: "This machine" },
    ],
  };

  test("a word finds a setting with settings.read's own matcher, by its label, a list field's label or its id, named with its section and where it is kept, and opens it", () => {
    const found = (query: string) =>
      sectionsOf(query, holding)
        .filter((section) => section.label === "Settings")
        .flatMap((section) =>
          section.rows.map((row) => [row.label, row.sub, row.run] as const),
        );
    expect([
      found("spent"),
      found("status"),
      found("code.own"),
      found("budget"),
    ]).toEqual([
      [
        [
          "Errors that mean a key is spent",
          "Home (Programs and models)",
          { kind: "setting", id: SettingId.spelled("models.spent") },
        ],
      ],
      [
        [
          "Errors that mean a key is spent",
          "Home (Programs and models)",
          { kind: "setting", id: SettingId.spelled("models.spent") },
        ],
      ],
      [
        [
          "Your folder of toolkits/ and roles/",
          "This machine (Roles and toolkits)",
          { kind: "setting", id: SettingId.spelled("code.own") },
        ],
      ],
      [],
    ]);
  });

  test("a setting listed by a Tend that names its job in other words is named by the topic the page here shows", () => {
    const older: PaletteWorld = {
      ...holding,
      settings: [
        {
          listed: { ...OWN, job: { ...OWN.job, name: "Gardens and roles" } },
          where: "devbox",
        },
      ],
    };
    expect(
      sectionsOf("code.own", older)
        .flatMap((section) => section.rows)
        .map((row) => row.sub),
    ).toEqual(["devbox (Roles and toolkits)"]);
  });

  test("with nothing typed the palette lists no settings", () => {
    expect(drawn("", holding).map(([label]) => label)).not.toContain(
      "Settings",
    );
  });
});

describe("a phone's own settings in the palette", () => {
  const phone: PaletteWorld = {
    ...world(),
    archived: [],
    offered: offeredBy((name) => PHONE_CALLS.has(name)),
    arrange: { split: false, window: false },
  };
  const native: DeviceSettings = {
    kind: "own",
    title: "This phone",
    native: true,
    assistant: true,
  };
  const settingRows = (query: string, device: DeviceSettings) =>
    withDeviceSettings(paletteView(query, phone), query, device)
      .sections.filter((section) => section.label === "Settings")
      .flatMap((section) =>
        section.rows.map((row) => [row.label, row.sub, row.run] as const),
      );

  test("alerts, the widget, the bubble and the pairing each find the row on this phone's settings that holds them", () => {
    expect([
      settingRows("alerts", native),
      settingRows("widget", native),
      settingRows("bubble", native).map(([label]) => label),
      settingRows("pairing", native).map(([label]) => label),
    ]).toEqual([
      [
        [
          "Alerts",
          "This phone",
          { kind: "setting", id: DEVICE_SETTING.alerts },
        ],
      ],
      [
        [
          "Tendy the widget and bubble open",
          "This phone",
          { kind: "setting", id: DEVICE_SETTING.opens },
        ],
      ],
      ["Tendy the widget and bubble open", "Tendy bubble"],
      ["Pairing"],
    ]);
  });

  test("without the phone's own app only the pairing is found, and it is named for the device", () => {
    const relay: DeviceSettings = {
      kind: "own",
      title: "This iPad",
      native: false,
      assistant: false,
    };
    expect([
      settingRows("alerts", relay),
      settingRows("pairing", relay),
    ]).toEqual([
      [],
      [
        [
          "Pairing",
          "This iPad",
          { kind: "setting", id: DEVICE_SETTING.pairing },
        ],
      ],
    ]);
  });

  test("the assistant is found where the phone can have one, and nowhere else", () => {
    const labels = (assistant: boolean) =>
      settingRows("microphone", { ...native, assistant }).map(
        ([label]) => label,
      );
    expect([labels(true), labels(false)]).toEqual([["Assistant"], []]);
  });

  test("nothing typed, '>' or a window's palette adds no device settings", () => {
    const window = paletteView("alerts", world());
    expect([
      settingRows("", native),
      settingRows("> alerts", native),
      withDeviceSettings(window, "alerts", EVERY_SETTING),
    ]).toEqual([[], [], window]);
  });
});
