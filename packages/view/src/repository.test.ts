import { describe, expect, test } from "bun:test"

import { RoleId, TendyId, type From, type GardenRepository } from "../../protocol/src/index"
import { fixture } from "./fake"
import type { Data } from "./index"
import { backWords, repositoryLineOf, repositoryName, repositoryNeeded, spawnRepositoryOf } from "./repository"

const JUNIPER = TendyId.spelled("t-juniper")
const MOSS = TendyId.spelled("t-moss")
const REED = TendyId.spelled("t-reed")
const GONE = TendyId.spelled("t-gone")
const EMBER = TendyId.spelled("t-ember")
const BUILDER = RoleId.spelled("builder")
const PLAN = RoleId.spelled("plan")

const NONE: From = { kind: "default" }
const at = (garden: TendyId): From => ({ kind: "chosen", at: garden })

const kept = (garden: TendyId, repository: string, from: From, above: From): GardenRepository => ({ garden, repository, from, above })

const withRepositories = (...repositories: readonly GardenRepository[]): Data => ({ ...fixture(), repositories })

describe("the repository line on a garden's board", () => {
  test("chosen here it holds the repository and the way back named with what it gives: the repository above, or at Home, which has nothing above it, no repository", () => {
    const data = withRepositories(kept(JUNIPER, "/Users/you/code/tend", at(JUNIPER), NONE), kept(MOSS, "git@github.com:you/shelf.git", at(MOSS), at(JUNIPER)))
    expect([repositoryLineOf(data, JUNIPER), repositoryLineOf(data, MOSS)]).toEqual([
      { garden: JUNIPER, value: "/Users/you/code/tend", from: null, back: "Use no repository", title: "The repository Home's Tendies work in", where: "the machine you sit at" },
      { garden: MOSS, value: "git@github.com:you/shelf.git", from: null, back: "Use Home's repository: tend", title: "The repository Moss's Tendies work in", where: "the machine you sit at" },
    ])
  })

  test("under a garden where nothing above chose one, the way back names the garden above and says it gives no repository", () => {
    const data = withRepositories(kept(MOSS, "/Users/you/code/tend", at(MOSS), NONE), kept(REED, "/Users/you/code/shelf", at(REED), NONE))
    expect([repositoryLineOf(data, MOSS)?.back, repositoryLineOf(data, REED)?.back]).toEqual(["Use Home's choice: no repository", "Use Moss's choice: no repository"])
  })

  test("from a garden above it names that garden, Home by its name, with no way back to offer", () => {
    const data = withRepositories(kept(MOSS, "/Users/you/code/tend", at(JUNIPER), at(JUNIPER)), kept(REED, "/Users/you/code/shelf", at(MOSS), at(MOSS)))
    expect([repositoryLineOf(data, MOSS), repositoryLineOf(data, REED)]).toMatchObject([
      { from: "from Home", back: null },
      { from: "from Moss", back: null },
    ])
  })

  test("with none chosen anywhere it holds no repository; a garden it holds nothing for has no line", () => {
    const data = withRepositories(kept(MOSS, "", NONE, NONE))
    expect([repositoryLineOf(data, MOSS), repositoryLineOf(data, GONE)]).toEqual([{ garden: MOSS, value: "", from: null, back: null, title: "The repository Moss's Tendies work in", where: "the machine you sit at" }, null])
  })

  test("for a garden hosted on another machine it reads the same: Home's choice named as from Home, and its own with the way back, which waits to say what it gives until the machine you sit at is heard from", () => {
    const inherited = withRepositories(kept(EMBER, "/Users/you/code/tend", at(JUNIPER), at(JUNIPER)))
    const own = withRepositories(kept(EMBER, "git@github.com:you/shelf.git", at(EMBER), { kind: "unheard", at: JUNIPER }))
    expect(fixture().tendies.find((one) => one.id === EMBER)?.machine).toBe("devbox")
    expect([repositoryLineOf(inherited, EMBER), repositoryLineOf(own, EMBER)]).toEqual([
      { garden: EMBER, value: "/Users/you/code/tend", from: "from Home", back: null, title: "The repository Poppy's Tendies work in", where: "devbox" },
      { garden: EMBER, value: "git@github.com:you/shelf.git", from: null, back: "Use Home's repository, once the machine you sit at is heard from", title: "The repository Poppy's Tendies work in", where: "devbox" },
    ])
  })

  test("under a garden on another machine whose choice is not heard yet, the way back waits on that machine named as the strip names it, not on the garden", () => {
    const data = withRepositories(kept(MOSS, "/Users/you/code/tend", at(MOSS), { kind: "unheard", at: EMBER }))
    expect(repositoryLineOf(data, MOSS)?.back).toBe("Use Poppy's repository, once devbox is heard from")
  })

  test("the way back reads as the settings rows read it", () => {
    expect([backWords(at(JUNIPER)), backWords(NONE)]).toEqual(["Use what is above", "Use the default"])
  })
})

