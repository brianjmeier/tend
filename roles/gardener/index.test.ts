import { describe, expect, test } from "bun:test"

import { defineRole } from "tend"
import { garden } from "tend/testing"

import gardenToolkit from "../../toolkits/garden/index"
import messagesToolkit from "../../toolkits/messages/index"
import gardener from "./index"

const builder = defineRole({ id: "builder", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" } })

const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g

describe("the Gardener, the role a Tendy at the head of a garden wears, Home's among them", () => {
  test("picks no supervisor, keeps the home starter board in any garden, and picks only calls that answer today, holding the garden toolkit as every role does", () => {
    expect(["supervisedBy" in gardener, gardener.board, gardener.tools, "supervises" in gardener, gardener.listens, gardener.helpers]).toEqual([false, "board.home", ["messages.mail", "files.give", "board.page", "board.threads", "board.reply", "board.resolve", "board.reopen", "board.add", "board.show", "board.move", "board.remove"], false, [], []] as never)
  })

  test("its skill opens on what the Tendy at the head of any garden is for, the person feeling in control of what runs in it, and to keep everything tidied up, and never says Home", () => {
    const body = gardener.skills[0]!.body.slice(gardener.skills[0]!.body.indexOf("---\n\n") + 5)
    expect(body.startsWith("You are the Tendy at the head of a garden. You oversee the work in it and help the person decide; you do not do the work yourself. You are here so the person feels in control of everything that is running in it.\n\n- Keep everything tidied up")).toBe(true)
    expect(gardener.skills[0]!.body.includes("Home")).toBe(false)
  })

  test("its skill says to end a Tendy of its own whose work is finished, with a reason, and to propose deleting an ended one for good when nothing in it is needed again", () => {
    const body = gardener.skills[0]!.body
    expect([body.includes("`garden.end`"), body.includes("a reason"), body.includes("`garden.proposeDeletion`"), body.includes("nothing in it is needed again"), body.includes("your garden's board")]).toEqual([true, true, true, true, true])
  })

  test("its one skill, gardening, names only the calls the role picks", () => {
    const [gardening] = gardener.skills
    const named = [...gardening!.body.matchAll(CALLS_NAMED)].map((found) => found[1])
    const held = [...gardener.tools, ...Object.keys(gardenToolkit.tools).map((tool) => `garden.${tool}`)] as readonly string[]
    expect([gardener.skills.map((skill) => skill.name), [...new Set(named)].filter((call) => !held.includes(call!))]).toEqual([["gardening"], []] as never)
  })

  test("its skill says it proposes a change to its garden's board and the person locks it", () => {
    expect(gardener.skills[0]!.body).toContain("A proposal only waits on the board: the person locks it or drops it.")
  })

  test("Home starts a Tendy for a piece of work in its own garden, and sees it among its peers", async () => {
    const g = garden({ toolkits: [gardenToolkit, messagesToolkit], roles: [gardener, builder] })
    const home = g.tendOf(g.home)
    const started = await home.call("garden.start", { role: "builder", brief: "build the shelf", place: "inside" })
    const peers = await home.call("garden.peers", {})
    const first = g.record().starts[0]!
    expect([started.kind, first.role, first.brief, g.roster.roster().entries.find((entry) => entry.id === first.tendy)?.parent]).toEqual(["done", "builder", "build the shelf", g.home] as never)
    expect(peers.kind === "done" && (peers.done.peers as readonly { readonly id: string }[]).map((one) => one.id)).toEqual([g.home, first.tendy])
  })
})

describe("a Gardener inside another garden", () => {
  test("is started there by a Builder, holds the garden toolkit, starts, ends and proposes deleting a Tendy of its own", async () => {
    const g = garden({ toolkits: [gardenToolkit, messagesToolkit], roles: [gardener, builder] })
    const lead = g.wear("builder")
    const started = await lead.call("garden.start", { role: "gardener", brief: "oversee the shelf work", place: "inside" })
    const head = g.tendOf((started.kind === "done" ? started.done.started : "") as never)
    const own = await head.call("garden.start", { role: "builder", brief: "build the shelf", place: "inside" })
    const ownId = own.kind === "done" ? String(own.done.started) : ""
    const ended = await head.call("garden.end", { of: ownId, why: "the shelf is built" })
    const proposed = await head.call("garden.proposeDeletion", { of: ownId, why: "nothing in it is needed again" })
    expect([started.kind, head.caller.role, own.kind, ended.kind, proposed.kind]).toEqual(["done", "gardener", "done", "done", "done"] as never)
  })
})
