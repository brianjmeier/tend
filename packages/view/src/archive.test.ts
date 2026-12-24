import { describe, expect, test } from "bun:test";

import { RoleId, TendyId, type ArchivedLine } from "../../protocol/src/index";
import { archiveView, endedWords, NOT_KEPT } from "./archive";
import {
  archivedFixture,
  FIXTURE_NOW,
  fixture,
  fromDevboxFixture,
  linkDownFixture,
} from "./fake";

const ids = (lines: readonly ArchivedLine[], query: string): string[] =>
  archiveView(lines, fixture(), FIXTURE_NOW, query).rows.map((row) => row.id);

const line = (id: string, name: string, why: string | null): ArchivedLine => ({
  id: TendyId.spelled(id),
  name,
  role: RoleId.spelled("builder"),
  parent: null,
  startedAt: "2026-11-11T08:00:00.000Z",
  endedAt: "2026-11-11T10:00:00.000Z",
  endedBy: { kind: "person" },
  why,
  kept: true,
  machine: "local",
  deletion: null,
  leaves: { kind: "nothing" },
});

describe("the archive's rows", () => {
  test("are newest first whatever order they came in, each with its name, its role, its machine when it is not this one, when it was archived, by whom and why", () => {
    const view = archiveView(
      [...archivedFixture()].reverse(),
      fixture(),
      FIXTURE_NOW,
      "",
    );
    expect([view.sub, view.found]).toEqual(["4 archived", { kind: "rows" }]);
    expect(view.rows.map(({ name, meta, why }) => [name, meta, why])).toEqual([
      [
        "Yarrow",
        "Fixer · devbox · archived 10m ago by itself",
        "Nothing left to fix.",
      ],
      [
        "Clover",
        "Builder · archived 1h ago by you",
        "The rounding fix landed.",
      ],
      [
        "Sorrel",
        "Reviewer · archived 1d ago by Moss",
        "Review handed back to Moss.",
      ],
      ["Bracken", "Plan · archived 9d ago by Tend", null],
    ]);
  });

  test("say what a deletion leaves, naming the machine whose clone keeps work that was never pushed when it is not this one", () => {
    const leaves = {
      kind: "commits",
      ref: "refs/tend/commits/t-moss/4f1",
    } as const;
    const here = line("t-moss", "Moss", null);
    const machine = fixture().machines.find((one) => one.kind === "here")!;
    expect(
      archiveView(
        [
          { ...here, machine: machine.machine, leaves },
          { ...here, machine: "devbox", leaves },
          here,
        ],
        fixture(),
        FIXTURE_NOW,
        "",
      ).rows.map((row) => row.stays),
    ).toEqual([
      "Its commits that were never pushed can no longer be restored: they stay only at refs/tend/commits/t-moss/4f1 in this machine's clone.",
      "Its commits that were never pushed can no longer be restored: they stay only at refs/tend/commits/t-moss/4f1 in the clone on devbox.",
      "Nothing of it stays.",
    ]);
  });

  test("a line whose earlier life was not kept offers no restore and says why", () => {
    const rows = archiveView(
      archivedFixture(),
      fixture(),
      FIXTURE_NOW,
      "",
    ).rows;
    expect(rows.map((row) => row.restore)).toEqual([
      { kind: "offered" },
      { kind: "offered" },
      { kind: "offered" },
      { kind: "notKept", words: NOT_KEPT },
    ]);
  });

  test("a role the data no longer holds is named in words that say it is not loaded, and a Tendy it no longer holds is not spelled by its id", () => {
    const gone: ArchivedLine = {
      ...line("t-thistle", "thistle", null),
      role: RoleId.spelled("night-pruner"),
      endedBy: { kind: "tendy", tendy: TendyId.spelled("t-gone") },
    };
    expect(
      archiveView([gone], fixture(), FIXTURE_NOW, "").rows.map(
        (row) => row.meta,
      ),
    ).toEqual([
      "Night pruner, not loaded · archived 2h ago by a Tendy no longer here",
    ]);
  });

  test("nothing archived says so, whatever the search holds", () => {
    expect(archiveView([], fixture(), FIXTURE_NOW, "")).toEqual({
      sub: "0 archived",
      found: { kind: "nothingArchived" },
      away: [],
      rows: [],
    });
    expect(archiveView([], fixture(), FIXTURE_NOW, "moss").found).toEqual({
      kind: "nothingArchived",
    });
  });

  test("seen from devbox, a row names local and not devbox", () => {
    expect(
      archiveView(
        archivedFixture(),
        fromDevboxFixture(),
        FIXTURE_NOW,
        "",
      ).rows.map((row) => row.meta.split(" · ")[1]),
    ).toEqual(["archived 10m ago by itself", "local", "local", "local"]);
  });

  test("a machine that is not connected is said, one line each, over the rows", () => {
    expect([
      archiveView(archivedFixture(), linkDownFixture(), FIXTURE_NOW, "").away,
      archiveView(archivedFixture(), fixture(), FIXTURE_NOW, "").away,
    ]).toEqual([
      [
        "devbox is not connected, so its archived Tendies may be missing or out of date.",
      ],
      [],
    ]);
  });

  test("an ended Tendy's closing line says when it was archived, by whom and why", () => {
    const [, , yarrow, bracken] = archivedFixture();
    expect([
      endedWords(yarrow!, fixture(), FIXTURE_NOW),
      endedWords(bracken!, fixture(), FIXTURE_NOW),
    ]).toEqual([
      "Yarrow was archived 10m ago by itself: Nothing left to fix.",
      "Bracken was archived 9d ago by Tend.",
    ]);
  });
});

describe("searching the archive", () => {
  const rows = [
    line(
      "t-aa42b512",
      "Spec and shape Access Management RBAC project",
      "Waiting on the roles matrix",
    ),
    line("t-bb11c222", "Tawny puma notes for the RBAC review", null),
    line("t-cc33d444", "tawny-puma", null),
    line("t-dd55e666", "tawny-pumas", null),
  ];

  test("a Tendy's exact name shows only that Tendy", () => {
    expect(ids(rows, "tawny-puma")).toEqual(["t-cc33d444"]);
  });

  test("a Tendy's exact id shows only that Tendy", () => {
    expect(ids(rows, "t-aa42b512")).toEqual(["t-aa42b512"]);
  });

  test("a name word finds every Tendy with it", () => {
    expect(ids(rows, "RBAC")).toEqual(["t-aa42b512", "t-bb11c222"]);
  });

  test("a word of why it ended finds it", () => {
    expect(ids(rows, "matrix")).toEqual(["t-aa42b512"]);
  });

  test("its role finds it, after a Tendy whose name matches", () => {
    const named = {
      ...line("t-ee77f888", "builder notes", null),
      role: RoleId.spelled("plan"),
    };
    expect(ids([...rows, named], "builder")).toEqual([
      "t-ee77f888",
      ...rows.map((row) => row.id),
    ]);
  });

  test("a query nothing matches shows no rows and says what found nothing, out of how many", () => {
    const view = archiveView(rows, fixture(), FIXTURE_NOW, " zebra ");
    expect([view.rows, view.found, view.sub]).toEqual([
      [],
      { kind: "noMatch", words: "No archived Tendy matches “zebra”." },
      `0 of ${rows.length} archived`,
    ]);
  });

  test("a search counts what it found out of everything archived", () => {
    expect(archiveView(rows, fixture(), FIXTURE_NOW, "matrix").sub).toBe(
      `1 of ${rows.length} archived`,
    );
  });
});
