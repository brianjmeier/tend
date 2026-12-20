import { describe, expect, test } from "bun:test";

import {
  RoleId,
  type FolderNames,
} from "../../../../packages/protocol/src/index";
import type { CodeState, FolderLine } from "./index";
import { yoursOf } from "./yours";

const hereOf = (asked: readonly string[], state: CodeState) =>
  yoursOf(asked, state, "here", []);

const SINCE = "2026-11-22T10:00:00.000Z";

const NOTHING: FolderNames = { roles: [], toolkits: [] };

const LIGHTER: FolderNames = {
  roles: [RoleId.spelled("lighter")],
  toolkits: ["Lamp"],
};

const shipped: FolderLine = {
  folder: { kind: "shipped", path: "/code" },
  kind: "current",
  notes: [],
  refused: [],
  holds: { roles: [RoleId.spelled("gardener")], toolkits: [] },
  toolkits: [],
};

const stateOf = (
  kind: CodeState["kind"],
  folders: readonly FolderLine[],
): CodeState => ({ kind, since: SINCE, folders: [shipped, ...folders] });

describe("your folder, read from what the daemon was asked and what its loader holds", () => {
  test("with no folder asked for, it is unnamed, whatever the loader still holds", () => {
    expect(
      hereOf(
        ["/code"],
        stateOf("current", [
          {
            folder: { kind: "yours", path: "/mine" },
            kind: "current",
            notes: [],
            refused: [],
            holds: LIGHTER,
            toolkits: [],
          },
        ]),
      ),
    ).toEqual({ kind: "unnamed", from: "here" });
  });

  test("a folder asked for that the loader has not read yet, or while it builds, is loading", () => {
    expect([
      hereOf(["/code", "/mine"], stateOf("current", [])),
      hereOf(
        ["/code", "/other"],
        stateOf("current", [
          {
            folder: { kind: "yours", path: "/mine" },
            kind: "current",
            notes: [],
            refused: [],
            holds: LIGHTER,
            toolkits: [],
          },
        ]),
      ),
      hereOf(
        ["/code", "/mine"],
        stateOf("building", [
          {
            folder: { kind: "yours", path: "/mine" },
            kind: "current",
            notes: [],
            refused: [],
            holds: LIGHTER,
            toolkits: [],
          },
        ]),
      ),
    ]).toEqual([
      { kind: "loading", from: "here", folder: "/mine" },
      { kind: "loading", from: "here", folder: "/other" },
      { kind: "loading", from: "here", folder: "/mine" },
    ]);
  });

  test("a folder the loader holds is current with what came from it, empty or not", () => {
    expect([
      hereOf(
        ["/code", "/mine"],
        stateOf("current", [
          {
            folder: { kind: "yours", path: "/mine" },
            kind: "current",
            notes: [],
            refused: [],
            holds: LIGHTER,
            toolkits: [],
          },
        ]),
      ),
      hereOf(
        ["/code", "/mine"],
        stateOf("current", [
          {
            folder: { kind: "yours", path: "/mine" },
            kind: "current",
            notes: [],
            refused: [],
            holds: NOTHING,
            toolkits: [],
          },
        ]),
      ),
    ]).toEqual([
      {
        kind: "current",
        from: "here",
        refused: [],
        notes: [],
        folder: "/mine",
        roles: ["lighter"],
        toolkits: ["Lamp"],
        plugins: [],
      },
      {
        kind: "current",
        from: "here",
        refused: [],
        notes: [],
        folder: "/mine",
        roles: [],
        toolkits: [],
        plugins: [],
      },
    ] as never);
  });

  test("a folder the loader refused is refused with its words whole, what still runs from it, and what runs from the shipped folder", () => {
    const why =
      "/mine/roles/lighter.ts: lighter picks lamp.off, which no toolkit has";
    expect(
      hereOf(
        ["/code", "/mine"],
        stateOf("refused", [
          {
            folder: { kind: "yours", path: "/mine" },
            kind: "refused",
            why,
            holds: LIGHTER,
            toolkits: [],
          },
        ]),
      ),
    ).toEqual({
      kind: "refused",
      from: "here",
      folder: "/mine",
      why,
      roles: ["lighter"],
      toolkits: ["Lamp"],
      shipped: { roles: ["gardener"], toolkits: [] },
      plugins: [],
    } as never);
  });

  test("what the daemon could not ready in a folder it loaded stands beside it in its words", () => {
    const notes = [
      "your tsconfig.json does not extend ./.tend/sdk/tsconfig.json, so a test in your folder may type-check and run against another SDK than the one that loads it",
    ];
    expect(
      hereOf(
        ["/code", "/mine"],
        stateOf("current", [
          {
            folder: { kind: "yours", path: "/mine" },
            kind: "current",
            notes,
            refused: [],
            holds: LIGHTER,
            toolkits: [],
          },
        ]),
      ),
    ).toEqual({
      kind: "current",
      from: "here",
      refused: [],
      notes,
      folder: "/mine",
      roles: ["lighter"],
      toolkits: ["Lamp"],
      plugins: [],
    } as never);
  });

  test("handed from the machine you sit at, it says so in every state", () => {
    expect([
      yoursOf(["/code"], stateOf("current", []), "handed", []),
      yoursOf(
        ["/code", "/mine"],
        stateOf("current", [
          {
            folder: { kind: "yours", path: "/mine" },
            kind: "current",
            notes: [],
            refused: [],
            holds: LIGHTER,
            toolkits: [],
          },
        ]),
        "handed",
        [],
      ),
    ]).toEqual([
      { kind: "unnamed", from: "handed" },
      {
        kind: "current",
        from: "handed",
        refused: [],
        notes: [],
        folder: "/mine",
        roles: ["lighter"],
        toolkits: ["Lamp"],
        plugins: [],
      },
    ] as never);
  });
});
