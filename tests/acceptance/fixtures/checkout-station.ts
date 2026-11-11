import { mkdir, rm } from "node:fs/promises"
import { join } from "node:path"
import { defineStation, local, type Launch, type Tend, type Terminal } from "tend"
import type { CommandOptions, CommandRunner } from "../../../examples/stations/planner/command"

type PullRequest = { number: number; title: string; state: string }

export const checkoutStation = (ports: {
  terminal: Terminal
  root: string
  commands: (tend: Tend) => CommandRunner
  launch: (pullRequest: PullRequest, prepared: { checkout: string }) => Launch
}) => {
  const checkoutOf = (number: number) => join(ports.root, String(number))
  const numberOf = (displayName: string) => Number(displayName.slice(1).split(" ")[0])
  const succeed = async (tend: Tend, argv: readonly string[], options?: CommandOptions) => {
    const result = await ports.commands(tend).run(argv, options)
    if (result.exitCode !== 0) throw new Error(result.stderr)
    return result.stdout
  }
  const prepare = async (tend: Tend, number: number) => {
    const checkout = checkoutOf(number)
    await mkdir(checkout, { recursive: true })
    await succeed(tend, ["gh", "repo", "clone", "brianjmeier/michiadas", "."], { cwd: checkout })
    await succeed(tend, ["gh", "pr", "checkout", String(number), "--detach"], { cwd: checkout })
    return checkout
  }
  return defineStation({ starterBoard: "blank", childRoles: [],
    id: "checkouts",
    title: "Checkouts",
    machine: local({ terminal: ports.terminal }),
    loop: { every: "30s", run: (tend) => tend.draw({ ready: true }) },
    sessionLifecycle: {
      remove: (_tend, event) => rm(checkoutOf(numberOf(event.session.displayName)), { recursive: true, force: true }),
      restore: async (tend, session) => { await prepare(tend, numberOf(session.displayName)) },
    },
    actions: {
      review: {
        description: "Prepare a checkout of an open pull request and start its session.",
        input: { number: "number" },
        access: "user",
        async run(tend, input: { number: number }, ctx) {
          const pullRequest = JSON.parse(await succeed(tend, ["gh", "pr", "view", String(input.number), "--json", "number,title,state"])) as PullRequest
          if (pullRequest.state !== "OPEN") throw new Error(`Pull request #${input.number} is no longer open.`)
          const displayName = `#${input.number} ${pullRequest.title}`
          const existing = ctx.sessions.find((session) => session.displayName === displayName)
          if (existing !== undefined) return { id: existing.id }
          const checkout = await prepare(tend, input.number)
          const spawned = await tend.sessions.spawn({ displayName, launch: ports.launch(pullRequest, { checkout }) })
          return { id: spawned.id }
        },
      },
    },
  })
}
