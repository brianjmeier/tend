import { describe, expect, test } from "bun:test";

import {
  ComponentId,
  RoleId,
  TendyId,
  ToolkitId,
  type RoleBoard,
  type RolesStarted,
} from "../../protocol/src/index";
import { startPicked, startRemoved, startsOf, type StartRow } from "./starting";

const HERE = TendyId.spelled("t-outer");
const HOME = TendyId.spelled("t-home");
const BUILDER = RoleId.spelled("builder");
const FIXER = RoleId.spelled("fixer");
const component = (id: string): ComponentId => ComponentId.spelled(id);
const nameOf = (at: TendyId): string => (at === HOME ? "Home" : "Outer");
const BOARD_KIT: RolesStarted["kits"][number] = {
  id: ToolkitId.spelled("board"),
  name: "Board",
  from: "tend",
  components: ["board.home", "board.garden", "board.blank"].map(component),
};
const ROLES: RolesStarted["roles"] = [
  { id: BUILDER, name: "Builder" },
  { id: FIXER, name: "Fixer" },
];

const read = (started: readonly RoleBoard[], kits: RolesStarted["kits"]) =>
  ({ kind: "read", started: { roles: ROLES, kits, started } }) as const;

const rowOf = (
  started: readonly RoleBoard[],
  kits: RolesStarted["kits"],
  role: RoleId,
): StartRow => {
  const view = startsOf(read(started, kits), HERE, nameOf, role);
  if (view.kind !== "read") throw new Error(view.kind);
  const row = view.rows.find((one) => one.role === role);
  if (row === undefined) throw new Error(`no row for ${role}`);
  return row;
};

const pair = (role: string, id: string) => ({ role, component: id });

describe("which pair kept here a pick or a remove stands for", () => {
  const twoHere: RoleBoard = {
    role: BUILDER,
    component: component("board.home"),
    from: { kind: "garden", at: HERE },
    skipped: [
      {
        component: component("greeting.desk"),
        at: HERE,
        why: "no loaded toolkit declares greeting.desk: its toolkit is gone, or the folder that holds it was refused",
      },
    ],
    kept: [
      { component: component("greeting.desk"), at: HERE },
      { component: component("board.home"), at: HERE },
    ],
  };
  const kept = [
    pair("builder", "greeting.desk"),
    pair("fixer", "board.blank"),
    pair("builder", "board.home"),
  ];

  test("with two pairs for a role kept here, a pick replaces the one in use, in its place, and keeps the other and every other role's", () => {
    const row = rowOf([twoHere], [BOARD_KIT], BUILDER);
    expect([row.word, row.replaces]).toEqual([
      "Board · home",
      { role: BUILDER, component: component("board.home"), nth: 1 },
    ]);
    expect(
      startPicked(kept, BUILDER, component("board.garden"), row.replaces),
    ).toEqual([
      pair("builder", "greeting.desk"),
      pair("fixer", "board.blank"),
      pair("builder", "board.garden"),
    ]);
  });

  test("with none of a role's pairs here in use, a pick replaces the first kept here; with none kept here it is added after the rest", () => {
    const passed: RoleBoard = {
      ...twoHere,
      component: component("board.garden"),
      from: { kind: "role" },
      skipped: twoHere.kept.map((one) => ({ ...one, why: "gone" })),
    };
    const row = rowOf([passed], [], BUILDER);
    expect(row.replaces).toEqual({
      role: BUILDER,
      component: component("greeting.desk"),
      nth: 0,
    });
    expect(
      startPicked(kept, BUILDER, component("board.blank"), row.replaces),
    ).toEqual([
      pair("builder", "board.blank"),
      pair("fixer", "board.blank"),
      pair("builder", "board.home"),
    ]);
    expect(startPicked(kept, FIXER, component("board.home"), null)).toEqual([
      ...kept,
      pair("fixer", "board.home"),
    ]);
  });

  test("two identical pairs kept here are two lines with keys of their own, and removing one removes exactly that one", () => {
    const twins: RoleBoard = {
      role: BUILDER,
      component: component("board.home"),
      from: { kind: "garden", at: HERE },
      skipped: [],
      kept: [
        { component: component("board.home"), at: HERE },
        { component: component("board.home"), at: HERE },
        { component: component("board.home"), at: HOME },
      ],
    };
    const row = rowOf([twins], [BOARD_KIT], BUILDER);
    const twinned = [
      pair("builder", "board.home"),
      pair("fixer", "board.blank"),
      pair("builder", "board.home"),
    ];
    expect(row.lines.map((line) => [line.at, line.removes])).toEqual([
      [HERE, { role: BUILDER, component: component("board.home"), nth: 0 }],
      [HERE, { role: BUILDER, component: component("board.home"), nth: 1 }],
      [HOME, null],
    ]);
    expect(startRemoved(twinned, row.lines[1]!.removes!)).toEqual([
      pair("builder", "board.home"),
      pair("fixer", "board.blank"),
    ]);
  });

  test("a remove whose pair is no longer where it was kept removes nothing", () => {
    expect(
      startRemoved(kept, {
        role: BUILDER,
        component: component("board.garden"),
        nth: 1,
      }),
    ).toEqual(kept);
  });
});

describe("how a role's pairs are drawn", () => {
  test("one pair to show is the role's own line, with no lines under it; two or more are lines", () => {
    const one: RoleBoard = {
      role: BUILDER,
      component: component("board.home"),
      from: { kind: "garden", at: HOME },
      skipped: [],
      kept: [{ component: component("board.home"), at: HOME }],
    };
    const row = rowOf([one], [BOARD_KIT], BUILDER);
    expect([
      row.word,
      row.head?.words,
      row.head?.removes,
      row.lines.length,
    ]).toEqual(["Board · home", "Chosen in Home: change it there", null, 0]);
  });

  test("two toolkits of one name are each named with their id", () => {
    const mine = {
      id: ToolkitId.spelled("board-mine"),
      name: "Board",
      from: "yours",
      components: [component("board-mine.wide")],
    } as const;
    const row = rowOf([], [BOARD_KIT, mine], BUILDER);
    expect(row.picks.flat().map((one) => one.label)).toEqual([
      "Board (board) · home",
      "Board (board) · garden",
      "Board (board) · blank",
      "Board (board-mine), from your folder · wide",
    ]);
  });
});
