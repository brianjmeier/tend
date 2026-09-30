import { describe, expect, test } from "bun:test"

import {
  pullRequestByNumber,
  authoredPullRequests,
  type CommandRunner,
} from "./github"

const graphQLPageValue = (
  nodes: readonly unknown[],
  pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null } = {
    hasNextPage: false,
    endCursor: null,
  },
  checkPageInfo: {
    readonly hasNextPage: boolean
    readonly endCursor: string | null
  } = { hasNextPage: false, endCursor: null },
) => ({
    data: {
      search: {
        nodes: nodes.map((node) => {
          if (typeof node !== "object" || node === null || Array.isArray(node)) {
            return node
          }
          const value = node as Record<string, unknown>
          return {
            ...value,
            statusCheckRollup:
              value.statusCheckRollup === null
                ? null
                : {
                    contexts: {
                      nodes: value.statusCheckRollup,
                      pageInfo: checkPageInfo,
                    },
                  },
          }
        }),
        pageInfo,
      },
    },
  })

const graphQLPage = (
  nodes: readonly unknown[],
  pageInfo?: { readonly hasNextPage: boolean; readonly endCursor: string | null },
  checkPageInfo?: {
    readonly hasNextPage: boolean
    readonly endCursor: string | null
  },
): string => JSON.stringify(graphQLPageValue(nodes, pageInfo, checkPageInfo))

const validPullRequest = (number: number) => ({
  number,
  title: `Pull request ${number}`,
  url: `https://github.com/brianjmeier/michiadas/pull/${number}`,
  state: "OPEN",
  headRefName: `branch-${number}`,
  baseRefName: "main",
  isCrossRepository: false,
  statusCheckRollup: [],
})

