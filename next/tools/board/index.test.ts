import { describe, expect, test } from "bun:test"

import { defineRole, doneAll, done, type Answer, type Json } from "tend"
import { garden } from "tend/testing"

import board from "./index"

const role = (id: string, tools: readonly string[]) =>
  defineRole({ id, tools, listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

const planted = () => garden({ tools: [board], roles: [role("drawer", ["board.page", "board.reply", "board.resolve"]), role("blind", [])] })

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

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
    expect(Object.keys(board.actions).sort()).toEqual(["page", "reply", "resolve"])
  })
})

describe("board.reply and board.resolve", () => {
  test("replies on a thread as the caller", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    expect(await drawer.call("board.reply", { thread: "th-7", body: "fixed in the next push" })).toEqual(done("replied", "th-7"))
    expect(g.record().replies).toEqual([{ by: drawer.caller.who, thread: "th-7", body: "fixed in the next push" }] as never)
  })

  test("resolves a thread as the caller", async () => {
    const g = planted()
    const drawer = g.wear("drawer")
    expect(await drawer.call("board.resolve", { thread: "th-7" })).toEqual(done("resolved", "th-7"))
    expect(g.record().resolves).toEqual([{ by: drawer.caller.who, thread: "th-7" }] as never)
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
    ]
    for (const [call, input] of inputs) {
      expect(await blind.call(call, input)).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: `blind does not pick ${call}` } })
    }
    expect(g.record().pages).toEqual([])
    expect(g.record().replies).toEqual([])
    expect(g.record().resolves).toEqual([])
  })
})
