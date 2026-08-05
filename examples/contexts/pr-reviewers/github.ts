import type { PullRequest } from "./types"
import {
  type CommandOptions,
  type CommandRunner,
  type CommandResult,
} from "./command"
import {
  assertUniquePullRequests,
  decodePullRequest,
  isRecord,
} from "./github-data"

export const repository = "brianjmeier/michiadas"
const pullRequestFields =
  "number,title,url,state,headRefName,baseRefName,isCrossRepository,statusCheckRollup"
const pullRequestSearchQuery = `
query TendPullRequests($search: String!, $after: String) {
  search(query: $search, type: ISSUE, first: 100, after: $after) {
    nodes {
      ... on PullRequest {
        number
        title
        url
        state
        headRefName
        baseRefName
        isCrossRepository
        statusCheckRollup {
          contexts(first: 100) {
            nodes {
              __typename
              ... on CheckRun { name status conclusion }
              ... on StatusContext { context state }
            }
            pageInfo { hasNextPage endCursor }
          }
        }
      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`

export type { CommandOptions, CommandRunner, CommandResult }

const runGitHub = async (
  runner: CommandRunner,
  argv: readonly string[],
): Promise<unknown> => {
  const result = await runner.run(argv)
  if (result.exitCode !== 0) {
    const detail = result.stderr.trim()
    throw new Error(
      `gh exited with status ${result.exitCode}.${
        detail.length === 0 ? "" : ` ${detail}`
      }`,
    )
  }
  try {
    return JSON.parse(result.stdout) as unknown
  } catch {
    throw new Error("GitHub returned an invalid response.")
  }
}

const invalidResponse = (): never => {
  throw new Error("GitHub returned an invalid response.")
}

const cursorFrom = (value: unknown): string | null => {
  if (value === null) return null
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 4_096 ||
    /[\u0000-\u001f\u007f-\u009f]/.test(value)
  ) {
    return invalidResponse()
  }
  return value
}

const decodeSearchPage = (
  value: unknown,
): { pullRequests: PullRequest[]; nextCursor: string | null } => {
  if (!isRecord(value) || Object.hasOwn(value, "errors") || !isRecord(value.data)) {
    return invalidResponse()
  }
  const search = value.data.search
  if (!isRecord(search) || !Array.isArray(search.nodes) || !isRecord(search.pageInfo)) {
    return invalidResponse()
  }
  if (typeof search.pageInfo.hasNextPage !== "boolean") {
    return invalidResponse()
  }

  const pullRequests = search.nodes.map((node) => {
    if (!isRecord(node)) return invalidResponse()
    const rollup = node.statusCheckRollup
    let checks: unknown[] = []
    if (rollup !== null) {
      if (!isRecord(rollup) || !isRecord(rollup.contexts)) {
        return invalidResponse()
      }
      const contexts = rollup.contexts
      if (
        !Array.isArray(contexts.nodes) ||
        !isRecord(contexts.pageInfo) ||
        contexts.pageInfo.hasNextPage !== false
      ) {
        return invalidResponse()
      }
      cursorFrom(contexts.pageInfo.endCursor)
      checks = contexts.nodes
    }
    const decoded = decodePullRequest(
      { ...node, statusCheckRollup: checks },
      repository,
    )
    if (decoded === undefined || decoded.state !== "OPEN") {
      return invalidResponse()
    }
    return decoded
  })

  const endCursor = cursorFrom(search.pageInfo.endCursor)
  if (search.pageInfo.hasNextPage && (endCursor === null || pullRequests.length === 0)) {
    return invalidResponse()
  }
  return {
    pullRequests,
    nextCursor: search.pageInfo.hasNextPage ? endCursor : null,
  }
}

export const incomingPullRequests = async (
  runner: CommandRunner,
): Promise<PullRequest[]> => {
  const pullRequests: PullRequest[] = []
  const seenCursors = new Set<string>()
  let after: string | null = null
  for (let pageNumber = 0; pageNumber < 1_000; pageNumber += 1) {
    const parsed = await runGitHub(runner, [
      "gh",
      "api",
      "graphql",
      "--raw-field",
      `query=${pullRequestSearchQuery}`,
      "--field",
      `search=repo:${repository} is:pr is:open review-requested:@me`,
      ...(after === null ? [] : ["--field", `after=${after}`]),
    ])
    const page = decodeSearchPage(parsed)
    pullRequests.push(...page.pullRequests)
    assertUniquePullRequests(pullRequests)
    if (page.nextCursor === null) return pullRequests
    if (seenCursors.has(page.nextCursor)) {
      return invalidResponse()
    }
    seenCursors.add(page.nextCursor)
    after = page.nextCursor
  }
  return invalidResponse()
}

export const pullRequestByNumber = async (
  number: number,
  runner: CommandRunner,
): Promise<PullRequest> => {
  const parsed = await runGitHub(runner, [
    "gh",
    "pr",
    "view",
    String(number),
    "--repo",
    repository,
    "--json",
    pullRequestFields,
  ])
  const pullRequest = decodePullRequest(parsed, repository)
  if (pullRequest === undefined || pullRequest.number !== number) {
    throw new Error("GitHub returned an invalid response.")
  }
  return pullRequest
}
