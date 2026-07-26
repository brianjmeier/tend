import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import {
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

export type WorkerWorkspaceState = "preparing" | "ready" | "failed"

export interface WorkerWorkspaceManifestEntry {
  readonly repositoryPath: string
  readonly state: WorkerWorkspaceState
  readonly workspacePath: string
}

export interface WorkerWorkspaceManifest {
  readonly version: 1
  readonly sessions: Readonly<Record<string, WorkerWorkspaceManifestEntry>>
}

export interface WorkerWorkspaceFileSystem {
  readonly mkdir: (
    path: string,
    options: { readonly recursive: true },
  ) => Promise<string | undefined>
  readonly readFile: (path: string, encoding: "utf8") => Promise<string>
  readonly rename: (from: string, to: string) => Promise<void>
  readonly writeFile: (
    path: string,
    contents: string,
    options: { readonly encoding: "utf8"; readonly flag: "wx" },
  ) => Promise<void>
}

export interface WorkerWorkspaceCommandRequest {
  readonly executable: string
  readonly args: readonly string[]
  readonly env?: Readonly<Record<string, string>>
}

export interface WorkerWorkspaceCommandResult {
  readonly exitCode: number
  readonly stderr: string
}

export interface WorkerWorkspaceCommand {
  readonly run: (
    request: WorkerWorkspaceCommandRequest,
  ) => Promise<WorkerWorkspaceCommandResult>
}

export interface ProvisionWorkerWorkspaceRequest {
  readonly repositoryPath: string
  readonly sessionId: string
}

export interface CreateWorkerWorkspaceProvisionerOptions {
  readonly command?: WorkerWorkspaceCommand
  readonly fileSystem?: WorkerWorkspaceFileSystem
  readonly randomId?: () => string
  readonly rootDirectory?: string
}

export class WorkerWorkspaceProvisionError extends Error {
  readonly _tag = "WorkerWorkspaceProvisionError"

  constructor(
    readonly state: WorkerWorkspaceState,
    options?: ErrorOptions,
  ) {
    super(`Worker workspace ${state}.`, options)
  }
}

export const defaultWorkerWorkspacesRoot = (): string =>
  join(
    homedir(),
    "Library",
    "Application Support",
    "dev.michiadas.tend",
    "workspaces",
    "workers",
  )

const defaultFileSystem: WorkerWorkspaceFileSystem = {
  mkdir,
  readFile,
  rename,
  writeFile,
}

const defaultCommand: WorkerWorkspaceCommand = {
  run: ({ executable, args, env }) =>
    new Promise((resolve, reject) => {
      const child = spawn(executable, [...args], {
        env: { ...process.env, ...env },
        shell: false,
        stdio: ["ignore", "ignore", "pipe"],
      })
      let stderr = ""
      child.stderr.setEncoding("utf8")
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk
      })
      child.once("error", reject)
      child.once("close", (exitCode) => {
        resolve({ exitCode: exitCode ?? 1, stderr })
      })
    }),
}

const emptyManifest = (): WorkerWorkspaceManifest => ({
  version: 1,
  sessions: {},
})

const isMissingFile = (error: unknown): boolean =>
  error instanceof Error &&
  "code" in error &&
  (error as Error & { readonly code?: unknown }).code === "ENOENT"

const decodeManifest = (contents: string): WorkerWorkspaceManifest => {
  const manifest: unknown = JSON.parse(contents)
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    !("version" in manifest) ||
    manifest.version !== 1 ||
    !("sessions" in manifest) ||
    typeof manifest.sessions !== "object" ||
    manifest.sessions === null ||
    Array.isArray(manifest.sessions)
  ) {
    throw new Error("The worker workspace manifest is invalid.")
  }
  return manifest as WorkerWorkspaceManifest
}

export const createWorkerWorkspaceProvisioner = ({
  command = defaultCommand,
  fileSystem = defaultFileSystem,
  randomId = randomUUID,
  rootDirectory = defaultWorkerWorkspacesRoot(),
}: CreateWorkerWorkspaceProvisionerOptions = {}) => {
  const manifestPath = join(rootDirectory, "manifest.json")
  let manifestUpdates: Promise<void> = Promise.resolve()

  const updateManifest = (
    sessionId: string,
    entry: WorkerWorkspaceManifestEntry,
  ): Promise<void> => {
    const update = manifestUpdates.then(async () => {
      await fileSystem.mkdir(rootDirectory, { recursive: true })
      const manifest = await fileSystem
        .readFile(manifestPath, "utf8")
        .then(decodeManifest)
        .catch((error: unknown) => {
          if (isMissingFile(error)) return emptyManifest()
          throw error
        })
      const nextManifest: WorkerWorkspaceManifest = {
        version: 1,
        sessions: { ...manifest.sessions, [sessionId]: entry },
      }
      const temporaryPath = join(
        rootDirectory,
        `.manifest.json.${randomUUID()}`,
      )
      await fileSystem.writeFile(
        temporaryPath,
        `${JSON.stringify(nextManifest, null, 2)}\n`,
        { encoding: "utf8", flag: "wx" },
      )
      await fileSystem.rename(temporaryPath, manifestPath)
    })
    manifestUpdates = update.catch(() => undefined)
    return update
  }

  return async ({
    repositoryPath,
    sessionId,
  }: ProvisionWorkerWorkspaceRequest): Promise<string> => {
    const workspacePath = join(rootDirectory, randomId())
    const entry = (state: WorkerWorkspaceState): WorkerWorkspaceManifestEntry => ({
      repositoryPath,
      state,
      workspacePath,
    })

    await updateManifest(sessionId, entry("preparing"))

    try {
      const result = await command.run({
        executable: "git",
        env: { GIT_LFS_SKIP_SMUDGE: "1" },
        args: [
          "clone",
          "--depth",
          "1",
          "--no-local",
          "--no-tags",
          "--",
          repositoryPath,
          workspacePath,
        ],
      })
      if (result.exitCode !== 0) {
        throw new WorkerWorkspaceProvisionError("failed")
      }
    } catch (cause) {
      await updateManifest(sessionId, entry("failed"))
      if (cause instanceof WorkerWorkspaceProvisionError) throw cause
      throw new WorkerWorkspaceProvisionError("failed", { cause })
    }

    await updateManifest(sessionId, entry("ready"))
    return workspacePath
  }
}
