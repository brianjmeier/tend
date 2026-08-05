import { describe, expect, test } from "bun:test"

import { assignedLinearTickets, type CommandRunner } from "./linear"

const invalidCursors = [
  ["NUL", "\u0000cursor"],
  ["C0 boundary", "cursor\u001f"],
  ["DEL", "cursor\u007f"],
  ["U+0085", "cursor\u0085"],
  ["C1 boundary", "cursor\u009f"],
  ["U+2028", "cursor\u2028"],
  ["U+2029", "cursor\u2029"],
  ["whitespace-only", " \t "],
  ["1,025-code-unit", "x".repeat(1_025)],
] as const

const cursorPage = (endCursor: string | null, hasNextPage: boolean) => ({
  exitCode: 0,
  stderr: "",
  stdout: JSON.stringify({
    data: { issues: { nodes: [], pageInfo: { hasNextPage, endCursor } } },
  }),
})

describe("the Planner Linear feed", () => {
  test("returns my active tickets with project and link data", async () => {
    const calls: string[][] = []
    const runner: CommandRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return {
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            data: {
              issues: {
                nodes: [
                  {
                    identifier: "TEN-16",
                    title: "Ship planner",
                    url: "https://linear.app/tend/issue/TEN-16",
                    project: { name: "Canvas" },
                  },
                  {
                    identifier: "TEN-17",
                    title: "Unprojected",
                    url: "https://linear.app/tend/issue/TEN-17",
                    project: null,
                  },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          }),
        }
      },
    }

    await expect(assignedLinearTickets(runner)).resolves.toEqual([
      {
        identifier: "TEN-16",
        title: "Ship planner",
        url: "https://linear.app/tend/issue/TEN-16",
        project: "Canvas",
      },
      {
        identifier: "TEN-17",
        title: "Unprojected",
        url: "https://linear.app/tend/issue/TEN-17",
        project: null,
      },
    ])
    expect(calls[0]?.slice(0, 2)).toEqual(["linear", "api"])
  })

  test("paginates every assigned ticket into the planner", async () => {
    const calls: string[][] = []
    const nodes = Array.from({ length: 101 }, (_, index) => ({
      identifier: `TEN-${index + 1}`,
      title: `Ticket ${index + 1}`,
      url: `https://linear.app/tend/issue/TEN-${index + 1}`,
      project: null,
    }))
    const runner: CommandRunner = {
      run: async (argv) => {
        calls.push([...argv])
        const variables = JSON.parse(argv[4]!) as { after: string | null }
        const first = variables.after === null
        return {
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            data: {
              issues: {
                nodes: first ? nodes.slice(0, 100) : nodes.slice(100),
                pageInfo: first
                  ? { hasNextPage: true, endCursor: "page-2" }
                  : { hasNextPage: false, endCursor: null },
              },
            },
          }),
        }
      },
    }

    await expect(assignedLinearTickets(runner)).resolves.toHaveLength(101)
    expect(calls).toHaveLength(2)
  })

  test.each(invalidCursors)(
    "rejects a malformed %s cursor before another Linear call",
    async (_label, cursor) => {
      let calls = 0
      const runner: CommandRunner = {
        run: async () => {
          calls += 1
          return calls === 1
            ? cursorPage(cursor, true)
            : cursorPage(null, false)
        },
      }

      await expect(assignedLinearTickets(runner)).rejects.toThrow(
        "Linear returned an invalid response.",
      )
      expect(calls).toBe(1)
    },
  )

  test("accepts the 1,024-code-unit cursor boundary", async () => {
    const cursor = "x".repeat(1_024)
    const calls: string[][] = []
    const runner: CommandRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return calls.length === 1
          ? cursorPage(cursor, true)
          : cursorPage(null, false)
      },
    }

    await expect(assignedLinearTickets(runner)).resolves.toEqual([])
    expect(calls).toHaveLength(2)
    expect(JSON.parse(calls[1]![4]!)).toEqual({ after: cursor })
  })

  test("rejects a repeated cursor without requesting a third page", async () => {
    let calls = 0
    await expect(
      assignedLinearTickets({
        run: async () => {
          calls += 1
          return cursorPage("same-cursor", true)
        },
      }),
    ).rejects.toThrow("Linear returned an invalid response.")
    expect(calls).toBe(2)
  })

  test("rejects an unexhausted feed after the 1,000-page bound", async () => {
    let calls = 0
    await expect(
      assignedLinearTickets({
        run: async () => {
          calls += 1
          return cursorPage(`page-${calls + 1}`, true)
        },
      }),
    ).rejects.toThrow("Linear returned an invalid response.")
    expect(calls).toBe(1_000)
  })

  test("speaks the approved failures", async () => {
    await expect(
      assignedLinearTickets({
        run: async () => ({ exitCode: 3, stdout: "", stderr: "auth failed" }),
      }),
    ).rejects.toThrow("linear exited with status 3. auth failed")
    await expect(
      assignedLinearTickets({
        run: async () => ({ exitCode: 0, stdout: "[]", stderr: "" }),
      }),
    ).rejects.toThrow("Linear returned an invalid response.")
  })

  test("fails closed on a partial GraphQL response", async () => {
    await expect(
      assignedLinearTickets({
        run: async () => ({
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            data: {
              issues: {
                nodes: [],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
            errors: [{ message: "partial snapshot" }],
          }),
        }),
      }),
    ).rejects.toThrow("Linear returned an invalid response.")
  })

  test("refuses an unsafe ticket link", async () => {
    await expect(
      assignedLinearTickets({
        run: async () => ({
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            data: {
              issues: {
                nodes: [
                  {
                    identifier: "TEN-16",
                    title: "Ship planner",
                    url: "javascript:alert(1)",
                    project: null,
                  },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          }),
        }),
      }),
    ).rejects.toThrow("Linear returned an invalid response.")
  })

  test("fails the complete snapshot on hostile identities, fields, and duplicates", async () => {
    const valid = {
      identifier: "TEN-16",
      title: "Ship planner",
      url: "https://linear.app/tend/issue/TEN-16",
      project: { name: "Canvas" },
    }
    for (const nodes of [
      [{ ...valid, identifier: "TEN-16 · forged" }],
      [{ ...valid, title: " Ship planner" }],
      [{ ...valid, title: "Ship\u2028planner" }],
      [{ ...valid, title: "x".repeat(501) }],
      [{ ...valid, url: "https://linear.app/other/issue/TEN-16" }],
      [{ ...valid, url: "https://linear.app/tend/issue/TEN-17" }],
      [{ ...valid, project: { name: "Canvas\nNext" } }],
      [valid, valid],
    ]) {
      await expect(
        assignedLinearTickets({
          run: async () => ({
            exitCode: 0,
            stderr: "",
            stdout: JSON.stringify({
              data: {
                issues: {
                  nodes,
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            }),
          }),
        }),
      ).rejects.toThrow("Linear returned an invalid response.")
    }
  })
})
