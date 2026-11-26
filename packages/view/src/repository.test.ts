import { describe, expect, test } from "bun:test"

import { RoleId, TendyId, type From, type GardenRepository } from "../../protocol/src/index"
import { fixture } from "./fake"
import type { Data } from "./index"
import { backWords, repositoryLineOf, repositoryNeeded, spawnRepositoryOf } from "./repository"

const JUNIPER = TendyId.spelled("t-juniper")
const MOSS = TendyId.spelled("t-moss")
const REED = TendyId.spelled("t-reed")
const GONE = TendyId.spelled("t-gone")
const BUILDER = RoleId.spelled("builder")
const PLAN = RoleId.spelled("plan")

const NONE: From = { kind: "default" }
const at = (garden: TendyId): From => ({ kind: "chosen", at: garden })

const kept = (garden: TendyId, repository: string, from: From, above: From): GardenRepository => ({ garden, repository, from, above })

const withRepositories = (...repositories: readonly GardenRepository[]): Data => ({ ...fixture(), repositories })

describe("the repository line on a garden's board", () => {
  test("chosen here it shows the repository and offers Change, and the way back to what is above, or to none at Home", () => {
    const data = withRepositories(kept(JUNIPER, "/Users/you/code/tend", at(JUNIPER), NONE), kept(MOSS, "git@github.com:you/shelf.git", at(MOSS), at(JUNIPER)))
    expect([repositoryLineOf(data, JUNIPER), repositoryLineOf(data, MOSS)]).toEqual([
      { garden: JUNIPER, value: "/Users/you/code/tend", shown: "/Users/you/code/tend", from: null, press: "Change", back: "Use the default", title: "The repository Home's Tendies work in", where: "Home's machine" },
      { garden: MOSS, value: "git@github.com:you/shelf.git", shown: "git@github.com:you/shelf.git", from: null, press: "Change", back: "Use what is above", title: "The repository moss's Tendies work in", where: "moss's machine" },
    ])
  })

  test("from a garden above it names that garden, Home by its name, and its Change lets this garden choose its own with no way back to offer", () => {
    const data = withRepositories(kept(MOSS, "/Users/you/code/tend", at(JUNIPER), at(JUNIPER)), kept(REED, "/Users/you/code/shelf", at(MOSS), at(MOSS)))
    expect([repositoryLineOf(data, MOSS), repositoryLineOf(data, REED)]).toMatchObject([
      { shown: "/Users/you/code/tend", from: "from Home", press: "Change", back: null },
      { shown: "/Users/you/code/shelf", from: "from moss", press: "Change", back: null },
    ])
  })

  test("with none chosen anywhere it says so and offers Choose; a garden it holds nothing for draws no line", () => {
    const data = withRepositories(kept(MOSS, "", NONE, NONE))
    expect([repositoryLineOf(data, MOSS), repositoryLineOf(data, GONE)]).toEqual([{ garden: MOSS, value: "", shown: "none chosen", from: null, press: "Choose", back: null, title: "The repository moss's Tendies work in", where: "moss's machine" }, null])
  })

  test("the way back reads as the settings rows read it", () => {
    expect([backWords(at(JUNIPER)), backWords(NONE)]).toEqual(["Use what is above", "Use the default"])
  })
})

describe("the repository the Spawn dialog asks for", () => {
  test("a role that works in a folder asks for none", () => {
    const data = withRepositories(kept(MOSS, "", NONE, NONE))
    expect(spawnRepositoryOf(data, MOSS, PLAN)).toEqual({ kind: "folder" })
  })

  test("a role that works in a worktree, where the garden resolves to a repository, says which repository the worktree is of", () => {
    const data = withRepositories(kept(MOSS, "/Users/you/code/tend", at(JUNIPER), at(JUNIPER)))
    expect(spawnRepositoryOf(data, MOSS, BUILDER)).toEqual({ kind: "worktree", words: "Works in a worktree of /Users/you/code/tend" })
  })

  test("where the garden resolves to none it asks, saying the choice is kept for that garden, and Spawn waits until one is given", () => {
    const data = withRepositories(kept(MOSS, "", NONE, NONE))
    const asked = spawnRepositoryOf(data, MOSS, BUILDER)
    expect([asked, spawnRepositoryOf(data, JUNIPER, BUILDER)]).toEqual([
      { kind: "asks", title: "The repository moss's Tendies work in", words: "moss has none yet. The one you choose is kept for moss.", where: "moss's machine" },
      { kind: "asks", title: "The repository Home's Tendies work in", words: "Home has none yet. The one you choose is kept for Home.", where: "Home's machine" },
    ])
    expect([repositoryNeeded(asked, ""), repositoryNeeded(asked, "  "), repositoryNeeded(asked, "/Users/you/code/tend"), repositoryNeeded({ kind: "folder" }, "")]).toEqual([true, true, false, false])
  })
})
