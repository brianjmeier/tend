import { describe, expect, test } from "bun:test"

import { answer, detail, detailOf, drive, flush, head, heads, itemsOf, kindOf, listPage, ok, planted, pull, pulls, status, why } from "./fixtures"
import { caughtUp, DETAIL_STALL_MS } from "./pulls"

const MINUTE = 60_000

describe("a pass", () => {
  test("answers every open pull request with its facts, read now", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1], [2, 1]]))
    answer(http, detail(1, 1))
    answer(http, detail(2, 1))

    const items = itemsOf(await pulls(tend))

    expect(heads(items)).toEqual([head(1, 1), head(2, 1)])
    const first = items[0]
    if (first?.item !== "read") throw new Error("the first pull request was not read")
    expect([first.facts.number, first.facts.mergeable, first.facts.ci, first.facts.draft, first.facts.autoMerge, first.facts.queuePosition]).toEqual([1, "MERGEABLE", "green", false, false, null])
    expect(first.facts.reviews[0]?.state).toBe("APPROVED")
    expect(first.facts.comments[0]?.by.bot).toBe(true)
    expect(first.facts.threads[0]?.openedBy.login).toBe("ana")
    expect(first.readAt).toBe("2026-01-05T09:00:00.000Z")
  })

  test("an unchanged pull request whose detail is under ten minutes old is not read again", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1], [2, 1]]))
    answer(http, detail(1, 1))
    answer(http, detail(2, 1))
    await pulls(tend)
    g.clock.advance(9 * MINUTE)
    answer(http, listPage([[1, 1], [2, 1]]))

    const items = itemsOf(await pulls(tend))

    expect(http.sent().length).toBe(3 + 1)
    expect(heads(items)).toEqual([head(1, 1), head(2, 1)])
    expect(items.every((item) => caughtUp(item, "2026-01-05T09:08:59.000Z"))).toBe(true)
  })

  test("a pull request whose list fields changed is read again alone", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1], [2, 1]]))
    answer(http, detail(1, 1))
    answer(http, detail(2, 1))
    await pulls(tend)
    answer(http, listPage([[1, 1], [2, 2]]))
    answer(http, detail(2, 2))

    const items = itemsOf(await pulls(tend))

    expect(http.sent().length).toBe(3 + 2)
    expect(heads(items)).toEqual([head(1, 1), head(2, 2)])
  })

  test("a detail ten minutes old is read again though its list fields did not change", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1]]))
    answer(http, detail(1, 1))
    await pulls(tend)
    g.clock.advance(10 * MINUTE)
    answer(http, listPage([[1, 1]]))
    answer(http, detail(1, 1))

    await pulls(tend)

    expect(http.sent().length).toBe(2 + 2)
  })

  test("one pull request whose read fails is one failed item naming why, and the others are answered", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1], [2, 1], [3, 1]]))
    answer(http, detail(1, 1))
    answer(http, status(200, [], '{"data": {"repository": '))
    answer(http, detail(3, 1))

    const items = itemsOf(await pulls(tend))

    expect(heads(items)).toEqual([head(1, 1), "#2 failed", head(3, 1)])
    const failed = items[1]
    expect(failed?.item === "failed" && failed.fault.kind).toBe("decode")
    expect(failed?.item === "failed" && failed.why).toStartWith("GitHub's answer could not be read: ")
  })

  test("a pull request whose fields GitHub sent wrong fails only its own item", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1], [2, 1]]))
    answer(http, detail(1, 1))
    answer(http, ok({ data: { viewer: { login: "tend-agent" }, repository: { defaultBranchRef: { name: "main" }, pullRequest: { number: 2, mergeable: 7 } } } }))

    const items = itemsOf(await pulls(tend))

    expect(heads(items)).toEqual([head(1, 1), "#2 failed"])
  })

  test("a pull request's facts say whether it is open, closed or merged, and a state GitHub does not have fails its read", async () => {
    const read = async (state: string): Promise<string> => {
      const g = planted("t0ken")
      answer(g.world.http, listPage([[1, 1]]))
      answer(g.world.http, detailOf({ ...pull(1, 1), state }, { login: "tend" }))
      const item = itemsOf(await pulls(g.wear("lander")))[0]!
      return item.item === "read" ? item.facts.state : item.item
    }
    expect([await read("OPEN"), await read("CLOSED"), await read("MERGED"), await read("LOCKED")]).toEqual(["open", "closed", "merged", "failed"])
  })

  test("a pull request GitHub no longer has open is left out", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1], [2, 1]]))
    answer(http, detail(1, 1))
    answer(http, ok({ data: { repository: { pullRequest: null } } }))

    expect(heads(itemsOf(await pulls(tend)))).toEqual([head(1, 1)])
  })

  test("a read before the last act is not caught up, and a failed item never is", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1]]))
    answer(http, detail(1, 1))

    const [read] = itemsOf(await pulls(tend))

    if (read === undefined) throw new Error("nothing was read")
    expect(caughtUp(read, "2026-01-05T09:00:00.000Z")).toBe(false)
    expect(caughtUp(read, "2026-01-05T08:59:59.000Z")).toBe(true)
    expect(caughtUp({ item: "failed", number: 1, fault: { kind: "timeout" }, why: "GitHub did not answer in time" }, "2026-01-05T08:00:00.000Z")).toBe(false)
  })
})

