import { describe, expect, test } from "bun:test"

import { defineRole, doneAll, done, type Answer, type Hand, type Json, type TendyId } from "tend"
import { garden } from "tend/testing"

import board from "./index"

const role = (id: string, tools: readonly string[]) =>
  defineRole({ id, tools, listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

const planted = () => garden({ tools: [board], roles: [role("drawer", ["board.page", "board.threads", "board.reply", "board.resolve", "board.reopen", "board.add", "board.move", "board.remove"]), role("blind", [])] })

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

const tendyOf = (who: Hand): TendyId => {
  if (who.kind !== "tendy") throw new Error("the drawer is worn by a Tendy")
  return who.tendy
}

const AREA = { column: 1, row: 3, columns: 12, rows: 1 }

describe("board.page", () => {
  test("fills a region with an html page as the caller", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    const answer = await drawer.call("board.page", { region: "main", page: "plan", html: "<h1>Plan</h1>" })
    expect(answer).toEqual(doneAll({ drawn: "plan", region: "main" }))
    expect(g.record().pages).toEqual([{ by: drawer.caller.who, region: "main", page: "plan", body: { kind: "html", html: "<h1>Plan</h1>" } }] as never)
  })

  test("fills a region with a markdown page as the caller", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    await drawer.call("board.page", { region: "notes", page: "today", markdown: "# Today" })
    expect(g.record().pages).toEqual([{ by: drawer.caller.who, region: "notes", page: "today", body: { kind: "markdown", markdown: "# Today" } }] as never)
  })

  test("a page with both html and markdown, or neither, is refused and nothing is drawn", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    const inputs: readonly Json[] = [
      { region: "main", page: "plan", html: "<p>a</p>", markdown: "a" },
      { region: "main", page: "plan" },
    ]
    for (const input of inputs) expect(kindOf(await drawer.call("board.page", input))).toBe("invalid")
    expect(g.record().pages).toEqual([])
  })

  test("a region or page that is not an id is refused by the SDK and nothing is drawn", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    expect(kindOf(await drawer.call("board.page", { region: "two words", page: "plan", markdown: "a" }))).toBe("invalid")
    expect(kindOf(await drawer.call("board.page", { region: "main", page: "", markdown: "a" }))).toBe("invalid")
    expect(g.record().pages).toEqual([])
  })

  test("no shape operation is a board call: shapes in the input are refused", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    expect(kindOf(await drawer.call("board.page", { region: "main", page: "plan", markdown: "a", shapes: [] }))).toBe("invalid")
    expect(Object.keys(board.actions).sort()).toEqual(["add", "move", "page", "remove", "reopen", "reply", "resolve", "threads"])
  })
})

describe("board.add, board.move and board.remove", () => {
  test("add proposes the region it names on the caller's own board, by the caller, and answers the proposal's id", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    const answer = await drawer.call("board.add", { region: "running", title: "Always running", component: "always-running", source: "garden.running", ...AREA })
    const waiting = g.board(tendyOf(drawer.caller.who)).proposals
    expect(answer).toEqual(done("proposed", waiting[0]!.id))
    expect(waiting.map((one) => [one.by, one.edit])).toEqual([[drawer.caller.who, { kind: "add", region: { id: "running", title: "Always running", area: AREA, component: "always-running", source: { name: "garden.running", params: {} } } }]] as never)
  })

  test("add with no title proposes a region with none, and a source's parameters are written as name=value pairs joined by &", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    await drawer.call("board.add", { region: "sketch", component: "drawn", source: "garden.drawing", params: "drawing=garden%20plan", ...AREA })
    const [proposal] = g.board(tendyOf(drawer.caller.who)).proposals
    expect(proposal!.edit).toEqual({ kind: "add", region: { id: "sketch", title: null, area: AREA, component: "drawn", source: { name: "garden.drawing", params: { drawing: "garden plan" } } } })
  })

  test("move proposes a region's new area, and remove proposes taking a region off", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    const moved = await drawer.call("board.move", { region: "asks", ...AREA })
    const removed = await drawer.call("board.remove", { region: "conversation" })
    const edits = g.board(tendyOf(drawer.caller.who)).proposals.map((one) => one.edit)
    expect([kindOf(moved), kindOf(removed)]).toEqual(["done", "done"])
    expect(edits).toEqual([{ kind: "move", region: "asks", area: AREA }, { kind: "remove", region: "conversation" }])
  })

  test("a bad area, an unknown component, missing parameters and a parameter named twice are refused in words, and nothing waits", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    const offGrid = await drawer.call("board.move", { region: "asks", column: 13, row: 1, columns: 1, rows: 1 })
    const unknown = await drawer.call("board.add", { region: "x", component: "carousel", source: "garden.running", ...AREA })
    const missing = await drawer.call("board.add", { region: "sketch", component: "drawn", source: "garden.drawing", ...AREA })
    const twice = await drawer.call("board.add", { region: "sketch", component: "drawn", source: "garden.drawing", params: "drawing=a&drawing=b", ...AREA })
    expect(whyOf(offGrid)).toBe("a board does not take this edit: edit.area.column must be a whole number from 1 to 12")
    expect([kindOf(unknown), whyOf(unknown)]).toEqual(["invalid", expect.stringContaining('"always-running"') as never])
    expect(whyOf(missing)).toBe('The proposal does not apply: Region "sketch": garden.drawing needs drawing. Missing: drawing.')
    expect(whyOf(twice)).toBe("params names drawing twice: give each parameter once, as name=value pairs joined by &")
    expect(g.board(tendyOf(drawer.caller.who)).proposals).toEqual([])
  })
})

