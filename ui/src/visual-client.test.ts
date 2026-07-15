import { describe, expect, test } from "bun:test"

import { createVisualTendClient } from "./visual-client"
import { getVisualState } from "./visual-fixtures"

const afterVisualSnapshot = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 0))

describe("stateful visual client", () => {
  test("publishes the snapshot that removes a successfully archived session", async () => {
    const client = createVisualTendClient(getVisualState("populated"))
    let publications = 0
    client.subscribe(() => publications += 1)

    await client.archiveSession("PR #124 · Add buy screen")
    await afterVisualSnapshot()

    expect(publications).toBe(1)
    expect(
      client.getState().snapshot?.contexts[0]?.sessions.map((session) => session.id),
    ).toEqual(["PR #123 · Fix login button"])
  })

  test("publishes the snapshot that moves a session to its destination", async () => {
    const client = createVisualTendClient(getVisualState("populated"))

    await client.transferSession("Add buy endpoint", "pr-reviewers")
    await afterVisualSnapshot()

    const contexts = client.getState().snapshot?.contexts
    expect(
      contexts?.find((context) => context.id === "workers")?.sessions
        .map((session) => session.id),
    ).not.toContain("Add buy endpoint")
    expect(
      contexts?.find((context) => context.id === "pr-reviewers")?.sessions
        .map((session) => session.id),
    ).toContain("Add buy endpoint")
  })
})