describe("detail reads", () => {
  test("run four at a time", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]]))
    Array.from({ length: 6 }, () => http.respondNever("POST", "https://api.github.com/graphql"))

    const pass = pulls(tend)
    await flush()
    const first = http.sent().length - 1
    g.clock.advance(DETAIL_STALL_MS)
    await flush()
    const second = http.sent().length - 1
    g.clock.advance(DETAIL_STALL_MS)
    const items = itemsOf(await pass)

    expect([first, second]).toEqual([4, 6])
    expect(items.map((item) => item.item === "failed" && item.fault.kind)).toEqual(Array.from({ length: 6 }, () => "timeout"))
  })

  test("a pass of thirteen stalled details answers inside the tool deadline", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage(Array.from({ length: 13 }, (_, at) => [at + 1, 1] as const)))
    Array.from({ length: 13 }, () => http.respondNever("POST", "https://api.github.com/graphql"))

    const { answer: answered, waited } = await drive(g, pulls(tend), 1_000, 120_000)

    expect(waited).toBeLessThan(60_000)
    expect(itemsOf(answered).length).toBe(13)
  })

  test("a stalled detail read keeps that pull request's last detail this pass, saying when it was read", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1], [2, 1]]))
    answer(http, detail(1, 1))
    answer(http, detail(2, 1))
    await pulls(tend)
    g.clock.advance(MINUTE)
    answer(http, listPage([[1, 2], [2, 2]]))
    answer(http, detail(1, 2))
    http.respondNever("POST", "https://api.github.com/graphql")

    const pass = pulls(tend)
    await flush()
    g.clock.advance(DETAIL_STALL_MS)
    const items = itemsOf(await pass)

    expect(heads(items)).toEqual([head(1, 2), head(2, 1)])
    const kept = items[1]
    expect(kept?.item === "read" && kept.readAt).toBe("2026-01-05T09:00:00.000Z")
    expect(kept !== undefined && caughtUp(kept, "2026-01-05T09:00:00.000Z")).toBe(false)
  })
})

describe("the token", () => {
  test("a read without the token is refused naming the secret to set, and sends nothing", async () => {
    const g = planted(null)
    const tend = g.wear("lander")

    const answered = await pulls(tend)

    expect(kindOf(answered)).toBe("invalid")
    expect(why(answered)).toBe("github.token is not given yet: set the GitHub token in settings")
    expect(g.world.http.sent()).toEqual([])
  })

  test("a token GitHub refuses is refused naming the secret, and the pass starts no read after the refusal", async () => {
    const g = planted("expired")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]]))
    answer(http, status(401, [], '{"message": "Bad credentials"}'))

    const answered = await pulls(tend)

    expect(kindOf(answered)).toBe("invalid")
    expect(why(answered)).toBe("GitHub refused github.token (HTTP 401): set a token GitHub accepts in settings")
    const asked = http.sent().map((request) => (JSON.parse(new TextDecoder().decode(request.body)) as { variables: { number?: number } }).variables.number ?? "list")
    expect(asked).toEqual(["list", 1, 2, 3, 4])
  })

  test("a list read GitHub refuses the token for sends nothing after it", async () => {
    const g = planted("expired")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, status(401, [], '{"message": "Bad credentials"}'))

    const answered = await pulls(tend)

    expect(kindOf(answered)).toBe("invalid")
    expect(http.sent().length).toBe(1)
  })

  test("the token goes to GitHub as a bearer header", async () => {
    const g = planted("s3cret")
    const tend = g.wear("lander")
    const http = g.world.http
    answer(http, listPage([]))

    await pulls(tend)

    expect(http.sent()[0]?.headers).toContainEqual(["authorization", "bearer s3cret"])
  })
})

describe("cancelling", () => {
  test("a call dropped at the tool deadline sends no further request", async () => {
    const g = planted("t0ken")
    const tend = g.wear("lander")
    const http = g.world.http
    http.respondNever("POST", "https://api.github.com/graphql")
    answer(http, listPage([[1, 1]]))

    const pass = pulls(tend)
    await flush()
    g.clock.advance(60_000)
    const answered = await pass
    await flush()
    g.clock.advance(60_000)
    await flush()

    expect(kindOf(answered)).toBe("unreachable")
    expect(http.sent().length).toBe(1)
  })
})
