import { describe, expect, test } from "bun:test";

import {
  RoleId,
  TendyId,
  ToolkitId,
  type RoleInfo,
} from "../../../../packages/protocol/src/index";
import { defineRole } from "../../../../packages/tend/src/role";
import type { Role } from "../../../../packages/tend/src/role";
import { carriersIn, type Garden } from "./carriers";

const roleOf = (
  id: string,
  tools: readonly string[],
  carries: readonly string[],
): Role =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries,
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const ROLES = [
  roleOf("builder", ["reviewers.read"], []),
  roleOf("tidier", [], ["reviewers"]),
  roleOf("lighter", ["lamp.on"], []),
  roleOf("pull-reviewer", ["reviewers.read"], []),
];

const NAMES: Readonly<Record<string, string>> = {
  builder: "Builder",
  tidier: "Tidier",
  lighter: "Lighter",
  "pull-reviewer": "Pull reviewer",
};

const code = {
  role: (id: RoleId) => ROLES.find((role) => role.id === id) ?? null,
  roles: () =>
    ROLES.map((role): RoleInfo => ({
      id: role.id,
      name: NAMES[role.id]!,
      palette: role.palette,
      offeredFirst: role.offeredFirst,
      pickable: true,
      worksIn: "folder",
    })),
  toolkit: (id: ToolkitId) =>
    id === "reviewers" ? ({ name: "Reviewers" } as never) : null,
};

const LINE = {
  name: "Reviewers",
  toolkits: [ToolkitId.spelled("reviewers")],
  roles: [RoleId.spelled("pull-reviewer")],
};

const garden = (
  id: string,
  name: string,
  role: string,
  kept: Garden["kept"],
): Garden => ({
  entry: { id: TendyId.spelled(id), name, role: RoleId.spelled(role) },
  kept,
});

describe("who carries a plugin's toolkits, said before it is removed", () => {
  test("a role of yours that carries its toolkit in its own tools, a garden's setting that does, and a Tendy running on a role it brings are each named; the plugin's own roles are not counted as carriers", () => {
    const kitchen = garden("kitchen", "Kitchen", "gardener", [
      {
        at: TendyId.spelled("kitchen"),
        role: RoleId.spelled("lighter"),
        toolkit: ToolkitId.spelled("reviewers"),
      },
    ]);
    const sorter = garden("sorter", "Sorter", "pull-reviewer", []);
    expect(carriersIn(code, [kitchen, sorter], LINE)).toEqual([
      "The role Builder carries Reviewers in its own tools.",
      "The role Tidier carries Reviewers in its own tools.",
      "In the garden Kitchen, Lighter carries Reviewers.",
      "The Tendy Sorter runs on the role Pull reviewer, which Reviewers brings.",
    ]);
  });

  test("with no carrier at all it names none", () => {
    expect(
      carriersIn(
        {
          ...code,
          roles: () => code.roles().filter((role) => role.id === "lighter"),
        },
        [garden("kitchen", "Kitchen", "gardener", [])],
        LINE,
      ),
    ).toEqual([]);
  });
});
