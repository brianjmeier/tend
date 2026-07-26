import { expect, test } from "bun:test"
import { execFile } from "node:child_process"
import {
  mkdtemp,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { promisify } from "node:util"
import {
  createWorkerWorkspaceProvisioner,
  type WorkerWorkspaceCommand,
  type WorkerWorkspaceFileSystem,
} from "./worker-workspaces"

const execFileAsync = promisify(execFile)

test("provisioning atomically tracks preparing then ready around a shell-free shallow clone", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-worker-unit-"))
  const atomicRenames: Array<readonly [string, string]> = []
  const fileSystem: WorkerWorkspaceFileSystem = {
    mkdir,
    readFile,
    rename: async (from, to) => {
      atomicRenames.push([from, to])
      await rename(from, to)
    },
    writeFile,
  }
  const cloneRequests: Parameters<WorkerWorkspaceCommand["run"]>[0][] = []
  const command: WorkerWorkspaceCommand = {
    run: async (request) => {
      cloneRequests.push(request)
      const manifest = JSON.parse(
        await readFile(join(root, "manifest.json"), "utf8"),
      )
      expect(manifest.sessions["worker-1"].state).toBe("preparing")
      return { exitCode: 0, stderr: "" }
    },
  }

  try {
    const provision = createWorkerWorkspaceProvisioner({
      command,
      fileSystem,
      randomId: () => "workspace-a",
      rootDirectory: root,
    })
    const cwd = await provision({
      repositoryPath: "/Users/example/repository",
      sessionId: "worker-1",
    })

    expect(cwd).toBe(join(root, "workspace-a"))
    expect(cloneRequests).toEqual([
      {
        executable: "git",
        env: { GIT_LFS_SKIP_SMUDGE: "1" },
        args: [
          "clone",
          "--depth",
          "1",
          "--no-local",
          "--no-tags",
          "--",
          "/Users/example/repository",
          join(root, "workspace-a"),
        ],
      },
    ])
    const manifest = JSON.parse(
      await readFile(join(root, "manifest.json"), "utf8"),
    )
    expect(manifest).toEqual({
      version: 1,
      sessions: {
        "worker-1": {
          repositoryPath: "/Users/example/repository",
          state: "ready",
          workspacePath: join(root, "workspace-a"),
        },
      },
    })
    expect(atomicRenames).toHaveLength(2)
    expect(
      atomicRenames.every(
        ([from, to]) =>
          from.startsWith(join(root, ".manifest.json.")) &&
          to === join(root, "manifest.json"),
      ),
    ).toBe(true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a failed clone remains durably tracked and its workspace is not deleted", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-worker-failure-"))
  const provision = createWorkerWorkspaceProvisioner({
    command: {
      run: async () => ({ exitCode: 128, stderr: "clone failed" }),
    },
    randomId: () => "workspace-failed",
    rootDirectory: root,
  })

  try {
    await expect(
      provision({
        repositoryPath: "/Users/example/repository",
        sessionId: "worker-failed",
      }),
    ).rejects.toThrow("Worker workspace failed.")

    const manifest = JSON.parse(
      await readFile(join(root, "manifest.json"), "utf8"),
    )
    expect(manifest.sessions["worker-failed"]).toEqual({
      repositoryPath: "/Users/example/repository",
      state: "failed",
      workspacePath: join(root, "workspace-failed"),
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("two workers clone unique shallow workspaces from committed HEAD and return those launch directories", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-worker-integration-"))
  const repositoryPath = join(root, "repository")
  const workspacesRoot = join(root, "app-support", "workers")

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
        "test: seed worker repository",
      ],
      { cwd: repositoryPath },
    )
    await writeFile(join(repositoryPath, "not-committed.txt"), "dirty\n")

    const ids = ["workspace-one", "workspace-two"]
    const provision = createWorkerWorkspaceProvisioner({
      randomId: () => ids.shift() ?? "unexpected-workspace",
      rootDirectory: workspacesRoot,
    })
    const firstCwd = await provision({
      repositoryPath,
      sessionId: "worker-one",
    })
    const secondCwd = await provision({
      repositoryPath,
      sessionId: "worker-two",
    })

    expect(firstCwd).toBe(join(workspacesRoot, "workspace-one"))
    expect(secondCwd).toBe(join(workspacesRoot, "workspace-two"))
    expect(firstCwd).not.toBe(secondCwd)
    for (const cwd of [firstCwd, secondCwd]) {
      const { stdout: shallow } = await execFileAsync(
        "git",
        ["rev-parse", "--is-shallow-repository"],
        { cwd },
      )
      expect(shallow.trim()).toBe("true")
      await expect(readFile(join(cwd, "committed.txt"), "utf8")).resolves.toBe(
        "committed\n",
      )
      await expect(
        readFile(join(cwd, "not-committed.txt"), "utf8"),
      ).rejects.toThrow()
    }

    const manifest = JSON.parse(
      await readFile(join(workspacesRoot, "manifest.json"), "utf8"),
    )
    expect(manifest.version).toBe(1)
    expect(manifest.sessions).toEqual({
      "worker-one": {
        repositoryPath,
        state: "ready",
        workspacePath: firstCwd,
      },
      "worker-two": {
        repositoryPath,
        state: "ready",
        workspacePath: secondCwd,
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
