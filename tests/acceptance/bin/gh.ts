/**
 * The `gh` fixture binary.
 *
 * Brian's `lib/github.ts` runs `gh` through the managed command runner and
 * decodes the answer strictly. The suite keeps that whole reader real and
 * replaces only GitHub itself: this prints canned JSON in `gh`'s exact two
 * shapes and refuses any argument list it was not written for, so a change in
 * the reader's command line fails loudly instead of silently passing.
 */

import { readFileSync } from "node:fs"

import { recordEvent } from "../terminal"

type Fixture = {
  pullRequests: Array<{
    number: number
    title: string
    headRefName: string
    state: "OPEN" | "CLOSED" | "MERGED"
    checks: "passing" | "running" | "failing"
    authored?: boolean
  }>
}

const home = process.env.TEND_A_HOME!
const argv = process.argv.slice(2)
recordEvent(home, { kind: "gh", argv })
const repository = argv[argv.indexOf("--repo") + 1] === "brianjmeier/michiadas" ||
  argv.some((argument) => argument.includes("repo:brianjmeier/michiadas"))
  ? "brianjmeier/michiadas"
  : "get-theo-ai/monorepo"

const refuse = (detail: string): never => {
  process.stderr.write(`the gh fixture refuses: ${detail}\n`)
  process.exit(2)
}

const fixture = JSON.parse(
  readFileSync(process.env.TEND_A_GITHUB!, "utf8"),
) as Fixture

const checkNodes = (checks: Fixture["pullRequests"][number]["checks"]) =>
  checks === "passing"
    ? [{ __typename: "CheckRun", name: "ci", status: "COMPLETED", conclusion: "SUCCESS" }]
    : checks === "running"
      ? [{ __typename: "CheckRun", name: "ci", status: "IN_PROGRESS", conclusion: null }]
      : [{ __typename: "CheckRun", name: "ci", status: "COMPLETED", conclusion: "FAILURE" }]

const base = (pullRequest: Fixture["pullRequests"][number]) => ({
  number: pullRequest.number,
  title: pullRequest.title,
  url: `https://github.com/${repository}/pull/${pullRequest.number}`,
  state: pullRequest.state,
  headRefName: pullRequest.headRefName,
  baseRefName: "main",
  isCrossRepository: false,
  isDraft: false,
})

const answer = (value: unknown): never => {
  process.stdout.write(JSON.stringify(value))
  process.exit(0)
}

if (argv[0] === "api" && argv[1] === "graphql") {
  const query = argv.find((argument) => argument.startsWith("query="))
  if (query === undefined) refuse(`no query field in ${JSON.stringify(argv)}`)
  /* The reader's second shape: names for the failing cards, one aliased
     point-read per failing number. */
  if (query!.includes("TendFailingChecks")) {
    const aliases: Record<string, unknown> = {}
    const requested = query!.match(/pullRequest\(/g)?.length ?? 0
    const wellFormed = [...query!.matchAll(/pr(\d+): pullRequest\(number: \1\)/g)]
    if (wellFormed.length !== requested) {
      refuse(`an alias does not restate its own number: ${query}`)
    }
    for (const match of wellFormed) {
      const pullRequest = fixture.pullRequests.find(
        (candidate) => candidate.number === Number(match[1]),
      )
      aliases[`pr${match[1]}`] =
        pullRequest === undefined
          ? null
          : {
              statusCheckRollup: {
                contexts: {
                  nodes: checkNodes(pullRequest.checks),
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            }
    }
    if (Object.keys(aliases).length === 0) refuse(`no aliases in ${query}`)
    answer({ data: { repository: aliases } })
  }
  const search = argv.find((argument) => argument.startsWith("search="))
  if (search === undefined) refuse(`no search field in ${JSON.stringify(argv)}`)
  if (argv.some((argument) => argument.startsWith("after="))) {
    refuse("the fixture never reports another page")
  }
  /* The minus form must be judged first: "-author:@me" contains "author:@me",
     and matching the substring would silently answer the reviewers' question
     with the babysitters' list. */
  const wanted = search!.includes("-author:@me")
    ? (candidate: Fixture["pullRequests"][number]) => candidate.authored !== true
    : search!.includes("author:@me")
      ? (candidate: Fixture["pullRequests"][number]) => candidate.authored === true
      : search!.includes("review-requested:@me")
        ? () => true
        : refuse(`unknown search ${search}`)
  const rollupState = (checks: Fixture["pullRequests"][number]["checks"]) =>
    checks === "passing" ? "SUCCESS" : checks === "running" ? "PENDING" : "FAILURE"
  answer({
    data: {
      search: {
        nodes: fixture.pullRequests
          .filter((pullRequest) => pullRequest.state === "OPEN")
          .filter(wanted as (value: Fixture["pullRequests"][number]) => boolean)
          .map((pullRequest) => ({
            ...base(pullRequest),
            statusCheckRollup: {
              state: rollupState(pullRequest.checks),
              contexts: { nodes: checkNodes(pullRequest.checks), pageInfo: { hasNextPage: false, endCursor: null } },
            },
          })),
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    },
  })
}

const git = async (args: string[]): Promise<never> => {
  const child = Bun.spawn(["git", ...args], { stdin: "ignore", stdout: "inherit", stderr: "inherit" })
  process.exit(await child.exited)
}

if (argv[0] === "repo" && argv[1] === "clone" && argv[2] === "brianjmeier/michiadas" && argv[3] === ".") {
  await git(["clone", "--filter=blob:none", "git@github.com:brianjmeier/michiadas.git", "."])
}
if (argv[0] === "pr" && argv[1] === "checkout" && argv[2] === "101" && repository === "brianjmeier/michiadas" && argv.includes("--detach")) {
  await git(["checkout", "--detach", "origin/feature/pr-101"])
}

if (argv[0] === "pr" && argv[1] === "view") {
  const number = Number(argv[2])
  const pullRequest = fixture.pullRequests.find(
    (candidate) => candidate.number === number,
  )
  if (pullRequest === undefined) {
    process.stderr.write(`no pull request found for #${argv[2]}\n`)
    process.exit(1)
  }
  if (argv.includes("--jq") && argv[argv.indexOf("--jq") + 1] === ".headRefOid") {
    await git(["--git-dir", process.env.TEND_A_MONOREPO!, "rev-parse", `refs/heads/${pullRequest.headRefName}`])
  }
  answer({
    ...base(pullRequest),
    statusCheckRollup: checkNodes(pullRequest.checks),
  })
}

refuse(`unknown invocation ${JSON.stringify(argv)}`)
