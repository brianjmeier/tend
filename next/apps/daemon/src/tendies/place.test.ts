import { describe, expect, test } from "bun:test"

import { decodeWith, RoleId, SettingId, TendyId, type Json } from "../../../../packages/protocol/src/index"
import type { Role } from "../../../../packages/tend/src/declare"
import type { SettingValue } from "../../../../packages/tend/src/tend"
import { parseRemote, type Remote } from "../../../../packages/repo/src/index"
import { place, placeOf } from "./place"

const KEEPER = RoleId.spelled("keeper")
const REPOSITORY = SettingId.spelled("keeper.repository")
const HOME = TendyId.spelled("t-home")
const LEAD = TendyId.spelled("t-lead")
const REMOTE = parseRemote("ssh://git.example/shelf.git") as Remote

const keeper = (worksIn: Role["worksIn"]): Pick<Role, "id" | "worksIn"> => ({ id: KEEPER, worksIn })

const IN_WORKTREE = keeper({ kind: "worktree", repository: REPOSITORY })

const chosen = (value: Json | null) => (_garden: TendyId, _id: SettingId): SettingValue => ({ chosen: value, default: "" })

const named = (garden: TendyId): string | null => (garden === HOME ? null : "maple")

describe("where a Tendy works", () => {
  test("a role that works in a folder works in its folder, and no setting is read", () => {
    const read: SettingId[] = []
    const placed = placeOf(keeper({ kind: "folder" }), HOME, (_garden, id) => {
      read.push(id)
      return null
    }, named)
    expect([placed, read]).toEqual([{ kind: "folder" }, []])
  })

  test("a role that works in a worktree works in one of the repository chosen for the garden it starts in", () => {
    const read: (readonly [TendyId, SettingId])[] = []
    const placed = placeOf(IN_WORKTREE, LEAD, (garden, id) => {
      read.push([garden, id])
      return { chosen: REMOTE, default: "" }
    }, named)
    expect([placed, read]).toEqual([{ kind: "worktree", remote: REMOTE }, [[LEAD, REPOSITORY]]])
  })

  test("a repository not chosen is refused naming the setting and Home, or the garden and a garden above it", () => {
    expect([placeOf(IN_WORKTREE, HOME, chosen(null), named), placeOf(IN_WORKTREE, LEAD, chosen(""), named), placeOf(IN_WORKTREE, HOME, () => null, named)]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "keeper.repository is not chosen, and a keeper works in a worktree of the repository it names: choose it in Settings, under Home" } },
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "keeper.repository is not chosen, and a keeper works in a worktree of the repository it names: choose it in Settings, under maple or a garden above it" } },
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "keeper.repository is not chosen, and a keeper works in a worktree of the repository it names: choose it in Settings, under Home" } },
    ])
  })

  test("a repository that is not a remote is refused, and so is one that is not words", () => {
    expect([placeOf(IN_WORKTREE, LEAD, chosen("the shelf repo"), named), placeOf(IN_WORKTREE, HOME, chosen(7), named)]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: 'keeper.repository is "the shelf repo", which is not a repository git can fetch: choose another in Settings, under maple or a garden above it' } },
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "keeper.repository is 7, which is not a repository git can fetch: choose another in Settings, under Home" } },
    ])
  })

  test("a place reads back as itself, and a worktree whose remote is not one is not read", () => {
    const read = [{ kind: "folder" }, { kind: "worktree", remote: REMOTE }, { kind: "worktree", remote: "-upload-pack=x" }].map((value) => decodeWith(place, value).kind)
    expect([read, decodeWith(place, { kind: "worktree", remote: REMOTE })]).toEqual([["decoded", "decoded", "refused"], { kind: "decoded", value: { kind: "worktree", remote: REMOTE } }])
  })
})
