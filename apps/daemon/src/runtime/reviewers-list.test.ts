import { describe, expect, test } from "bun:test"

import type { Answer, Tend } from "../../../../packages/tend/src/index"
import fixer from "../../../../roles/fixer/index"
import github from "../../../../toolkits/github/index"
import { answer, detail, ok } from "../../../../toolkits/github/fixtures"
import { HOLDING, ONE } from "../../../../toolkits/pr/fixtures"
import pr from "../../../../toolkits/pr/index"
import { safetyDaemon } from "./test-support/bench"

const inAFolder = { kind: "folder" } as const
const requestedAt = (number: number): string => `https://api.github.com/repos/o/r/pulls/${number}/requested_reviewers`

const why = (answered: Answer): string => (answered.kind === "refused" ? answered.refusal.why : answered.kind)

const requested = async (tend: Tend, number: number, reviewers: readonly string[]): Promise<string> => why(await tend.call("pr.requestReview", { ...ONE, number, reviewers: [...reviewers] }))

describe("on the daemon, a Tendy's request reads the person's list for the garden it stands in", () => {
  test("a garden's own names and Home's go through for a Tendy in that garden; a Tendy in Home reads Home's list alone", async () => {
    const b = await safetyDaemon([github, pr], [{ ...fixer, worksIn: inAFolder }])
    HOLDING.signIn(b.processes)
    const head = await b.wear("fixer")
    if (head.caller.who.kind !== "tendy") throw new Error("the bench wore no Tendy")
    const inGarden = await b.wearUnder(head.caller.who.tendy, "fixer")
    const atHome = await b.wear("fixer")
    expect((await b.write(b.home, "pr.reviewers", [{ login: "fern-dev" }])).kind).toBe("done")
    expect((await b.write(head.caller.who.tendy, "pr.reviewers", [{ login: "moss-dev" }])).kind).toBe("done")
    await inGarden.call("pr.take", ONE)
    await atHome.call("pr.take", { ...ONE, number: 2 })
    answer(b.http, detail(1, 1))
    b.http.respond("POST", requestedAt(1), ok({}))
    answer(b.http, detail(2, 1))
    b.http.respond("POST", requestedAt(2), ok({}))
    const garden = await requested(inGarden, 1, ["fern-dev", "moss-dev"])
    const outside = await requested(atHome, 2, ["moss-dev"])
    const home = await requested(atHome, 2, ["fern-dev"])
    expect([garden, outside.startsWith("moss-dev is not on the person's list of reviewers"), home]).toEqual(["done", true, "done"])
  })
})
