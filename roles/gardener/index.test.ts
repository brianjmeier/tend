import { describe, expect, test } from "bun:test"

import { defineRole } from "tend"
import { garden, gardenDescribedBy } from "tend/testing"
import { KIT_DESCRIBER } from "../../packages/kit/src/index"

import github from "../../toolkits/github/index"
import { answer, detailOf, pull, signedIn, TEND } from "../../toolkits/github/fixtures"
import board from "../../toolkits/board/index"
import databases from "../../toolkits/databases/index"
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
    expect(["supervisedBy" in gardener, gardener.board, gardener.tools, "supervises" in gardener, gardener.listens, gardener.helpers]).toEqual([false, "board.lead", ["messages.mail", "messages.ask", "messages.revise", "messages.withdraw", "files.give", "board.page", "board.scripted", "board.threads", "board.reply", "board.resolve", "board.reopen", "board.add", "board.show", "board.move", "board.remove", "board.describe", "board.description", "pr.held", "pr.leave", "tendy.standing"], false, [], []] as never)
  })

  test("reads the code of its garden's repository and does not change it: it works in a reading checkout, which Tend tells it of where it is placed and refuses an edit in", () => {
    expect([gardener.worksIn, gardener.programTools]).toEqual([{ kind: "reading" }, "all"])
  })

  test("its skill hands the person's words for a Tendy at work to that Tendy, and says nothing comes back through it", () => {
    expect(gardener.skills[0]!.body).toContain("What the person says for a Tendy that is already at work, hand to that Tendy at once, in their exact words. Nothing comes back through you:")
  })

  test("its skill's description says to start a Tendy for each piece of work and do none of it, its body opens on the person's way in, and it never says Home", () => {
    const body = gardener.skills[0]!.body
    expect([body.includes('description: "You are a Gardener: the person\'s way in to the Tendies of the garden you head. Start a Tendy for each piece of work and do none of it yourself. Open this before your first act."'), body.slice(body.indexOf("---\n\n") + 5).startsWith("You are a Gardener: you head a garden, and the person reaches every Tendy in it through you.\n\nFor each piece of work the person wants done, start a Tendy"), body.includes("Do none of it yourself."), body.includes("Home")]).toEqual([true, true, true, false])
  })

  test("its skill says to name each Tendy it starts for its work, right after starting one for each piece of work", () => {
    expect(gardener.skills[0]!.body).toContain("in the role that fits it, with a brief that carries the person's words, and let it work. Name a Tendy you start for its work, as the person calls the project or the piece of work: its garden goes by that name wherever the person reads it.")
  })

  test("its skill says to end a Tendy once its work is finished, a pull request it holds is then handed on unless left first, it keeps its own standing, and garden.end takes why it ended", () => {
    const body = gardener.skills[0]!.body
    expect([body.includes("Your board lists the Tendies by itself. Keep it true: set your own standing with `tendy.standing` whenever where you stand changes, the end included, and end a Tendy with `garden.end` once its work is finished."), body.includes("A pull request it still holds is then handed on to be fixed while the garden's Automations are on; when the person wants it left alone, leave it with `pr.leave` first."), body.includes("merged, closed or left alone"), Object.keys(gardenToolkit.tools.end.input).includes("why")]).toEqual([true, true, false, true])
  })

  test("its one skill, role, names only the calls the role picks", () => {
    const [role] = gardener.skills
    const named = [...role!.body.matchAll(CALLS_NAMED)].map((found) => found[1])
    const held = [...gardener.tools, ...Object.keys(gardenToolkit.tools).map((tool) => `garden.${tool}`)] as readonly string[]
    expect([gardener.skills.map((skill) => skill.name), [...new Set(named)].filter((call) => !held.includes(call!))]).toEqual([["role"], []] as never)
  })

  test("a change it proposes to its garden's board waits there until the person keeps or drops it, as each board tool says", () => {
    expect([board.tools.add, board.tools.show, board.tools.move, board.tools.remove].map((tool) => tool.says.includes("The person keeps or drops it"))).toEqual([true, true, true, true])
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
    const started = await home.call("garden.start", { name: "Build the shelf", role: "builder", brief: "build the shelf", place: "inside" })
    const peers = await home.call("garden.peers", {})
    const first = g.record().starts[0]!
    expect([started.kind, first.role, first.brief, g.roster.roster().entries.find((entry) => entry.id === first.tendy)?.parent]).toEqual(["done", "builder", "build the shelf", g.home] as never)
    expect(peers.kind === "done" && (peers.done.peers as readonly { readonly id: string }[]).map((one) => one.id)).toEqual([g.home, first.tendy])
  })
})

