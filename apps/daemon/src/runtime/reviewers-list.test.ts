import { describe, expect, test } from "bun:test"

import type { Answer, Tend } from "../../../../packages/tend/src/index"
import fixer from "../../../../roles/fixer/index"
import safetyReviewer from "../../../../roles/safety-reviewer/index"
import github from "../../../../toolkits/github/index"
import { answer, detail, ok } from "../../../../toolkits/github/fixtures"
import { HOLDING, ONE } from "../../../../toolkits/pr/fixtures"
import pr from "../../../../toolkits/pr/index"
import safetyRulesToolkit from "../../../../toolkits/safety-rules/index"
import { safetyDaemon } from "./test-support/bench"

const inAFolder = { kind: "folder" } as const
const requestedAt = (number: number): string => `https://api.github.com/repos/o/r/pulls/${number}/requested_reviewers`

const requested = (tend: Tend, number: number, reviewers: readonly string[]): Promise<Answer> => tend.call("pr.requestReview", { ...ONE, number, reviewers: [...reviewers] })

describe("on the daemon, Safety reads the person's list of reviewers for the garden the Tendy stands in", () => {
  test("a garden's own names and Home's are allowed by rule and sent for a Tendy in that garden; a Tendy in Home asking a name only that garden lists goes to a reviewer, and nothing of it is sent", async () => {
    const b = await safetyDaemon([safetyRulesToolkit, github, pr], [{ ...fixer, worksIn: inAFolder }, safetyReviewer])
    b.env.set("HOME", "/Users/person")
    HOLDING.signIn(b.processes)
    const head = await b.wear("fixer")
    if (head.caller.who.kind !== "tendy") throw new Error("the bench wore no Tendy")
    const inGarden = await b.wearUnder(head.caller.who.tendy, "fixer")
    const atHome = await b.wear("fixer")
    expect((await b.write(b.home, "pr.reviewers", [{ login: "fern-dev" }])).kind).toBe("done")
    expect((await b.write(head.caller.who.tendy, "pr.reviewers", [{ login: "moss-dev" }])).kind).toBe("done")
    answer(b.http, detail(1, 1))
    b.http.respond("POST", requestedAt(1), ok({}))
    answer(b.http, detail(2, 1))
    b.http.respond("POST", requestedAt(2), ok({}))
    const garden = await requested(inGarden, 1, ["fern-dev", "moss-dev"])
    const home = await requested(atHome, 2, ["fern-dev"])
    const before = b.helpers().length
    void requested(atHome, 2, ["moss-dev"])
    const posted = b.http.sent().filter((one) => one.method === "POST" && one.url.endsWith("/requested_reviewers"))
    expect([garden.kind, home.kind, posted.map((one) => one.url)]).toEqual(["done", "done", [requestedAt(1), requestedAt(2)]])
    for (let flush = 0; flush < 2_000 && b.helpers().length === before; flush += 1) await Promise.resolve()
    expect([b.helpers().length - before, b.http.sent().filter((one) => one.method === "POST" && one.url.endsWith("/requested_reviewers")).length]).toEqual([1, 2])
  })
})
