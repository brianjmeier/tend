import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { CommandRunner, CommandOptions, CommandResult } from "../../../examples/stations/planner/command"
import { recordEvent } from "./events"

type PullRequest = { number: number; title: string; headRefName: string; state: string }
export const fixtureCommands = (ports: {
  home: string; repository: string; gitExecutable: string; commands: CommandRunner
}): CommandRunner => {
  const json = (data: unknown): CommandResult => ({ exitCode: 0, stdout: JSON.stringify(data), stderr: "" })
  const git = (args: readonly string[], options?: CommandOptions) => ports.commands.run([ports.gitExecutable, ...args], options)
  const requests = async () => (JSON.parse(await readFile(join(ports.home, "github.json"), "utf8")) as { pullRequests: PullRequest[] }).pullRequests
  return { async run(argv, options) {
    const [command, ...args] = argv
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
    const pr = (await requests()).find((pr) => pr.number === Number(args[2]))
    if (args[0] === "pr" && args[1] === "view" && pr) return json(pr)
    if (args[0] === "pr" && args[1] === "checkout" && args.includes("--detach") && pr) return git(["checkout", "--detach", `origin/${pr.headRefName}`], options)
    throw new Error(`Unsupported GitHub invocation: ${JSON.stringify(argv)}`)
  } }
}
