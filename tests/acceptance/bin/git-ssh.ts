/**
 * The git transport fixture — `GIT_SSH_COMMAND`.
 *
 * `managed-workspaces` clones `git@github.com:get-theo-ai/<repo>.git`, then
 * proves the checkout's origin is exactly that URL. Rewriting the URL would
 * break that proof and hide it, so nothing about the URL is touched: git runs
 * its real ssh transport, and this stands in for the hop, serving
 * `git-upload-pack` from a local bare fixture repository instead of GitHub.
 * The clone, the protocol, the checkout and the recorded origin are all real.
 */

import { recordEvent } from "../terminal"

const argv = process.argv.slice(2)
const command = argv[argv.length - 1] ?? ""
recordEvent(process.env.TEND_A_HOME!, { kind: "git-transport", command })

const repository = command.includes("get-theo-ai/monorepo.git") || command.includes("brianjmeier/michiadas.git")
  ? process.env.TEND_A_MONOREPO
  : command.includes("get-theo-ai/ai-sharing.git")
    ? process.env.TEND_A_AI_SHARING
    : undefined

if (repository === undefined || !command.startsWith("git-upload-pack")) {
  process.stderr.write(
    `the git transport fixture refuses: ${JSON.stringify(command)}\n`,
  )
  process.exit(2)
}

const child = Bun.spawn(["git-upload-pack", repository], {
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
})
process.exit(await child.exited)