describe("the repository the Spawn dialog asks for", () => {
  test("a role that works in a folder asks for none", () => {
    const data = withRepositories(kept(MOSS, "", NONE, NONE))
    expect(spawnRepositoryOf(data, MOSS, { machine: "local", role: PLAN })).toEqual({ kind: "folder" })
  })

  test("a role that works in a worktree, where the garden resolves to a repository, says which repository the worktree is of", () => {
    const data = withRepositories(kept(MOSS, "/Users/you/code/tend", at(JUNIPER), at(JUNIPER)))
    expect(spawnRepositoryOf(data, MOSS, { machine: "local", role: BUILDER })).toEqual({ kind: "worktree", words: "Works in a worktree of /Users/you/code/tend" })
  })

  test("where the garden resolves to none it asks, saying the choice is kept for that garden, and Spawn waits until one is given", () => {
    const data = withRepositories(kept(MOSS, "", NONE, NONE))
    const asked = spawnRepositoryOf(data, MOSS, { machine: "local", role: BUILDER })
    expect([asked, spawnRepositoryOf(data, JUNIPER, { machine: "local", role: BUILDER })]).toEqual([
      { kind: "asks", title: "The repository Moss's Tendies work in", words: "Moss has none yet. The one you choose is kept for Moss.", where: "the machine you sit at" },
      { kind: "asks", title: "The repository Home's Tendies work in", words: "Home has none yet. The one you choose is kept for Home.", where: "the machine you sit at" },
    ])
    expect([repositoryNeeded(asked, ""), repositoryNeeded(asked, "  "), repositoryNeeded(asked, "/Users/you/code/tend"), repositoryNeeded({ kind: "folder" }, "")]).toEqual([true, true, false, false])
  })

  test("for a garden hosted on another machine it reads Home's choice, or asks with that garden's words when none is chosen", () => {
    const inherited = withRepositories(kept(EMBER, "/Users/you/code/tend", at(JUNIPER), at(JUNIPER)))
    const none = withRepositories(kept(EMBER, "", NONE, NONE))
    expect([spawnRepositoryOf(inherited, EMBER, { machine: "devbox", role: BUILDER }), spawnRepositoryOf(none, EMBER, { machine: "devbox", role: BUILDER }), spawnRepositoryOf(none, EMBER, { machine: "devbox", role: PLAN })]).toEqual([
      { kind: "worktree", words: "Works in a worktree of /Users/you/code/tend" },
      { kind: "asks", title: "The repository Poppy's Tendies work in", words: "Poppy has none yet. The one you choose is kept for Poppy.", where: "devbox" },
      { kind: "folder" },
    ])
  })
})

describe("a repository's name", () => {
  test("is its last folder, or the repository an address names, without .git or a closing slash", () => {
    expect(["/Users/you/code/tend", "/Users/you/code/tend/", "/srv/git/shelf.git", "git@github.com:you/shelf.git", "https://github.com/you/shelf.git", "file:///srv/remote.git", "git@host:shelf"].map(repositoryName)).toEqual(["tend", "tend", "shelf", "shelf", "shelf", "remote", "shelf"])
  })
})
