import { afterEach, describe, expect, test } from "bun:test"
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  lstat,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { CommandRunner } from "./github"
import { repository } from "./github"
import {
  assertInsideRoot,
  createReviewWorkspaces,
  reviewWorkspaceRoot,
} from "./workspaces"

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe("review workspaces", () => {
  test("uses the approved state root and rejects escaped cleanup", () => {
    expect(reviewWorkspaceRoot({ XDG_STATE_HOME: "/state" })).toBe(
      "/state/tend/pr-reviewers/github.com/brianjmeier/michiadas",
    )
    expect(
      reviewWorkspaceRoot({ XDG_STATE_HOME: "/state" }, "other/project"),
    ).toBe("/state/tend/pr-reviewers/github.com/other/project")
    expect(
      reviewWorkspaceRoot(
        { XDG_STATE_HOME: "/state" },
        "other/project",
        "second-reviewers",
      ),
    ).toBe("/state/tend/second-reviewers/github.com/other/project")
    expect(() => assertInsideRoot("/state/reviews", "/state/elsewhere")).toThrow(
      "The review checkout path escaped its configured root.",
    )
  })

  test("refuses a configured root symlink without deleting outside state", async () => {
    const parent = await mkdtemp(join(tmpdir(), "tend-reviewers-parent-"))
    const outside = await mkdtemp(join(tmpdir(), "tend-reviewers-outside-"))
    roots.push(parent, outside)
    const victim = join(outside, "pr-42")
    await mkdir(victim)
    await writeFile(join(victim, "keep.txt"), "outside bytes")
    const root = join(parent, "reviews")
    await symlink(outside, root)

    await expect(createReviewWorkspaces({ root }).remove(42)).rejects.toThrow(
      "The review workspace is not owned state.",
    )
    expect(await readFile(join(victim, "keep.txt"), "utf8")).toBe(
      "outside bytes",
    )
  })

  test("canonicalizes a symlinked ancestor but creates the configured root as an actual directory", async () => {
    const parent = await mkdtemp(join(tmpdir(), "tend-reviewers-parent-"))
    const canonical = await mkdtemp(join(tmpdir(), "tend-reviewers-state-"))
    roots.push(parent, canonical)
    const alias = join(parent, "state")
    await symlink(canonical, alias)

    await expect(
      createReviewWorkspaces({ root: join(alias, "reviews") }).remove(42),
    ).resolves.toBeUndefined()
    const info = await lstat(join(canonical, "reviews"))
    expect(info.isDirectory()).toBe(true)
    expect(info.isSymbolicLink()).toBe(false)
  })

  test("refuses a symlink inside the owned repository namespace without touching its victim", async () => {
    const state = await mkdtemp(join(tmpdir(), "tend-reviewers-state-"))
    const outside = await mkdtemp(join(tmpdir(), "tend-reviewers-outside-"))
    roots.push(state, outside)
    const namespace = join(state, "tend", "pr-reviewers", "github.com")
    await mkdir(namespace, { recursive: true, mode: 0o700 })
    const victim = join(outside, "michiadas", "pr-42")
    await mkdir(victim, { recursive: true })
    await writeFile(join(victim, "keep.txt"), "outside bytes")
    await symlink(outside, join(namespace, "brianjmeier"))

    await expect(
      createReviewWorkspaces({
        environment: { XDG_STATE_HOME: state },
      }).remove(42),
    ).rejects.toThrow("The review workspace is not owned state.")
    expect(await readFile(join(victim, "keep.txt"), "utf8")).toBe(
      "outside bytes",
    )
  })

  test("refuses ready and review-control symlinks without truncating outside files", async () => {
    for (const control of [".pr-42-ready", ".pr-42-review"]) {
      const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
      const outside = await mkdtemp(join(tmpdir(), "tend-reviewers-outside-"))
      roots.push(root, outside)
      await mkdir(join(root, "pr-42", ".git"), { recursive: true })
      const victim = join(outside, "victim.txt")
      await writeFile(victim, "outside bytes")
      await symlink(victim, join(root, control))
      const runner = repositoryRunner({ head: "a".repeat(40) })
      const workspaces = createReviewWorkspaces({ root, runner })

      const operation = control.endsWith("ready")
        ? workspaces.prepare(42)
        : workspaces.start(42)
      await expect(operation).rejects.toThrow(
        "The review workspace is not owned state.",
      )
      expect(await readFile(victim, "utf8")).toBe("outside bytes")
    }
  })

  test("revalidates root and checkout identities after external commands", async () => {
    for (const swap of ["root", "checkout"] as const) {
      const parent = await mkdtemp(join(tmpdir(), "tend-reviewers-parent-"))
      const root = join(parent, "reviews")
      const outside = await mkdtemp(join(tmpdir(), "tend-reviewers-outside-"))
      roots.push(parent, outside)
      await mkdir(root)
      const victim = join(outside, "victim.txt")
      await writeFile(victim, "outside bytes")
      let swapped = false
      const runner = repositoryRunner({
        head: "a".repeat(40),
        afterCheckout: async () => {
          if (swapped) return
          swapped = true
          if (swap === "root") {
            await rename(root, `${root}-owned`)
            await symlink(outside, root)
          } else {
            const checkout = join(root, "pr-42")
            await rm(checkout, { recursive: true })
            await symlink(outside, checkout)
          }
        },
      })

      await expect(
        createReviewWorkspaces({ root, runner }).prepare(42),
      ).rejects.toThrow("The review workspace is not owned state.")
      expect(await readFile(victim, "utf8")).toBe("outside bytes")
    }
  })

  test("fails closed when controls or cleanup targets change at mutation time", async () => {
    for (const target of ["ready", "review", "cleanup", "quarantine"] as const) {
      const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
      const outside = await mkdtemp(join(tmpdir(), "tend-reviewers-outside-"))
      roots.push(root, outside)
      const victim = join(outside, "victim.txt")
      await writeFile(victim, "outside bytes")
      const runner = repositoryRunner({ head: "a".repeat(40) })
      const workspaces = createReviewWorkspaces({
        root,
        runner,
        beforeMutation: async (phase) => {
          if (phase !== target) return
          const path = target === "quarantine"
            ? join(
                root,
                (await readdir(root)).find((entry) =>
                  entry.startsWith(".pr-42-cleanup-"),
                )!,
              )
            : target === "cleanup"
              ? join(root, "pr-42")
              : join(root, target === "ready" ? ".pr-42-ready" : ".pr-42-review")
          await rm(path, { recursive: true, force: true })
          await symlink(target === "cleanup" ? outside : victim, path)
        },
      })

      if (target === "ready") {
        await expect(workspaces.prepare(42)).rejects.toThrow(
          "The review workspace is not owned state.",
        )
      } else {
        await workspaces.prepare(42)
        if (target === "review") {
          await expect(workspaces.start(42)).rejects.toThrow(
            "The review workspace is not owned state.",
          )
        } else if (target === "cleanup") {
          await expect(workspaces.remove(42)).rejects.toThrow(
            "The review workspace is not owned state.",
          )
        } else {
          await expect(workspaces.remove(42)).rejects.toThrow(
            "The review workspace is not owned state.",
          )
        }
      }
      expect(await readFile(victim, "utf8")).toBe("outside bytes")
    }
  })

  test("does not trust stale readiness, a foreign origin, or the wrong PR head", async () => {
    for (const mismatch of ["marker", "origin", "head"] as const) {
      const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
      roots.push(root)
      await mkdir(join(root, "pr-42", ".git"), { recursive: true })
      await writeFile(join(root, ".pr-42-ready"), "forged")
      const expectedHead = "a".repeat(40)
      const runner = repositoryRunner({
        head: expectedHead,
        currentHead: mismatch === "head" ? "b".repeat(40) : expectedHead,
        remote:
          mismatch === "origin"
            ? "https://github.com/other/project.git"
            : `https://github.com/${repository}.git`,
      })
      const workspaces = createReviewWorkspaces({ root, runner })

      if (mismatch === "origin") {
        await expect(workspaces.prepare(42)).rejects.toThrow(
          "The review checkout does not match its configured repository.",
        )
      } else {
        await expect(workspaces.prepare(42)).resolves.toBeDefined()
        expect(runner.calls.some((argv) => argv.slice(0, 3).join(" ") === "gh pr checkout")).toBe(
          mismatch === "head",
        )
        const metadata = JSON.parse(
          await readFile(join(root, ".pr-42-ready"), "utf8"),
        ) as Record<string, unknown>
        expect(metadata.repository).toBe("github.com/brianjmeier/michiadas")
        expect(metadata.head).toBe(expectedHead)
        expect(metadata.contentAddress).toMatch(/^[0-9a-f]{64}$/)
        expect((await stat(join(root, ".pr-42-ready"))).mode & 0o077).toBe(0)
      }
    }
  })

  test("rejects credentialed or nonstandard-port GitHub origins", async () => {
    for (const remote of [
      `https://github.com:444/${repository}.git`,
      `https://user:secret@github.com/${repository}.git`,
    ]) {
      const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
      roots.push(root)
      await mkdir(join(root, "pr-42", ".git"), { recursive: true })

      await expect(
        createReviewWorkspaces({
          root,
          runner: repositoryRunner({ head: "a".repeat(40), remote }),
        }).prepare(42),
      ).rejects.toThrow(
        "The review checkout does not match its configured repository.",
      )
    }
  })

  test("verifies the fresh intended PR head on every reuse", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
    roots.push(root)
    const runner = repositoryRunner({ head: "a".repeat(40) })
    const workspaces = createReviewWorkspaces({ root, runner })

    await workspaces.prepare(42)
    await workspaces.prepare(42)

    expect(
      runner.calls.filter((argv) =>
        argv.includes("headRefOid"),
      ),
    ).toHaveLength(2)
    expect(
      runner.calls.filter((argv) => argv.slice(0, 3).join(" ") === "git remote get-url"),
    ).toHaveLength(2)
    expect(
      runner.calls.filter((argv) => argv.slice(0, 3).join(" ") === "git rev-parse HEAD"),
    ).toHaveLength(2)
  })

  test("trusts the intended OID only when the checkout is detached and clean", async () => {
    const attachedRoot = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
    const dirtyRoot = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
    roots.push(attachedRoot, dirtyRoot)
    const attached = repositoryRunner({ head: "a".repeat(40), attached: true })

    await createReviewWorkspaces({ root: attachedRoot, runner: attached }).prepare(42)
    expect(
      attached.calls.some((argv) => argv.slice(0, 3).join(" ") === "gh pr checkout"),
    ).toBe(true)

    await expect(
      createReviewWorkspaces({
        root: dirtyRoot,
        runner: repositoryRunner({ head: "a".repeat(40), dirty: true }),
      }).prepare(42),
    ).rejects.toThrow("The review checkout is not clean.")
  })

  test("prepares, signals, and removes one contained checkout", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
    roots.push(root)
    const runner = repositoryRunner({
      head: "a".repeat(40),
      currentHead: "b".repeat(40),
    })
    const workspaces = createReviewWorkspaces({ root, runner })

    const prepared = await workspaces.prepare(42)
    const canonicalRoot = await realpath(root)
    expect(prepared.checkout).toBe(join(canonicalRoot, "pr-42"))
    expect(prepared.signal).toBe(join(canonicalRoot, ".pr-42-review"))
    expect(runner.calls).toContainEqual([
      "gh",
      "repo",
      "clone",
      "brianjmeier/michiadas",
      ".",
      "--",
      "--filter=blob:none",
    ])
    expect(runner.calls).toContainEqual([
      "gh",
      "pr",
      "checkout",
      "42",
      "--repo",
      "brianjmeier/michiadas",
      "--detach",
    ])

    expect(await workspaces.started(42)).toBe(false)
    await workspaces.start(42)
    expect(await readFile(prepared.signal, "utf8")).toBe("")
    expect(await workspaces.started(42)).toBe(true)
    await workspaces.remove(42)
    await expect(stat(prepared.checkout)).rejects.toThrow()
    await expect(stat(prepared.signal)).rejects.toThrow()
  })

  test("retries cleanup after an interruption in quarantine", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
    roots.push(root)
    let interrupt = true
    const workspaces = createReviewWorkspaces({
      root,
      runner: repositoryRunner({ head: "a".repeat(40) }),
      beforeMutation: async (phase) => {
        if (phase === "quarantine" && interrupt) {
          interrupt = false
          throw new Error("cleanup interrupted")
        }
      },
    })

    await workspaces.prepare(42)
    await expect(workspaces.remove(42)).rejects.toThrow("cleanup interrupted")
    expect((await readdir(root)).some((entry) => entry.startsWith(".pr-42-cleanup-"))).toBe(true)

    await workspaces.remove(42)
    expect((await readdir(root)).some((entry) => entry.includes("pr-42"))).toBe(false)
  })

  test("refuses a checkout symlink that escapes the state root", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
    const outside = await mkdtemp(join(tmpdir(), "tend-reviewers-outside-"))
    roots.push(root, outside)
    await mkdir(join(outside, ".git"))
    await symlink(outside, join(root, "pr-42"))
    const workspaces = createReviewWorkspaces({ root })

    await expect(workspaces.prepare(42)).rejects.toThrow(
      "The review workspace is not owned state.",
    )
  })

  test("refuses to signal a checkout replaced by an escaping symlink", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
    const outside = await mkdtemp(join(tmpdir(), "tend-reviewers-outside-"))
    roots.push(root, outside)
    const checkout = join(root, "pr-42")
    await mkdir(checkout)
    await rm(checkout, { recursive: true })
    await symlink(outside, checkout)
    const workspaces = createReviewWorkspaces({ root })

    await expect(workspaces.start(42)).rejects.toThrow(
      "The review workspace is not owned state.",
    )
    await expect(stat(join(outside, ".tend-review"))).rejects.toThrow()
  })

  test("retries PR checkout when cloning succeeded before checkout failed", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
    roots.push(root)
    let checkoutAttempts = 0
    let checkedOut = false
    const runner: CommandRunner = {
      run: async (argv, options) => {
        if (argv[0] === "gh" && argv[1] === "pr" && argv[2] === "view") {
          return { exitCode: 0, stdout: `${"a".repeat(40)}\n`, stderr: "" }
        }
        if (argv[1] === "repo") {
          await mkdir(join(options!.cwd!, ".git"))
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        if (argv.slice(0, 3).join(" ") === "git remote get-url") {
          return {
            exitCode: 0,
            stdout: `https://github.com/${repository}.git\n`,
            stderr: "",
          }
        }
        if (argv.slice(0, 3).join(" ") === "git rev-parse HEAD") {
          return {
            exitCode: 0,
            stdout: `${(checkedOut ? "a" : "b").repeat(40)}\n`,
            stderr: "",
          }
        }
        if (argv.slice(0, 3).join(" ") === "git symbolic-ref -q") {
          return { exitCode: 1, stdout: "", stderr: "" }
        }
        if (argv.slice(0, 2).join(" ") === "git status") {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        checkoutAttempts += 1
        if (checkoutAttempts === 1) {
          return { exitCode: 1, stdout: "", stderr: "checkout failed" }
        }
        checkedOut = true
        return { exitCode: 0, stdout: "", stderr: "" }
      },
    }
    const workspaces = createReviewWorkspaces({ root, runner })

    await expect(workspaces.prepare(42)).rejects.toThrow(
      "gh exited with status 1. checkout failed",
    )
    await expect(workspaces.prepare(42)).resolves.toBeDefined()
    expect(checkoutAttempts).toBe(2)
  })

  test("keeps review control outside files supplied by the PR checkout", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-reviewers-"))
    roots.push(root)
    const checkout = join(root, "pr-42")
    await mkdir(join(checkout, ".git"), { recursive: true })
    await writeFile(join(checkout, ".tend-review"), "pull request content")
    const runner = repositoryRunner({ head: "a".repeat(40) })
    const workspaces = createReviewWorkspaces({ root, runner })

    await workspaces.prepare(42)
    expect(await workspaces.started(42)).toBe(false)
    await workspaces.start(42)
    expect(await workspaces.started(42)).toBe(true)
    expect(await readFile(join(checkout, ".tend-review"), "utf8")).toBe(
      "pull request content",
    )
  })
})

