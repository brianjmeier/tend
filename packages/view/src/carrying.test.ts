import { describe, expect, test } from "bun:test";

import {
  RoleId,
  TendyId,
  ToolkitId,
  type Carrying,
  type Json,
  type RolesCarried,
} from "../../protocol/src/index";
import {
  carryAdded,
  carryOf,
  proposedCarry,
  carryRemoved,
  type CarriedReading,
} from "./carrying";

const HOME = TendyId.spelled("t-home");
const HERE = TendyId.spelled("t-outer");
const FIXER = RoleId.spelled("fixer");
const BUILDER = RoleId.spelled("builder");
const ROLES = [
  { id: BUILDER, name: "Builder" },
  { id: FIXER, name: "Fixer" },
];
const PR = ToolkitId.spelled("pr");
const FOLLOW = ToolkitId.spelled("follow-ups");
const GREETING = ToolkitId.spelled("greeting");

const nameOf = (at: TendyId): string => (at === HOME ? "Home" : "Outer");

const NAMES: Readonly<Record<string, string>> = {
  pr: "Pull requests",
  "follow-ups": "Follow-ups",
  greeting: "Greeting",
  clock: "Clock",
};

const carriedBy = (
  role: RoleId,
  toolkit: ToolkitId,
  from: Carrying["from"],
  fault: Carrying["fault"],
): Carrying => ({
  role,
  toolkit,
  name: NAMES[toolkit] ?? toolkit,
  from,
  fault,
});

const READ: RolesCarried = {
  roles: ROLES,
  carriable: [
    { id: PR, name: "Pull requests", from: "tend" },
    { id: FOLLOW, name: "Follow-ups", from: "tend" },
    { id: GREETING, name: "Greeting", from: "yours" },
  ],
  carried: [
    carriedBy(FIXER, PR, { kind: "role" }, null),
    carriedBy(FIXER, FOLLOW, { kind: "garden", at: HERE, also: [] }, null),
    carriedBy(FIXER, GREETING, { kind: "garden", at: HOME, also: [] }, null),
  ],
};

const read = (carried: RolesCarried): CarriedReading => ({
  kind: "read",
  carried,
});

