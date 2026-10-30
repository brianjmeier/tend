
import { constants, realpathSync } from "node:fs"
import {
  mkdir,
  open,
  rename,
  unlink,
} from "node:fs/promises"
import { isAbsolute, join, normalize } from "node:path"

import { TEND_PAGES_SKILL, TEND_PAGES_SKILL_NAME, TEND_SKILL, TEND_SKILL_NAME } from "../../../../packages/tend/src/agent-guidance"

import { writeOwnerFile } from "../state/owner-file"
import { PI_SIGN_IN_SCRIPT } from "./pi-sign-in"

import { cliLauncherScript } from "../../../cli/src/cli-launch"
import { readRepositorySource } from "../stations/read-source.macro" with { type: "macro" }

const pi = Object.freeze(
  readRepositorySource("apps/daemon/src/agents/pi-extension.ts"),
)

export const INTERNAL_PROGRAM_ADAPTER_SOURCES = Object.freeze({ pi })

const PI_SHIM = `#!/bin/sh
set -eu

case "$0" in
  */*) ;;
  *) exit 126 ;;
esac
bin_directory=\${0%/*}
adapter_directory=\${bin_directory%/*}
if [ "\${TEND_PI_PARENT_PATH-}" = "" ] || [ "\${PATH-}" != "$bin_directory:$TEND_PI_PARENT_PATH" ]; then
  exit 126
fi
PATH=$TEND_PI_PARENT_PATH
unset TEND_PI_PARENT_PATH
export PATH
if [ "\${TEND_PI_GUIDANCE_SUPPLIED-}" = "1" ]; then
  unset TEND_PI_GUIDANCE_SUPPLIED
  exec pi --extension "$adapter_directory/pi-extension.ts" "$@"
fi
unset TEND_PI_GUIDANCE_SUPPLIED
exec pi --extension "$adapter_directory/pi-extension.ts" --skill "$adapter_directory/skills/${TEND_SKILL_NAME}" --skill "$adapter_directory/skills/${TEND_PAGES_SKILL_NAME}" "$@"
`

export type MaterializedProgramAdapters = {
  readonly binDirectory: string
  readonly piExtensionPath: string
  readonly piSignInPath: string
  readonly tendSkillDirectory: string
  readonly pagesSkillDirectory: string
}

export type ProgramAdapterPathPolicy = {
  environmentFor(parentPath: string | undefined): {
    PATH: string
    TEND_PI_PARENT_PATH: string
  }
}

const unsafeAdapterPath = (): Error =>
  new Error("Tend's Pi program adapter cannot prepare a safe PATH.")

const pathIdentity = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return normalize(path)
  }
}

export const createProgramAdapterPathPolicy = (
  binDirectory: string,
): ProgramAdapterPathPolicy => {
  if (!isAbsolute(binDirectory) || binDirectory.includes(":")) {
    throw unsafeAdapterPath()
  }
  const binIdentity = pathIdentity(binDirectory)
  return {
    environmentFor: (parentPath) => {
      if (
        parentPath === undefined ||
        parentPath.length === 0 ||
        parentPath.includes("\n") ||
        parentPath.includes("\r") ||
        parentPath
          .split(":")
          .some(
            (entry) =>
              entry.length === 0 ||
              !isAbsolute(entry) ||
              pathIdentity(entry) === binIdentity,
          )
      ) {
        throw unsafeAdapterPath()
      }
      return {
        PATH: `${binDirectory}:${parentPath}`,
        TEND_PI_PARENT_PATH: parentPath,
      }
    },
  }
}

const unsafePrivateState = (): Error =>
  new Error("Tend's private program-adapter state is unsafe.")

