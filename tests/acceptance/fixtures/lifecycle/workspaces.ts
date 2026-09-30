import { mkdir, rename, rm, stat } from "node:fs/promises"
import { join } from "node:path"
import type { CommandRunner } from "../../../../examples/stations/pr-reviewers/command"
import type { Workspace } from "./store"

export interface LifecycleWorkspaces {
  describe(slot: string, input?: { mode: "isolated" | "shared"; branch?: string }): Workspace
  prepare(workspace: Workspace): Promise<void>
  reclaim(slot: string, workspace: Workspace): Promise<void>
}

// A station creates a runner per invocation; checkout custody spans those factories.
const preparing = new Map<string, Promise<void>>()

/** Real Git, with repository and executable supplied by the caller. */
export const lifecycleWorkspaces = (options: {
  stateHome: string; repository: string; gitExecutable: string; commands: CommandRunner
}): LifecycleWorkspaces => {
  const describe: LifecycleWorkspaces["describe"] = (slot, input) => {
    const mode = input?.mode ?? "isolated"
    const branch = input?.branch ?? "main"
    const key = mode === "isolated" ? slot : Buffer.from(branch).toString("base64url")
    return { mode, repository: "monorepo", branch,
      cwd: join(options.stateHome, mode === "isolated" ? "workers" : "workers-shared", "workspaces", key, "checkout") }
  }
  return {
    describe,
    prepare(workspace) {
      const pending = preparing.get(workspace.cwd)
      if (pending) return pending
      const preparation = (async () => {
        try { if ((await stat(join(workspace.cwd, ".git"))).isDirectory()) return }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
        await mkdir(workspace.cwd, { recursive: true })
        const result = await options.commands.run([
          options.gitExecutable, "clone", "--local", "--branch", workspace.branch, "--", options.repository, workspace.cwd,
        ])
        if (result.exitCode !== 0) throw new Error(result.stderr)
      })().finally(() => { preparing.delete(workspace.cwd) })
      preparing.set(workspace.cwd, preparation)
      return preparation
    },
    async reclaim(slot, workspace) {
      if (workspace.mode === "shared") return
      const root = join(options.stateHome, "workers", "workspaces")
      const directory = join(root, slot)
      const quarantine = join(root, `.reclaim-${slot}`)
      try { await rename(directory, quarantine) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
      await rm(quarantine, { recursive: true, force: true })
    },
  }
}