describe("the PR Babysitters GitHub feed", () => {
  test("asks for my open pull requests and decodes CI", async () => {
    const calls: string[][] = []
    const runner: CommandRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return {
          exitCode: 0,
          stderr: "",
          stdout: graphQLPage([
            {
              number: 42,
              title: "Ship canvas",
              url: "https://github.com/brianjmeier/michiadas/pull/42",
              state: "OPEN",
              headRefName: "canvas",
              baseRefName: "main",
              isCrossRepository: false,
              statusCheckRollup: [
                {
                  __typename: "CheckRun",
                  name: "test",
                  status: "COMPLETED",
                  conclusion: "FAILURE",
                },
                {
                  __typename: "StatusContext",
                  context: "deploy",
                  state: "PENDING",
                },
              ],
            },
          ]),
        }
      },
    }

    await expect(authoredPullRequests(runner)).resolves.toEqual([
      {
        number: 42,
        title: "Ship canvas",
        url: "https://github.com/brianjmeier/michiadas/pull/42",
        state: "OPEN",
        headRefName: "canvas",
        baseRefName: "main",
        isCrossRepository: false,
        checks: { state: "failing", failing: ["test"] },
      },
    ])
    expect(calls[0]?.slice(0, 3)).toEqual(["gh", "api", "graphql"])
    expect(calls[0]).toContain(
      "search=repo:brianjmeier/michiadas is:pr is:open author:@me",
    )
  })

  test("paginates more than 100 authored pull requests to exhaustion", async () => {
    const calls: string[][] = []
    const pages = [
      graphQLPage(
        Array.from({ length: 100 }, (_, index) => validPullRequest(index + 1)),
        { hasNextPage: true, endCursor: "cursor-100" },
      ),
      graphQLPage([validPullRequest(101)]),
    ]
    const pullRequests = await authoredPullRequests({
      run: async (argv) => {
        calls.push([...argv])
        return { exitCode: 0, stderr: "", stdout: pages[calls.length - 1]! }
      },
    })

    expect(pullRequests).toHaveLength(101)
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain("after=cursor-100")
  })

  test("fails the complete snapshot when a later GitHub page fails", async () => {
    let call = 0
    await expect(
      authoredPullRequests({
        run: async () =>
          call++ === 0
            ? {
                exitCode: 0,
                stderr: "",
                stdout: graphQLPage([validPullRequest(1)], {
                  hasNextPage: true,
                  endCursor: "next",
                }),
              }
            : { exitCode: 1, stderr: "page failed", stdout: "" },
      }),
    ).rejects.toThrow("gh exited with status 1. page failed")
  })

  test("rejects GraphQL errors, incomplete pages, and partial check rollups", async () => {
    const complete = graphQLPageValue([validPullRequest(1)])
    const malformed = [
      JSON.stringify({ ...complete, errors: [{ message: "partial" }] }),
      graphQLPage([validPullRequest(1)], {
        hasNextPage: true,
        endCursor: null,
      }),
      graphQLPage([], { hasNextPage: true, endCursor: "next" }),
      graphQLPage(
        [validPullRequest(1)],
        undefined,
        { hasNextPage: true, endCursor: "checks-next" },
      ),
      JSON.stringify({ data: { search: { nodes: [null] } } }),
    ]
    for (const stdout of malformed) {
      await expect(
        authoredPullRequests({
          run: async () => ({ exitCode: 0, stderr: "", stdout }),
        }),
      ).rejects.toThrow("GitHub returned an invalid response.")
    }
  })

  test("rejects a repeated pagination cursor", async () => {
    let call = 0
    await expect(
      authoredPullRequests({
        run: async () => ({
          exitCode: 0,
          stderr: "",
          stdout: graphQLPage([validPullRequest(++call)], {
            hasNextPage: true,
            endCursor: "same-cursor",
          }),
        }),
      }),
    ).rejects.toThrow("GitHub returned an invalid response.")
  })

  test("fails closed on an unbounded sequence of unique cursors", async () => {
    let calls = 0
    await expect(
      authoredPullRequests({
        run: async () => {
          calls += 1
          if (calls > 1_000) throw new Error("read past pagination bound")
          return {
            exitCode: 0,
            stderr: "",
            stdout: graphQLPage([validPullRequest(calls)], {
              hasNextPage: true,
              endCursor: `cursor-${calls}`,
            }),
          }
        },
      }),
    ).rejects.toThrow("GitHub returned an invalid response.")
    expect(calls).toBe(1_000)
  })

  test("speaks the approved failures", async () => {
    await expect(
      authoredPullRequests({
        run: async () => ({ exitCode: 4, stdout: "", stderr: "auth failed" }),
      }),
    ).rejects.toThrow("gh exited with status 4. auth failed")
    await expect(
      authoredPullRequests({
        run: async () => ({ exitCode: 0, stdout: "{}", stderr: "" }),
      }),
    ).rejects.toThrow("GitHub returned an invalid response.")
  })

  test("reads an authored pull request after it leaves the open list", async () => {
    const calls: string[][] = []
    const runner: CommandRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return {
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            number: 42,
            title: "Ship canvas",
            url: "https://github.com/brianjmeier/michiadas/pull/42",
            state: "OPEN",
            headRefName: "canvas",
            baseRefName: "main",
            isCrossRepository: false,
            statusCheckRollup: [],
          }),
        }
      },
    }

    await expect(pullRequestByNumber(42, runner)).resolves.toMatchObject({
      number: 42,
      state: "OPEN",
    })
    expect(calls[0]?.slice(0, 4)).toEqual(["gh", "pr", "view", "42"])
  })

  test("refuses a mismatched pull request identity", async () => {
    await expect(
      pullRequestByNumber(42, {
        run: async () => ({
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            number: 41,
            title: "Different pull request",
            url: "https://github.com/brianjmeier/michiadas/pull/41",
            state: "OPEN",
            headRefName: "different",
            baseRefName: "main",
            isCrossRepository: false,
            statusCheckRollup: [],
          }),
        }),
      }),
    ).rejects.toThrow("GitHub returned an invalid response.")
  })

  test("refuses a non-integral pull request identity", async () => {
    await expect(
      authoredPullRequests({
        run: async () => ({
          exitCode: 0,
          stderr: "",
          stdout: graphQLPage([
            {
              number: 1.5,
              title: "Invalid pull request",
              url: "https://github.com/brianjmeier/michiadas/pull/1",
              state: "OPEN",
              headRefName: "invalid",
              baseRefName: "main",
              isCrossRepository: false,
              statusCheckRollup: [],
            },
          ]),
        }),
      }),
    ).rejects.toThrow("GitHub returned an invalid response.")
  })

  test("refuses unsafe links and unknown pull request states", async () => {
    for (const override of [
      { url: "javascript:alert(1)" },
      { state: "UNKNOWN" },
    ]) {
      await expect(
        authoredPullRequests({
          run: async () => ({
            exitCode: 0,
            stderr: "",
            stdout: graphQLPage([
              {
                number: 42,
                title: "Invalid pull request",
                url: "https://github.com/brianjmeier/michiadas/pull/42",
                state: "OPEN",
                headRefName: "invalid",
                baseRefName: "main",
                isCrossRepository: false,
                statusCheckRollup: [],
                ...override,
              },
            ]),
          }),
        }),
      ).rejects.toThrow("GitHub returned an invalid response.")
    }
  })

  test("fails closed on hostile provenance, fields, and duplicate PR identities", async () => {
    const valid = {
      number: 42,
      title: "Ship canvas",
      url: "https://github.com/brianjmeier/michiadas/pull/42",
      state: "OPEN",
      headRefName: "canvas",
      baseRefName: "main",
      isCrossRepository: false,
      statusCheckRollup: [],
    }
    for (const pullRequests of [
      [{ ...valid, title: "" }],
      [{ ...valid, title: "Ship\ncanvas" }],
      [{ ...valid, title: "x".repeat(501) }],
      [{ ...valid, url: "https://example.com/brianjmeier/michiadas/pull/42" }],
      [{ ...valid, url: "https://github.com/other/repo/pull/42" }],
      [{ ...valid, url: "https://github.com/brianjmeier/michiadas/pull/41" }],
      [{ ...valid, url: "https://github.com/brianjmeier/michiadas/pull/42?diff=split" }],
      [{ ...valid, headRefName: "" }],
      [{ ...valid, baseRefName: "main\u0000" }],
      [{ ...valid, headRefName: "x".repeat(256) }],
      [valid, valid],
    ]) {
      await expect(
        authoredPullRequests({
          run: async () => ({
            exitCode: 0,
            stderr: "",
            stdout: graphQLPage(pullRequests),
          }),
        }),
      ).rejects.toThrow("GitHub returned an invalid response.")
    }
  })

  test("allow-lists every CI enum and rejects inconsistent or future values", async () => {
    const valid = {
      number: 42,
      title: "Ship canvas",
      url: "https://github.com/brianjmeier/michiadas/pull/42",
      state: "OPEN",
      headRefName: "canvas",
      baseRefName: "main",
      isCrossRepository: false,
    }
    for (const statusCheckRollup of [
      [{ __typename: "StatusContext", context: "deploy", state: "ALIEN" }],
      [{ __typename: "CheckRun", name: "test", status: "ALIEN", conclusion: null }],
      [{ __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "ALIEN" }],
      [{ __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: null }],
      [{ __typename: "CheckRun", name: "test", status: "IN_PROGRESS", conclusion: "SUCCESS" }],
    ]) {
      await expect(
        authoredPullRequests({
          run: async () => ({
            exitCode: 0,
            stderr: "",
            stdout: graphQLPage([{ ...valid, statusCheckRollup }]),
          }),
        }),
      ).rejects.toThrow("GitHub returned an invalid response.")
    }
  })
})