describe("board.threads, board.reply, board.resolve and board.reopen", () => {
  const commented = async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    const me = tendyOf(drawer.caller.who)
    await drawer.call("board.page", { region: "canvas", page: "plan", markdown: "# Plan\n\nShip on Friday." })
    const letter = {
      kind: "comments",
      to: me,
      comments: [
        { page: "plan", on: { kind: "element", selector: "p:nth-of-type(1)", quote: "Ship on Friday." }, body: "Which Friday?", mark: null },
        { page: "plan", on: { kind: "page" }, body: "Shorter, please.", mark: null },
      ],
    }
    expect(await g.comment(letter as never, "draft-1")).toEqual(done("sent", 2))
    const [first, second] = g.record().threads.map((one) => one.id)
    return { g, drawer, name: g.roster.roster().entries.find((one) => one.id === me)!.name, first: first!, second: second! }
  }

  test("threads lists each open thread's id, page, what it is on, the person's words and the replies, with hands by name", async () => {
    const { g, drawer, name, first, second } = await commented()
    await drawer.call("board.reply", { thread: first, body: "The 20th." })
    await g.press(g.home).reply(first, "Thanks.")
    await drawer.call("board.resolve", { thread: second })
    const listed = await drawer.call("board.threads", {})
    const at = new Date(g.clock.now()).toISOString()
    expect(listed).toEqual(
      done("threads", [
        {
          thread: first,
          page: "plan",
          on: 'the words "Ship on Friday."',
          body: "Which Friday?",
          at,
          replies: [
            { from: name, body: "The 20th.", at },
            { from: "the person", body: "Thanks.", at },
          ],
        },
      ]),
    )
  })

  test("reply, resolve and reopen act as the caller, by the thread id", async () => {
    const { g, drawer, first } = await commented()
    expect(await drawer.call("board.reply", { thread: first, body: "fixed in the next push" })).toEqual(done("replied", first))
    expect(await drawer.call("board.resolve", { thread: first })).toEqual(done("resolved", first))
    expect(g.record().threads[0]!.resolved?.by).toEqual(drawer.caller.who)
    expect(await g.press(g.home).resolve(first, true)).toEqual(done("resolved", first))
    expect(g.record().threads[0]!.resolved?.by).toEqual(drawer.caller.who)
    expect(await drawer.call("board.reopen", { thread: first })).toEqual(done("reopened", first))
    expect(g.record().threads[0]!.resolved).toBeNull()
    expect(g.record().threads[0]!.replies.map((one) => [one.from, one.body])).toEqual([[drawer.caller.who, "fixed in the next push"]])
  })

  test("another Tendy lists none of the threads, and its reply and resolve are refused", async () => {
    const { g, first } = await commented()
    const other = g.wear("drawer")
    expect(await other.call("board.threads", {})).toEqual(done("threads", []))
    expect([kindOf(await other.call("board.reply", { thread: first, body: "mine" })), kindOf(await other.call("board.resolve", { thread: first }))]).toEqual(["denied", "denied"])
  })

  test("threads only reads", () => {
    expect([board.actions.threads.onlyReads, board.actions.reply.onlyReads, board.actions.resolve.onlyReads, board.actions.reopen.onlyReads]).toEqual([true, false, false, false])
  })
})

describe("admission", () => {
  test("a role that does not pick a board call is denied by the garden, and nothing is drawn, replied or resolved", async () => {
    const g = planted()
    const blind = g.wear("blind")
    const inputs: readonly [string, Json][] = [
      ["board.page", { region: "main", page: "plan", markdown: "a" }],
      ["board.reply", { thread: "th-1", body: "b" }],
      ["board.resolve", { thread: "th-1" }],
      ["board.reopen", { thread: "th-1" }],
      ["board.threads", {}],
      ["board.remove", { region: "asks" }],
    ]
    for (const [call, input] of inputs) {
      expect(await blind.call(call, input)).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: `blind does not pick ${call}` } })
    }
    expect(g.record().pages).toEqual([])
  })
})