const repositoryRunner = ({
  head,
  currentHead = head,
  remote = `https://github.com/${repository}.git`,
  attached = false,
  dirty = false,
  afterCheckout,
}: {
  head: string
  currentHead?: string
  remote?: string
  attached?: boolean
  dirty?: boolean
  afterCheckout?: () => Promise<void>
}) => {
  const calls: string[][] = []
  let checkoutHead = currentHead
  const runner: CommandRunner & { calls: string[][] } = {
    calls,
    run: async (argv, options) => {
      calls.push([...argv])
      if (argv[0] === "gh" && argv[1] === "pr" && argv[2] === "view") {
        return { exitCode: 0, stdout: `${head}\n`, stderr: "" }
      }
      if (argv[0] === "gh" && argv[1] === "repo") {
        await mkdir(join(options!.cwd!, ".git"))
        return { exitCode: 0, stdout: "", stderr: "" }
      }
      if (argv[0] === "gh" && argv[1] === "pr" && argv[2] === "checkout") {
        checkoutHead = head
        attached = false
        await afterCheckout?.()
        return { exitCode: 0, stdout: "", stderr: "" }
      }
      if (argv.slice(0, 3).join(" ") === "git remote get-url") {
        return { exitCode: 0, stdout: `${remote}\n`, stderr: "" }
      }
      if (argv.slice(0, 3).join(" ") === "git rev-parse HEAD") {
        return { exitCode: 0, stdout: `${checkoutHead}\n`, stderr: "" }
      }
      if (argv.slice(0, 3).join(" ") === "git symbolic-ref -q") {
        return attached
          ? { exitCode: 0, stdout: "refs/heads/main\n", stderr: "" }
          : { exitCode: 1, stdout: "", stderr: "" }
      }
      if (argv.slice(0, 2).join(" ") === "git status") {
        return {
          exitCode: 0,
          stdout: dirty ? " M src/index.ts\n" : "",
          stderr: "",
        }
      }
      throw new Error(`Unexpected command: ${argv.join(" ")}`)
    },
  }
  return runner
}
