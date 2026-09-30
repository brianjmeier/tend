import type { CheckSummary, PullRequest } from "./types"

const controls = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/
const checkRunStatuses = new Set([
  "COMPLETED",
  "EXPECTED",
  "IN_PROGRESS",
  "PENDING",
  "QUEUED",
  "REQUESTED",
  "WAITING",
])
const checkRunFailingConclusions = new Set([
  "ACTION_REQUIRED",
  "CANCELLED",
  "FAILURE",
  "STARTUP_FAILURE",
  "STALE",
  "TIMED_OUT",
])
const checkRunPassingConclusions = new Set([
  "NEUTRAL",
  "SKIPPED",
  "SUCCESS",
])
const statusContextStates = new Set([
  "ERROR",
  "EXPECTED",
  "FAILURE",
  "PENDING",
  "SUCCESS",
])

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const boundedLine = (
  value: unknown,
  maximum: number,
): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= maximum &&
  value === value.trim() &&
  !controls.test(value)

const configuredRepository = (
  repositoryName: string,
): { owner: string; name: string } | undefined => {
  const match = repositoryName.match(
    /^([A-Za-z0-9](?:[A-Za-z0-9_.-]{0,99}))\/([A-Za-z0-9_.-]{1,100})$/,
  )
  if (match === null || match[2]!.endsWith(".git")) return undefined
  return { owner: match[1]!.toLowerCase(), name: match[2]!.toLowerCase() }
}

const pullRequestUrl = (
  value: unknown,
  number: number,
  repositoryName: string,
): value is string => {
  if (typeof value !== "string" || value.length > 256 || value !== value.trim()) {
    return false
  }
  const configured = configuredRepository(repositoryName)
  if (configured === undefined) return false
  const canonical =
    `https://github.com/${configured.owner}/${configured.name}/pull/${number}`
  try {
    const url = new URL(value)
    return (
      value === canonical &&
      url.protocol === "https:" &&
      url.hostname === "github.com" &&
      url.port === "" &&
      url.username === "" &&
      url.password === "" &&
      url.search === "" &&
      url.hash === "" &&
      url.pathname ===
        `/${configured.owner}/${configured.name}/pull/${number}`
    )
  } catch {
    return false
  }
}

const pullRequestState = (value: unknown): value is PullRequest["state"] =>
  value === "OPEN" || value === "CLOSED" || value === "MERGED"

const checksFrom = (value: unknown): CheckSummary | undefined => {
  if (!Array.isArray(value)) return undefined
  const failing: string[] = []
  let running = false
  for (const check of value) {
    if (!isRecord(check)) return undefined
    if (check.__typename === "CheckRun") {
      if (
        !boundedLine(check.name, 200) ||
        typeof check.status !== "string" ||
        !checkRunStatuses.has(check.status) ||
        !(check.conclusion === null || typeof check.conclusion === "string")
      ) {
        return undefined
      }
      if (check.status === "COMPLETED") {
        if (
          typeof check.conclusion !== "string" ||
          !(
            checkRunFailingConclusions.has(check.conclusion) ||
            checkRunPassingConclusions.has(check.conclusion)
          )
        ) {
          return undefined
        }
        if (checkRunFailingConclusions.has(check.conclusion)) {
          failing.push(check.name)
        }
      } else {
        if (check.conclusion !== null) return undefined
        running = true
      }
      continue
    }
    if (check.__typename === "StatusContext") {
      if (
        !boundedLine(check.context, 200) ||
        typeof check.state !== "string" ||
        !statusContextStates.has(check.state)
      ) {
        return undefined
      }
      if (check.state === "ERROR" || check.state === "FAILURE") {
        failing.push(check.context)
      } else if (check.state === "EXPECTED" || check.state === "PENDING") {
        running = true
      }
      continue
    }
    return undefined
  }
  return failing.length > 0
    ? { state: "failing", failing }
    : running
      ? { state: "running", failing: [] }
      : { state: "passing", failing: [] }
}

export const decodePullRequest = (
  value: unknown,
  repositoryName: string,
): PullRequest | undefined => {
  if (!isRecord(value)) return undefined
  const checks = checksFrom(value.statusCheckRollup)
  if (
    typeof value.number !== "number" ||
    !Number.isSafeInteger(value.number) ||
    value.number < 1 ||
    !boundedLine(value.title, 500) ||
    !pullRequestUrl(value.url, value.number, repositoryName) ||
    !pullRequestState(value.state) ||
    !boundedLine(value.headRefName, 255) ||
    !boundedLine(value.baseRefName, 255) ||
    typeof value.isCrossRepository !== "boolean" ||
    checks === undefined
  ) {
    return undefined
  }
  return {
    number: value.number,
    title: value.title,
    url: value.url,
    state: value.state,
    headRefName: value.headRefName,
    baseRefName: value.baseRefName,
    isCrossRepository: value.isCrossRepository,
    checks,
  }
}

export const assertUniquePullRequests = (
  pullRequests: readonly PullRequest[],
): void => {
  const numbers = new Set<number>()
  for (const pullRequest of pullRequests) {
    if (numbers.has(pullRequest.number)) {
      throw new Error("GitHub returned an invalid response.")
    }
    numbers.add(pullRequest.number)
  }
}
