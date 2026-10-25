import { describe, expect, test } from "bun:test"
import { isCheckerAnswered } from "./parking"

const judged = (...checks: { verdict: string; by: string }[]) => ({ checks: async () => ({ checks }) })

describe("whether the Safety checker is answering", () => {
  test("its newest own verdict decides: a judged call means it answers, an unavailable one means it does not", async () => {
    expect(await isCheckerAnswered(judged({ verdict: "refused", by: "checker" }, { verdict: "unavailable", by: "checker" }))).toBe(true)
    expect(await isCheckerAnswered(judged({ verdict: "unavailable", by: "checker" }, { verdict: "allowed", by: "checker" }))).toBe(false)
  })

  test("repeats and the person's allow-once say nothing about the checker", async () => {
    expect(await isCheckerAnswered(judged({ verdict: "allowed", by: "once" }, { verdict: "allowed", by: "repeat" }, { verdict: "unavailable", by: "checker" }))).toBe(false)
    expect(await isCheckerAnswered(judged())).toBe(false)
  })
})
