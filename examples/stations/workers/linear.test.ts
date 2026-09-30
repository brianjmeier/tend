import { describe, expect, test } from "bun:test"

import {
  assignedLinearTickets,
  linearTicketDisposition,
  type CommandRunner,
} from "./linear"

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

describe("the Workers Linear feed", () => {
  test("asks Linear for my active tickets and keeps their project", async () => {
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
                    identifier: "TEN-15",
                    title: "Ship workers",
                    url: "https://linear.app/tend/issue/TEN-15",
                    project: { name: "Canvas" },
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
        identifier: "TEN-15",
        title: "Ship workers",
        url: "https://linear.app/tend/issue/TEN-15",
        project: "Canvas",
      },
    ])
    expect(calls).toHaveLength(1)
    expect(calls[0]?.slice(0, 2)).toEqual(["linear", "api"])
    expect(calls[0]?.[2]).toContain("assignee: { isMe: { eq: true } }")
    expect(calls[0]?.[2]).toContain('["unstarted", "started"]')
  })

  test("paginates assigned tickets to exhaustion", async () => {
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
    expect(JSON.parse(calls[1]![4]!)).toEqual({ after: "page-2" })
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

  test("fails the complete snapshot when a later page fails", async () => {
    let calls = 0
    const runner: CommandRunner = {
      run: async () => {
        calls += 1
        if (calls === 2) {
          return { exitCode: 9, stdout: "", stderr: "page failed" }
        }
        return {
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            data: {
              issues: {
                nodes: [],
                pageInfo: { hasNextPage: true, endCursor: "page-2" },
              },
            },
          }),
        }
      },
    }

    await expect(assignedLinearTickets(runner)).rejects.toThrow(
      "linear exited with status 9. page failed",
    )
    expect(calls).toBe(2)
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

  test("positively distinguishes assigned, unassigned, and done tickets", async () => {
    for (const fixture of [
      { assignee: { id: "viewer" }, type: "started", expected: "active" },
      { assignee: { id: "someone-else" }, type: "started", expected: "unassigned" },
      { assignee: { id: "viewer" }, type: "completed", expected: "done" },
    ] as const) {
      const calls: string[][] = []
      await expect(
        linearTicketDisposition("TEN-15", {
          run: async (argv) => {
            calls.push([...argv])
            return {
              exitCode: 0,
              stderr: "",
              stdout: JSON.stringify({
                data: {
                  viewer: { id: "viewer" },
                  issue: {
                    identifier: "TEN-15",
                    assignee: fixture.assignee,
                    state: { type: fixture.type },
                  },
                },
              }),
            }
          },
        }),
      ).resolves.toBe(fixture.expected)
      expect(JSON.parse(calls[0]![4]!)).toEqual({ identifier: "TEN-15" })
    }
  })

  test("refuses an absent or ambiguous point read", async () => {
    for (const issue of [null, {
      identifier: "TEN-15",
      assignee: { id: "viewer" },
      state: { type: "future-state" },
    }]) {
      await expect(
        linearTicketDisposition("TEN-15", {
          run: async () => ({
            exitCode: 0,
            stderr: "",
            stdout: JSON.stringify({
              data: { viewer: { id: "viewer" }, issue },
            }),
          }),
        }),
      ).rejects.toThrow("Linear returned an invalid response.")
    }
  })

  test("speaks the approved failures", async () => {
    await expect(
      assignedLinearTickets({
        run: async () => ({ exitCode: 7, stdout: "", stderr: "auth failed" }),
      }),
    ).rejects.toThrow("linear exited with status 7. auth failed")

    await expect(
      assignedLinearTickets({
        run: async () => ({ exitCode: 0, stdout: "{}", stderr: "" }),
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
                    identifier: "TEN-15",
                    title: "Ship workers",
                    url: "javascript:alert(1)",
                    project: null,
                  },
                ],
              },
            },
          }),
        }),
      }),
    ).rejects.toThrow("Linear returned an invalid response.")
  })

  test("fails the complete snapshot on hostile identities, fields, and duplicates", async () => {
    const valid = {
      identifier: "TEN-15",
      title: "Ship workers",
      url: "https://linear.app/tend/issue/TEN-15",
      project: { name: "Canvas" },
    }
    const invalidNodes = [
      [{ ...valid, identifier: "" }],
      [{ ...valid, identifier: " TEN-15" }],
      [{ ...valid, identifier: "TEN-15 · forged" }],
      [{ ...valid, title: "" }],
      [{ ...valid, title: "Ship\nworkers" }],
      [{ ...valid, title: "Ship\u2028workers" }],
      [{ ...valid, title: "x".repeat(501) }],
      [{ ...valid, url: "https://example.com/tend/issue/TEN-15" }],
      [{ ...valid, url: "https://linear.app/other/issue/TEN-15" }],
      [{ ...valid, url: "https://linear.app/tend/issue/TEN-16" }],
      [{ ...valid, url: "https://linear.app/tend/issue/TEN-15?utm=bad" }],
      [{ ...valid, project: { name: "" } }],
      [{ ...valid, project: { name: "Canvas\u0000" } }],
      [{ ...valid, project: { name: "x".repeat(101) } }],
      [valid, valid],
    ]
    for (const nodes of invalidNodes) {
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
