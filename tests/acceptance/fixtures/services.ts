import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { CommandRunner, CommandOptions, CommandResult } from "../../../examples/contexts/pr-reviewers/command"
import { recordEvent } from "./events"

type PullRequest = { number: number; title: string; headRefName: string; state: string; checks: string }
export const fixtureCommands = (ports: {
  home: string; repository: string; gitExecutable: string; commands: CommandRunner
}): CommandRunner => {
  const json = (data: unknown): CommandResult => ({ exitCode: 0, stdout: JSON.stringify(data), stderr: "" })
  const git = (args: readonly string[], options?: CommandOptions) => ports.commands.run([ports.gitExecutable, ...args], options)
  const requests = async () => (JSON.parse(await readFile(join(ports.home, "github.json"), "utf8")) as { pullRequests: PullRequest[] }).pullRequests
  const checkNodes = (checks: string) => [{ __typename: "CheckRun", name: "ci", status: checks === "running" ? "IN_PROGRESS" : "COMPLETED", conclusion: checks === "running" ? null : checks === "passing" ? "SUCCESS" : "FAILURE" }]
  const base = (pr: PullRequest) => ({ ...pr, url: `https://github.com/brianjmeier/michiadas/pull/${pr.number}`, baseRefName: "main", isCrossRepository: false, isDraft: false })
  return { async run(argv, options) {
    const [command, ...args] = argv
    if (command === "git") return git(args, options)
    if (command === "linear" && args[0] === "api" && args[2] === "--variables-json") {
      recordEvent(ports.home, { kind: "linear", argv: args })
      const variables = JSON.parse(args[3]!)
      if (variables.after) throw new Error("Unexpected Linear pagination.")
      const fixture = JSON.parse(await readFile(join(ports.home, "linear.json"), "utf8")) as { tickets: Array<{ identifier: string; title: string; url: string; project?: string | null }> }
      return json({ data: { issues: { nodes: fixture.tickets.map((ticket) => ({ ...ticket, project: ticket.project ? { name: ticket.project } : null })), pageInfo: { hasNextPage: false, endCursor: null } } } })
    }
    if (command !== "gh") throw new Error(`Unsupported service command: ${JSON.stringify(argv)}`)
    recordEvent(ports.home, { kind: "gh", argv: args })
    if (args[0] === "repo" && args[1] === "clone" && args[2] === "brianjmeier/michiadas" && args[3] === ".") {
      const clone = await git(["clone", "--local", ports.repository, "."], options)
      if (clone.exitCode !== 0) return clone
      const remote = await git(["remote", "set-url", "origin", "https://github.com/brianjmeier/michiadas.git"], options)
      if (remote.exitCode === 0) recordEvent(ports.home, { kind: "git-transport", operation: "clone", cwd: options?.cwd })
      return remote
    }
    const prs = await requests()
    if (args[0] === "api" && args[1] === "graphql") {
      const query = args.find((argument) => argument.startsWith("query="))
      if (query?.includes("TendFailingChecks")) {
        const aliases = Object.fromEntries([...query.matchAll(/pr(\d+): pullRequest\(number: \1\)/g)].map((match) => {
          const pr = prs.find((pr) => pr.number === Number(match[1]))
          return [`pr${match[1]}`, pr ? { statusCheckRollup: { contexts: { nodes: checkNodes(pr.checks), pageInfo: { hasNextPage: false, endCursor: null } } } } : null]
        }))
        return json({ data: { repository: aliases } })
      }
      if (!args.some((argument) => argument.startsWith("search=")) || args.some((argument) => argument.startsWith("after="))) throw new Error("Unsupported GitHub search.")
      return json({ data: { search: { nodes: prs.filter((pr) => pr.state === "OPEN").map((pr) => ({ ...base(pr),
        statusCheckRollup: { state: pr.checks === "passing" ? "SUCCESS" : pr.checks === "running" ? "PENDING" : "FAILURE", contexts: { nodes: checkNodes(pr.checks), pageInfo: { hasNextPage: false, endCursor: null } } },
      })), pageInfo: { hasNextPage: false, endCursor: null } } } })
    }
    const pr = prs.find((pr) => pr.number === Number(args[2]))
    if (args[0] === "pr" && args[1] === "view" && pr) {
      return args.includes("--jq") ? git(["--git-dir", ports.repository, "rev-parse", `refs/heads/${pr.headRefName}`]) : json({ ...base(pr), statusCheckRollup: checkNodes(pr.checks) })
    }
    if (args[0] === "pr" && args[1] === "checkout" && args.includes("--detach") && pr) return git(["checkout", "--detach", `origin/${pr.headRefName}`], options)
    throw new Error(`Unsupported GitHub invocation: ${JSON.stringify(argv)}`)
  } }
}
