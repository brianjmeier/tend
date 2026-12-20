import { describe, expect, test } from "bun:test";

import {
  REPOSITORY,
  RoleId,
  TendyId,
  type Json,
  type SettingId,
} from "../../../../packages/protocol/src/index";
import type { Role } from "../../../../packages/tend/src/role";
import type { SettingValue } from "../../../../packages/tend/src/tend";
import { parseRemote, type Remote } from "../../../../packages/repo/src/index";
import { placeOf, type Reader } from "./place";

const KEEPER = RoleId.spelled("keeper");
const HOME = TendyId.spelled("t-home");
const LEAD = TendyId.spelled("t-lead");
const REMOTE = parseRemote("ssh://git.example/shelf.git") as Remote;

const keeper = (worksIn: Role["worksIn"]): Pick<Role, "id" | "worksIn"> => ({
  id: KEEPER,
  worksIn,
});

const IN_WORKTREE = keeper({ kind: "worktree" });

const chosen =
  (value: Json | null) =>
  (_garden: TendyId, _id: SettingId): SettingValue => ({
    chosen: value,
    default: "",
  });

const named = (garden: TendyId): string | null =>
  garden === HOME ? null : "maple";

const PERSON: Reader = { kind: "person" };

const tendy = (chooses: string | null, roles: readonly string[]): Reader => ({
  kind: "tendy",
  chooses,
  roles,
});

describe("where a Tendy works", () => {
  test("a role that works in a folder works in its folder, and no setting is read", () => {
    const read: SettingId[] = [];
    const placed = placeOf(
      keeper({ kind: "folder" }),
      HOME,
      (_garden, id) => {
        read.push(id);
        return null;
      },
      named,
      PERSON,
    );
    expect([placed, read]).toEqual([{ kind: "folder" }, []]);
  });

  test("a role that works in a worktree works in one of the repository chosen for the garden it starts in", () => {
    const read: (readonly [TendyId, SettingId])[] = [];
    const placed = placeOf(
      IN_WORKTREE,
      LEAD,
      (garden, id) => {
        read.push([garden, id]);
        return { chosen: REMOTE, default: "" };
      },
      named,
      PERSON,
    );
    expect([placed, read]).toEqual([
      { kind: "worktree", remote: REMOTE },
      [[LEAD, REPOSITORY]],
    ]);
  });

  test("a repository not chosen is refused in words that name the garden and say to choose it on its board, with no setting's id in them", () => {
    expect([
      placeOf(IN_WORKTREE, HOME, chosen(null), named, PERSON),
      placeOf(IN_WORKTREE, LEAD, chosen(""), named, PERSON),
      placeOf(IN_WORKTREE, HOME, () => null, named, PERSON),
    ]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "Home has no repository chosen, and a keeper works in a worktree of one: choose the repository on Home's board, then start it again",
        },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "maple has no repository chosen, nor any garden above it, and a keeper works in a worktree of one: choose the repository on maple's board, then start it again",
        },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "Home has no repository chosen, and a keeper works in a worktree of one: choose the repository on Home's board, then start it again",
        },
      },
    ]);
  });

  test("a repository that is not a remote is refused, and so is one that is not words, naming the garden's board", () => {
    expect([
      placeOf(IN_WORKTREE, LEAD, chosen("the shelf repo"), named, PERSON),
      placeOf(IN_WORKTREE, HOME, chosen(7), named, PERSON),
    ]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: 'The repository maple works in is "the shelf repo", which is not a repository git can fetch: choose another on maple\'s board',
        },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "The repository Home works in is 7, which is not a repository git can fetch: choose another on Home's board",
        },
      },
    ]);
  });
  test("a Tendy refused for want of a repository is told the tool it holds that chooses one, with what to pass, and the roles it can start that need none", () => {
    expect([
      placeOf(
        IN_WORKTREE,
        LEAD,
        chosen(null),
        named,
        tendy("own", ["gardener", "reader"]),
      ),
      placeOf(
        IN_WORKTREE,
        LEAD,
        chosen(null),
        named,
        tendy("maple", ["reader"]),
      ),
    ]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: 'maple has no repository chosen, nor any garden above it, and a keeper works in a worktree of one: choose one with garden.chooseRepository, garden "own" and a repository garden.repositories lists as held, then start it again. A role that works in no worktree needs no repository: gardener or reader',
        },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: 'maple has no repository chosen, nor any garden above it, and a keeper works in a worktree of one: choose one with garden.chooseRepository, garden "maple" and a repository garden.repositories lists as held, then start it again. A role that works in no worktree needs no repository: reader',
        },
      },
    ]);
  });

  test("a Tendy starting in Home with none chosen is told Home's is the person's and how to give a garden inside it one, and a Tendy that cannot choose for the garden is told who can", () => {
    expect([
      placeOf(
        IN_WORKTREE,
        HOME,
        chosen(null),
        named,
        tendy(null, ["gardener"]),
      ),
      placeOf(IN_WORKTREE, LEAD, chosen(null), named, tendy(null, [])),
    ]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "Home has no repository chosen, and a keeper works in a worktree of one: Home's is the person's to choose, so for work in a repository start a garden inside Home and choose its repository with garden.chooseRepository, naming that garden. A role that works in no worktree needs no repository: gardener",
        },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "maple has no repository chosen, nor any garden above it, and a keeper works in a worktree of one: it is chosen by the Tendy that heads maple, or by the person on maple's board. You can start no role that works without a worktree",
        },
      },
    ]);
  });
});