describe("a Gardener's one-off, such as the order of its projects and a table of where they touch", () => {
  const ORDER = 'order = Card([Title("Order of the projects"), Markdown("1. Mossfield\\n2. Bramblegate\\n3. Lantern Post\\n\\n| Project | Touches | Why |\\n| --- | --- | --- |\\n| Mossfield | Bramblegate | both read the frost tables |")])'

  test("is written on a lead's board with the kit's parts, above the Tendies working there, and raises no change for the person to keep or drop", async () => {
    const g = gardenDescribedBy({ toolkits: [gardenToolkit, messagesToolkit, board, databases], roles: [gardener, builder] }, KIT_DESCRIBER)
    const home = g.tendOf(g.home)
    const started = await home.call("garden.start", { name: "Orchard and shop", role: "gardener", brief: "order the three projects", place: "inside" })
    const leadId = (started.kind === "done" ? started.done.started : "") as never
    const lead = g.tendOf(leadId)
    const written = await lead.call("board.describe", { statements: [ORDER, 'talk = Conversation("Talk", [asks, waiting, order, regions, work])'].join("\n") })
    const shown = JSON.stringify(g.described(leadId))
    expect([written.kind, shown.includes("order = Card("), shown.indexOf("order, regions, work") > -1, g.board(leadId).proposals]).toEqual(["done", true, true, []] as never)
  })

  test("is written on Home's board, which has no page of its own, the same way and with no proposal", async () => {
    const g = gardenDescribedBy({ toolkits: [gardenToolkit, messagesToolkit, board, databases], roles: [gardener, builder] }, KIT_DESCRIBER)
    const home = g.tendOf(g.home)
    const written = await home.call("board.describe", { statements: [ORDER, 'root = Stack("stack", [head, asks, waiting, order, gardens, databases, safety, regions])'].join("\n") })
    expect([written.kind, JSON.stringify(g.described(g.home)).includes("order = Card("), g.board(g.home).proposals]).toEqual(["done", true, []] as never)
  })

  test("a page Home's Gardener tries on its board, which has no region for one, is refused with words that send it to board.describe before any proposal", async () => {
    const g = gardenDescribedBy({ toolkits: [gardenToolkit, messagesToolkit, board, databases], roles: [gardener, builder] }, KIT_DESCRIBER)
    const paged = await g.tendOf(g.home).call("board.page", { region: "canvas", page: "order", markdown: "1. Mossfield" })
    const why = paged.kind === "refused" ? paged.refusal.why : ""
    expect([why.includes("a list, a table or a note for the work at hand is written with board.describe"), why.indexOf("board.describe") < why.indexOf("board.add"), g.board(g.home).proposals]).toEqual([true, true, []] as never)
  })

  test("its board tools say a proposal is for a change that should last beyond this piece of work, and name board.describe for a list, a table or a note", () => {
    const lasting = [board.tools.add, board.tools.show, board.tools.move, board.tools.remove].map((tool) => tool.says.includes("A proposal is for a change that should last beyond this piece of work, such as a new way to show a review; a list, a table or a note for the work at hand is written with board.describe instead."))
    expect([lasting, board.tools.describe.says.includes("It is the way to show a list, a table or a note for the work at hand")]).toEqual([[true, true, true, true], true])
  })
})

describe("a Gardener inside another garden", () => {
  test("is started there by a Builder, holds the garden toolkit, starts, ends and proposes deleting a Tendy of its own", async () => {
    const g = garden({ toolkits: [gardenToolkit, messagesToolkit], roles: [gardener, builder] })
    const lead = g.wear("builder")
    const started = await lead.call("garden.start", { name: "Oversee the shelf work", role: "gardener", brief: "oversee the shelf work", place: "inside" })
    const head = g.tendOf((started.kind === "done" ? started.done.started : "") as never)
    const own = await head.call("garden.start", { name: "Build the shelf", role: "builder", brief: "build the shelf", place: "inside" })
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
    signedIn(g.world.processes, "t0ken")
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
