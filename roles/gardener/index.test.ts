import { describe, expect, test } from "bun:test"

import { defineRole } from "tend"
import { garden } from "tend/testing"

import github from "../../toolkits/github/index"
import { answer, detailOf, pull, TEND } from "../../toolkits/github/fixtures"
import gardenToolkit from "../../toolkits/garden/index"
import messagesToolkit from "../../toolkits/messages/index"
import pr from "../../toolkits/pr/index"
import { opening, scriptOpen } from "../../toolkits/pr/fixtures"
import { ORPHAN_LOOK_MS } from "../../toolkits/pr/orphans"
import gardener from "./index"

const builder = defineRole({ id: "builder", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g

describe("the Gardener, the role a Tendy at the head of a garden wears, Home's among them", () => {
  test("picks no supervisor, starts its board from a lead's (Home's own starts from Home's), and picks only calls that answer today, holding the garden toolkit as every role does", () => {
    expect(["supervisedBy" in gardener, gardener.board, gardener.tools, "supervises" in gardener, gardener.listens, gardener.helpers]).toEqual([false, "board.lead", ["messages.mail", "messages.ask", "messages.revise", "messages.withdraw", "files.give", "board.page", "board.scripted", "board.threads", "board.reply", "board.resolve", "board.reopen", "board.add", "board.show", "board.move", "board.remove", "pr.held", "pr.leave", "tendy.standing"], false, [], []] as never)
  })

  test("reads the code of its garden's repository and does not change it: its skill says so, and that a change goes to a Tendy that works in a worktree", () => {
    expect([gardener.worksIn, gardener.programTools]).toEqual([{ kind: "reading" }, "all"])
    expect(gardener.skills[0]!.body).toContain("When your folder is a checkout of your garden's repository, it is on no branch of its own and brought up to date before each of your turns: read the code there to plan the work, and never change it. For a change, start a Tendy that works in a worktree.")
  })

  test("its skill says not to tell the person what a Tendy's line or ask already shows", () => {
    expect(gardener.skills[0]!.body).toContain("Do not tell the person what a Tendy's line or ask already shows.")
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

  test("it asks the person a question only they can answer through Tend", async () => {
    const g = garden({ toolkits: [gardenToolkit, messagesToolkit], roles: [gardener, builder] })
    const home = g.tendOf(g.home)
    const asked = await home.call("messages.ask", { argument: { kind: "none" }, key: "which-shelf", holdsUp: "the shelf work", answerWithinMinutes: 60, context: "", questions: [{ question: "Which shelf comes first?", options: [{ label: "Top", consequence: "the top shelf is built first", lean: true }, { label: "Bottom", consequence: "the bottom shelf is built first", lean: false }], words: "none" }], wait: { kind: "blocks" } })
    expect(asked.kind).toBe("queued")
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

describe("the Gardener looks for a pull request nobody holds in its garden", () => {
  const PR_CALLS = Object.keys(pr.tools).map((name) => `pr.${name}`)
  const picksPr = (id: string) => defineRole({ id, tools: PR_CALLS, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
  const planted = () => garden({ toolkits: [gardenToolkit, messagesToolkit, github, pr], roles: [gardener, picksPr("builder"), picksPr("fixer")] })
  const ONE = { owner: "o", repo: "r", number: 1 }
  const failing = { ...pull(1, 1), commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] } }

  test("of pr it picks two calls, pr.held and pr.leave, and carries no toolkit: of the pull request tools that write, only leaving one alone on the person's word is its own", async () => {
    const g = planted()
    const home = g.tendOf(g.home)
    const [take, open, held] = [await home.call("pr.take", ONE), await home.call("pr.open", opening(1)), await home.call("pr.held", {})]
    expect([gardener.tools.filter((call) => call.startsWith("pr.")), gardener.carries, take.kind === "refused" ? take.refusal.why : take.kind, open.kind === "refused" ? open.refusal.why : open.kind, held]).toEqual([
      ["pr.held", "pr.leave"],
      [],
      "gardener does not pick pr.take",
      "gardener does not pick pr.open",
      { kind: "done", done: { held: [] } },
    ] as never)
  })

  test("a Builder opens a pull request in Home and Home ends it: Home's look starts one Fixer inside Home for it", async () => {
    const g = planted()
    g.choose("github.token", "t0ken")
    const builder = g.wear("builder")
    scriptOpen(g, 1)
    await builder.call("pr.open", opening(1))
    if (builder.caller.who.kind !== "tendy") throw new Error("not a Tendy")
    await g.leave(builder.caller.who.tendy, { kind: "tendy", tendy: g.home })
    answer(g.world.http, detailOf(failing, { login: TEND }))
    await g.advance(ORPHAN_LOOK_MS)
    await g.acted()
    const started = g.record().starts.filter((one) => one.role === "fixer")
    expect([started.length, g.roster.roster().entries.find((entry) => entry.id === started[0]?.tendy)?.parent]).toEqual([1, g.home])
  })

  test("in a garden with no GitHub set up and no pull request recorded, an hour of Home's looks asks GitHub nothing and says nothing", async () => {
    const g = planted()
    const looks = (await g.advance(60 * 60_000)).filter((one) => one.for.kind === "tendy" && one.for.tendy === g.home && (one.listener === "orphans" || one.listener === "watch"))
    expect([looks.filter((one) => one.listener === "orphans").length, looks.filter((one) => one.listener === "watch").length, [...new Set(looks.map((one) => one.seen))], g.world.http.sent(), g.record().mails]).toEqual([12, 4, ["nothing"], [], []] as never)
  })
})