const ensurePrivateDirectory = async (path: string): Promise<void> => {
  try {
    await mkdir(path, { mode: 0o700 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw unsafePrivateState()
    }
  }
  let directory: Awaited<ReturnType<typeof open>>
  try {
    directory = await open(
      path,
      constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_RDONLY,
    )
  } catch {
    throw unsafePrivateState()
  }
  try {
    const stat = await directory.stat()
    const expectedUid = process.getuid?.()
    if (
      !stat.isDirectory() ||
      (expectedUid !== undefined && stat.uid !== expectedUid)
    ) {
      throw unsafePrivateState()
    }
    await directory.chmod(0o700)
  } finally {
    await directory.close()
  }
}

const hasExactPrivateContents = async (
  path: string,
  contents: string,
  mode: number,
): Promise<boolean> => {
  let file: Awaited<ReturnType<typeof open>>
  try {
    file = await open(path, constants.O_NOFOLLOW | constants.O_RDONLY)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
    throw unsafePrivateState()
  }
  try {
    const stat = await file.stat()
    const expectedUid = process.getuid?.()
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      (expectedUid !== undefined && stat.uid !== expectedUid)
    ) {
      throw unsafePrivateState()
    }
    if (
      (stat.mode & 0o777) !== mode ||
      stat.size !== Buffer.byteLength(contents)
    ) {
      return false
    }
    return (await file.readFile("utf8")) === contents
  } finally {
    await file.close()
  }
}

const PROGRAM_ADAPTERS_DIRECTORY = "program-adapters-v1"

export const piSignInPathIn = (stateDirectory: string): string =>
  join(stateDirectory, PROGRAM_ADAPTERS_DIRECTORY, "pi-sign-in.mjs")

export const materializeProgramAdapters = async (options: {
  readonly stateDirectory: string
  readonly cliLaunch?: readonly string[]
}): Promise<MaterializedProgramAdapters> => {
  const directory = join(options.stateDirectory, PROGRAM_ADAPTERS_DIRECTORY)
  const binDirectory = join(directory, "bin")
  const piExtensionPath = join(directory, "pi-extension.ts")
  await ensurePrivateDirectory(directory)
  await ensurePrivateDirectory(binDirectory)
  if (!(await hasExactPrivateContents(piExtensionPath, pi.source, 0o600))) {
    await writeOwnerFile(piExtensionPath, pi.source, 0o600)
  }
  const piShimPath = join(binDirectory, "pi")
  if (!(await hasExactPrivateContents(piShimPath, PI_SHIM, 0o700))) {
    await writeOwnerFile(piShimPath, PI_SHIM, 0o700)
  }
  const piSignInPath = piSignInPathIn(options.stateDirectory)
  if (!(await hasExactPrivateContents(piSignInPath, PI_SIGN_IN_SCRIPT, 0o700))) {
    await writeOwnerFile(piSignInPath, PI_SIGN_IN_SCRIPT, 0o700)
  }
  const skillsDirectory = join(directory, "skills")
  const tendSkillDirectory = join(skillsDirectory, TEND_SKILL_NAME)
  await ensurePrivateDirectory(skillsDirectory)
  await ensurePrivateDirectory(tendSkillDirectory)
  const tendSkillPath = join(tendSkillDirectory, "SKILL.md")
  if (!(await hasExactPrivateContents(tendSkillPath, TEND_SKILL, 0o600))) {
    await writeOwnerFile(tendSkillPath, TEND_SKILL, 0o600)
  }
  const pagesSkillDirectory = join(skillsDirectory, TEND_PAGES_SKILL_NAME)
  await ensurePrivateDirectory(pagesSkillDirectory)
  const pagesSkillPath = join(pagesSkillDirectory, "SKILL.md")
  if (!(await hasExactPrivateContents(pagesSkillPath, TEND_PAGES_SKILL, 0o600))) {
    await writeOwnerFile(pagesSkillPath, TEND_PAGES_SKILL, 0o600)
  }
  if (options.cliLaunch !== undefined) {
    const tendLauncherPath = join(binDirectory, "tend")
    const launcher = cliLauncherScript(options.cliLaunch)
    if (!(await hasExactPrivateContents(tendLauncherPath, launcher, 0o700))) {
      await writeOwnerFile(tendLauncherPath, launcher, 0o700)
    }
  }
  return { binDirectory, piExtensionPath, piSignInPath, tendSkillDirectory, pagesSkillDirectory }
}

export const assertEmbeddedProgramAdapterSources = () => {
  if (
    pi.file !== "apps/daemon/src/agents/pi-extension.ts" ||
    !pi.source.includes("export default createTendPiExtension({")
  ) {
    throw new Error("The embedded Pi program adapter source is unavailable.")
  }
  return INTERNAL_PROGRAM_ADAPTER_SOURCES
}
