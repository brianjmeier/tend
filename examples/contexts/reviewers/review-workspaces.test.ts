import { expect, test } from "bun:test"
import { execFile } from "node:child_process"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import {
  createReviewWorkspaceProvisioner,
  type ReviewWorkspaceCommand,
} from "./review-workspaces"

const execFileAsync = promisify(execFile)

test("provisioning tracks a randomized shallow clone without passing repository input through a shell", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-reviewer-workspace-"))
  const requests: Parameters<ReviewWorkspaceCommand["run"]>[0][] = []
  const repositoryPath = "/Users/example/repository with spaces;$(unsafe)"
  const command: ReviewWorkspaceCommand = {
    run: async (request) => {
      requests.push(request)
      const manifest = JSON.parse(
        await readFile(join(root, "manifest.json"), "utf8"),
      )
      expect(manifest.sessions["reviewer-1"].state).toBe("preparing")
      return { exitCode: 0 }
    },
  }

  try {
    const provision = createReviewWorkspaceProvisioner({
      command,
      randomId: () => "random-workspace-a",
      rootDirectory: root,
    })
    const cwd = await provision({
      repositoryPath,
      sessionId: "reviewer-1",
    })

    expect(cwd).toBe(join(root, "random-workspace-a"))
    expect(requests).toEqual([
      {
        executable: "git",
        args: [
          "clone",
          "--depth",
          "1",
          "--no-local",
          "--no-tags",
          "--",
          repositoryPath,
          join(root, "random-workspace-a"),
        ],
      },
    ])
    expect(
      JSON.parse(await readFile(join(root, "manifest.json"), "utf8")),
    ).toEqual({
      version: 1,
      sessions: {
        "reviewer-1": {
          repositoryPath,
          state: "ready",
          workspacePath: join(root, "random-workspace-a"),
        },
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a failed clone remains tracked for recovery instead of looking ready", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-reviewer-failure-"))
  const provision = createReviewWorkspaceProvisioner({
    command: { run: async () => ({ exitCode: 128 }) },
    randomId: () => "random-workspace-failed",
    rootDirectory: root,
  })

  try {
    await expect(
      provision({
        repositoryPath: "/Users/example/repository",
        sessionId: "reviewer-failed",
      }),
    ).rejects.toThrow("Reviewer workspace clone failed.")
    const manifest = JSON.parse(
      await readFile(join(root, "manifest.json"), "utf8"),
    )
    expect(manifest.sessions["reviewer-failed"]).toEqual({
      repositoryPath: "/Users/example/repository",
      state: "failed",
      workspacePath: join(root, "random-workspace-failed"),
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("two review sessions receive distinct shallow clones of committed HEAD", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-reviewer-integration-"))
  const repositoryPath = join(root, "repository")
  const workspacesRoot = join(root, "reviewers")

  try {
    await mkdir(repositoryPath, { recursive: true })
    await execFileAsync("git", ["init"], { cwd: repositoryPath })
    await writeFile(join(repositoryPath, "committed.txt"), "committed\n")
    await execFileAsync("git", ["add", "committed.txt"], {
      cwd: repositoryPath,
    })
    await execFileAsync(
      "git",
      [
        "-c",
        "user.name=Tend Test",
        "-c",
        "user.email=tend@example.invalid",
        "commit",
        "-m",
        "test: seed reviewer repository",
      ],
      { cwd: repositoryPath },
    )
    await writeFile(join(repositoryPath, "uncommitted.txt"), "dirty\n")
    const ids = ["random-one", "random-two"]
    const provision = createReviewWorkspaceProvisioner({
      randomId: () => ids.shift() ?? "unexpected",
      rootDirectory: workspacesRoot,
    })

    const first = await provision({
      repositoryPath,
      sessionId: "reviewer-one",
    })
    const second = await provision({
      repositoryPath,
      sessionId: "reviewer-two",
    })

    expect(first).not.toBe(second)
    for (const cwd of [first, second]) {
      const { stdout } = await execFileAsync(
        "git",
        ["rev-parse", "--is-shallow-repository"],
        { cwd },
      )
      expect(stdout.trim()).toBe("true")
      await expect(readFile(join(cwd, "committed.txt"), "utf8")).resolves.toBe(
        "committed\n",
      )
      await expect(
        readFile(join(cwd, "uncommitted.txt"), "utf8"),
      ).rejects.toThrow()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
