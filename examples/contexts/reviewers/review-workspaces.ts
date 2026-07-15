import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

export interface ReviewWorkspaceCommand {
  readonly run: (request: {
    readonly executable: string
    readonly args: readonly string[]
  }) => Promise<{ readonly exitCode: number }>
}

export interface CreateReviewWorkspaceProvisionerOptions {
  readonly command?: ReviewWorkspaceCommand
  readonly randomId?: () => string
  readonly rootDirectory?: string
}

export class ReviewWorkspaceProvisionError extends Error {
  readonly _tag = "ReviewWorkspaceProvisionError"

  constructor(options?: ErrorOptions) {
    super("Reviewer workspace clone failed.", options)
  }
}

interface ReviewWorkspaceManifestEntry {
  readonly repositoryPath: string
  readonly state: "preparing" | "ready" | "failed"
  readonly workspacePath: string
}

interface ReviewWorkspaceManifest {
  readonly version: 1
  readonly sessions: Readonly<Record<string, ReviewWorkspaceManifestEntry>>
}

export const defaultReviewWorkspacesRoot = (): string =>
  join(
    homedir(),
    "Library",
    "Application Support",
    "dev.michiadas.tend",
    "workspaces",
    "reviewers",
  )

const defaultCommand: ReviewWorkspaceCommand = {
  run: ({ executable, args }) =>
    new Promise((resolve, reject) => {
      const child = spawn(executable, [...args], {
        shell: false,
        stdio: "ignore",
      })
      child.once("error", reject)
      child.once("close", (exitCode) => {
        resolve({ exitCode: exitCode ?? 1 })
      })
    }),
}

const emptyManifest = (): ReviewWorkspaceManifest => ({
  version: 1,
  sessions: {},
})

const isMissingFile = (error: unknown): boolean =>
  error instanceof Error &&
  "code" in error &&
  (error as Error & { readonly code?: unknown }).code === "ENOENT"

const readManifest = async (path: string): Promise<ReviewWorkspaceManifest> => {
  let contents: string
  try {
    contents = await readFile(path, "utf8")
  } catch (error) {
    if (isMissingFile(error)) return emptyManifest()
    throw error
  }
  const parsed: unknown = JSON.parse(contents)
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("version" in parsed) ||
    parsed.version !== 1 ||
    !("sessions" in parsed) ||
    typeof parsed.sessions !== "object" ||
    parsed.sessions === null ||
    Array.isArray(parsed.sessions)
  ) {
    throw new Error("The reviewer workspace manifest is invalid.")
  }
  return parsed as ReviewWorkspaceManifest
}

export const createReviewWorkspaceProvisioner = ({
  command = defaultCommand,
  randomId = randomUUID,
  rootDirectory = defaultReviewWorkspacesRoot(),
}: CreateReviewWorkspaceProvisionerOptions = {}) => {
  const manifestPath = join(rootDirectory, "manifest.json")
  let manifestUpdates: Promise<void> = Promise.resolve()

  const track = (
    sessionId: string,
    entry: ReviewWorkspaceManifestEntry,
  ): Promise<void> => {
    const update = manifestUpdates.then(async () => {
      await mkdir(rootDirectory, { recursive: true })
      const manifest = await readManifest(manifestPath)
      const next: ReviewWorkspaceManifest = {
        version: 1,
        sessions: { ...manifest.sessions, [sessionId]: entry },
      }
      const temporaryPath = join(
        rootDirectory,
        `.manifest.json.${randomUUID()}`,
      )
      await writeFile(temporaryPath, `${JSON.stringify(next, null, 2)}\n`, {
        encoding: "utf8",
        flag: "wx",
      })
      await rename(temporaryPath, manifestPath)
    })
    manifestUpdates = update.catch(() => undefined)
    return update
  }

  return async ({
    repositoryPath,
    sessionId,
  }: {
    readonly repositoryPath: string
    readonly sessionId: string
  }): Promise<string> => {
    const workspacePath = join(rootDirectory, randomId())
    const entry = (
      state: ReviewWorkspaceManifestEntry["state"],
    ): ReviewWorkspaceManifestEntry => ({
      repositoryPath,
      state,
      workspacePath,
    })

    await track(sessionId, entry("preparing"))
    try {
      const result = await command.run({
        executable: "git",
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
      if (result.exitCode !== 0) throw new ReviewWorkspaceProvisionError()
    } catch (cause) {
      await track(sessionId, entry("failed"))
      if (cause instanceof ReviewWorkspaceProvisionError) throw cause
      throw new ReviewWorkspaceProvisionError({ cause })
    }
    await track(sessionId, entry("ready"))
    return workspacePath
  }
}
