import { describe, expect, test } from "bun:test"

import { defineRole } from "tend"
import { garden } from "tend/testing"

import messagesTool from "../../tools/messages/index"
import safetyRulesTool from "../../tools/safety-rules/index"
import tendyTool from "../../tools/tendy/index"
import safety from "../safety/index"
import gardener from "./index"

const builder = defineRole({ id: "builder", tools: [], listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g

describe("the Gardener, the role Home's Tendy wears", () => {
  test("is supervised by Safety from the start, on Home's board, and picks only calls that answer today", () => {
    expect([gardener.supervisedBy, gardener.template, gardener.tools, gardener.supervises, gardener.listens, gardener.helpers]).toEqual([["safety"], "home", ["tendy.start", "tendy.peers", "messages.mail", "board.page", "board.threads", "board.reply", "board.resolve", "board.reopen", "board.add", "board.move", "board.remove"], [], [], []] as never)
  })

  test("its one skill, gardening, names only the calls the role picks", () => {
    const [gardening] = gardener.skills
    const named = [...gardening!.body.matchAll(CALLS_NAMED)].map((found) => found[1])
    expect([gardener.skills.map((skill) => skill.name), [...new Set(named)].filter((call) => !(gardener.tools as readonly string[]).includes(call!))]).toEqual([["gardening"], []] as never)
  })

  test("its skill says it proposes a change to Home's board and the person locks it", () => {
    expect(gardener.skills[0]!.body).toContain("A proposal only waits on the board: the person locks it or drops it.")
  })

  test("Home starts a Tendy for a piece of work in its own garden, and sees it among its peers", async () => {
    const g = garden({ tools: [tendyTool, messagesTool, safetyRulesTool], roles: [gardener, safety, builder] })
    const home = g.tendOf(g.home)
    const started = await home.call("tendy.start", { role: "builder", brief: "build the shelf", place: "inside" })
    const peers = await home.call("tendy.peers", {})
    const first = g.record().starts[0]!
    expect([started.kind, first.role, first.brief, g.roster.roster().entries.find((entry) => entry.id === first.tendy)?.parent]).toEqual(["done", "builder", "build the shelf", g.home] as never)
    expect(peers.kind === "done" && (peers.done.peers as readonly { readonly id: string }[]).map((one) => one.id)).toEqual([g.home, first.tendy])
  })
})