describe("what each role carries in a garden, as rows", () => {
  test("each role that carries anything is a row, and each toolkit says where it comes from: its role always, a garden above that removes it there, or here, which removes it here", () => {
    const view = carryOf(read(READ), HERE, nameOf, null);
    if (view.kind !== "read") throw new Error(view.kind);
    expect([
      view.none,
      view.rows.map((row) => [
        row.name,
        row.gone,
        row.lines.map((line) => [
          line.name,
          line.words,
          line.fault,
          line.removes,
        ]),
      ]),
    ]).toEqual([
      null,
      [
        [
          "Fixer",
          null,
          [
            ["Pull requests", "Fixer always carries it", null, null],
            [
              "Follow-ups",
              "Added here",
              null,
              { role: FIXER, toolkit: FOLLOW },
            ],
            ["Greeting", "Added in Home: remove it there", null, null],
          ],
        ],
      ],
    ]);
  });

  test("a pair kept here and in a garden above says both, and its Remove takes this garden's alone", () => {
    const both: RolesCarried = {
      ...READ,
      carried: [
        carriedBy(
          FIXER,
          FOLLOW,
          { kind: "garden", at: HERE, also: [HOME] },
          null,
        ),
      ],
    };
    const view = carryOf(read(both), HERE, nameOf, null);
    if (view.kind !== "read") throw new Error(view.kind);
    expect(
      view.rows[0]!.lines.map((line) => [line.words, line.removes]),
    ).toEqual([["Added here and in Home", { role: FIXER, toolkit: FOLLOW }]]);
  });

  test("a toolkit is offered to a role only while that role carries it nowhere, by its name, and one from the person's folder says so", () => {
    const fewer: RolesCarried = {
      ...READ,
      carried: [carriedBy(FIXER, PR, { kind: "role" }, null)],
    };
    const view = carryOf(read(fewer), HERE, nameOf, null);
    if (view.kind !== "read") throw new Error(view.kind);
    expect(view.rows.map((row) => [row.name, row.adds])).toEqual([
      [
        "Fixer",
        {
          kind: "offers",
          offers: [
            { toolkit: FOLLOW, label: "Follow-ups" },
            { toolkit: GREETING, label: "Greeting, from your folder" },
          ],
        },
      ],
    ]);
  });

  test("roles are named and offered as the machine keeping the garden has them, a role a toolkit starts as well as one a person starts", () => {
    const greeter = RoleId.spelled("greeter");
    const kept: RolesCarried = {
      ...READ,
      roles: [...ROLES, { id: greeter, name: "Greeter" }],
      carried: [
        carriedBy(greeter, PR, { kind: "garden", at: HERE, also: [] }, null),
      ],
    };
    const view = carryOf(read(kept), HERE, nameOf, null);
    if (view.kind !== "read") throw new Error(view.kind);
    expect([
      view.rows.map((row) => row.name),
      view.roles.map((one) => one.label),
    ]).toEqual([["Greeter"], ["Builder", "Fixer"]]);
  });

  test("two toolkits offered under the same name each say their id after it", () => {
    const twins: RolesCarried = {
      ...READ,
      carriable: [
        ...READ.carriable,
        {
          id: ToolkitId.spelled("pr-mine"),
          name: "Pull requests",
          from: "yours",
        },
      ],
      carried: [],
    };
    const view = carryOf(read(twins), HERE, nameOf, FIXER);
    if (view.kind !== "read") throw new Error(view.kind);
    const adds = view.rows[0]!.adds;
    expect(
      adds.kind === "offers"
        ? adds.offers.map((offer) => offer.label)
        : adds.kind,
    ).toEqual([
      "Follow-ups",
      "Greeting, from your folder",
      "Pull requests (pr)",
      "Pull requests (pr-mine), from your folder",
    ]);
  });

  test("with nothing left to offer a role, its row says so instead", () => {
    const view = carryOf(read(READ), HERE, nameOf, null);
    if (view.kind !== "read") throw new Error(view.kind);
    expect(view.rows[0]!.adds).toEqual({
      kind: "none",
      words: "Fixer carries every toolkit there is to carry here.",
    });
  });

  test("a role with no row yet is offered for adding, and once chosen it is a row with no toolkit and the toolkits it can carry", () => {
    const before = carryOf(read(READ), HERE, nameOf, null);
    const chosen = carryOf(read(READ), HERE, nameOf, BUILDER);
    if (before.kind !== "read" || chosen.kind !== "read")
      throw new Error("not read");
    expect([
      before.roles,
      chosen.roles,
      chosen.rows.map((row) => [
        row.name,
        row.lines.length,
        row.adds.kind === "offers"
          ? row.adds.offers.map((offer) => offer.label)
          : row.adds.kind,
      ]),
    ]).toEqual([
      [{ role: BUILDER, label: "Builder" }],
      [],
      [
        [
          "Builder",
          0,
          ["Follow-ups", "Greeting, from your folder", "Pull requests"],
        ],
        ["Fixer", 3, "none"],
      ],
    ]);
  });

  test("a pair naming a role or a toolkit no longer loaded, or one every role holds, says so in words and is removed where it was added, naming a role no longer loaded as a person writes it", () => {
    const owl = RoleId.spelled("night-owl");
    const dusk = ToolkitId.spelled("dusk");
    const clock = ToolkitId.spelled("clock");
    const gone: RolesCarried = {
      ...READ,
      carried: [
        carriedBy(
          FIXER,
          dusk,
          { kind: "garden", at: HERE, also: [] },
          "toolkit",
        ),
        carriedBy(FIXER, clock, { kind: "garden", at: HOME, also: [] }, "base"),
        carriedBy(owl, PR, { kind: "garden", at: HERE, also: [] }, "role"),
      ],
    };
    const view = carryOf(read(gone), HERE, nameOf, null);
    if (view.kind !== "read") throw new Error(view.kind);
    expect(
      view.rows.map((row) => [
        row.name,
        row.gone,
        row.adds.kind,
        row.lines.map((line) => [line.name, line.fault, line.removes !== null]),
      ]),
    ).toEqual([
      [
        "Fixer",
        null,
        "offers",
        [
          ["dusk", "No toolkit called dusk is loaded now.", true],
          ["Clock", "Every role has Clock already.", false],
        ],
      ],
      [
        "Night owl",
        "No role called Night owl is loaded now.",
        "gone",
        [["Pull requests", null, true]],
      ],
    ]);
  });

  test("a pair added here that the role's own file already carries is its own line, saying so, and is removed here", () => {
    const twice: RolesCarried = {
      ...READ,
      carried: [
        carriedBy(FIXER, PR, { kind: "role" }, null),
        carriedBy(FIXER, PR, { kind: "garden", at: HERE, also: [] }, "always"),
      ],
    };
    const view = carryOf(read(twice), HERE, nameOf, null);
    if (view.kind !== "read") throw new Error(view.kind);
    expect(
      view.rows[0]!.lines.map((line) => [
        line.name,
        line.words,
        line.fault,
        line.removes,
      ]),
    ).toEqual([
      ["Pull requests", "Fixer always carries it", null, null],
      [
        "Pull requests",
        "Added here",
        "Fixer always carries it, so adding it here changes nothing.",
        { role: FIXER, toolkit: PR },
      ],
    ]);
  });

  test("while it is read, when it is refused, and when no role row is drawn at all, it says so", () => {
    const own: RolesCarried = {
      ...READ,
      carried: [carriedBy(FIXER, PR, { kind: "role" }, null)],
    };
    const empty: RolesCarried = { ...READ, carried: [] };
    const ownView = carryOf(read(own), HERE, nameOf, null);
    const emptyView = carryOf(read(empty), HERE, nameOf, null);
    expect([
      carryOf({ kind: "reading" }, HERE, nameOf, null),
      carryOf(
        { kind: "refused", why: "the link to devbox is down" },
        HERE,
        nameOf,
        null,
      ),
    ]).toEqual([
      { kind: "reading", words: "Reading what each role carries here." },
      { kind: "refused", words: "the link to devbox is down" },
    ]);
    expect([
      ownView.kind === "read" ? [ownView.none, ownView.rows.length] : null,
      emptyView.kind === "read"
        ? [emptyView.none, emptyView.rows.length]
        : null,
    ]).toEqual([
      [null, 1],
      ["No toolkit is added to a role here.", 0],
    ]);
  });

  test("adding writes one more pair after those kept here, and removing takes every copy of that pair alone, leaving the rest as they were kept", () => {
    const kept: readonly Json[] = [
      { role: "fixer", toolkit: "follow-ups" },
      { role: "builder", toolkit: "pr", note: "kept before" },
      { role: "fixer", toolkit: "follow-ups" },
    ];
    expect(carryAdded(kept, { role: BUILDER, toolkit: GREETING })).toEqual([
      ...kept,
      { role: "builder", toolkit: "greeting" },
    ]);
    expect(carryRemoved(kept, { role: FIXER, toolkit: FOLLOW })).toEqual([
      { role: "builder", toolkit: "pr", note: "kept before" },
    ]);
  });
});

test("the role proposal displays unapproved additions and removals and keeps inherited toolkits", () => {
  const shown = carryOf(
    proposedCarry(read(READ), HERE, [{ role: BUILDER, toolkit: GREETING }]),
    HERE,
    nameOf,
    null,
  );
  if (shown.kind !== "read") throw new Error(shown.words);
  expect(shown.rows.map((r) => [r.role, r.lines.map((l) => l.name)])).toEqual([
    [BUILDER, ["Greeting"]],
    [FIXER, ["Pull requests", "Greeting"]],
  ]);
  expect(shown.rows[0]?.lines[0]?.removes).toEqual({
    role: BUILDER,
    toolkit: GREETING,
  });
  expect(shown.rows[1]?.lines[1]?.removes).toBeNull();
  expect(READ.carried[1]?.toolkit).toBe(FOLLOW);
});
