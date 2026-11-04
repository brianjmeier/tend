import { afterEach, expect, test } from "bun:test"

import { tendOf, type Tend } from "./testing/tend"
import { ME } from "./testing/world"

const stands: Tend[] = []
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose() })

test("a review of someone else's PR launches on the station's ladder: its spawn names no model, whatever the first line runs on", async () => {
  const tend = await tendOf({ switches: { reviewing: "on" }, firstLine: { model: "litellm/fireworks/global/deepseek-v4-1-flash", thinkingLevel: "xhigh" }, prs: [{ number: 7, ci: "green", requestedReviewers: [ME] }] })
  stands.push(tend)
  await tend.tick()
  const [review] = tend.happened.filter((event) => event.kind === "started")
  expect(review).toMatchObject({ pr: 7, goal: expect.stringContaining("Review PR #7") })
  expect(review).not.toHaveProperty("model")
  expect(review).not.toHaveProperty("thinkingLevel")
})
