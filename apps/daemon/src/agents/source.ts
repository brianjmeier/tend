/** Internal source custody for program adapters Tend carries in its daemon. */

import { constants, realpathSync } from "node:fs"
import {
  mkdir,
  open,
  rename,
  unlink,
} from "node:fs/promises"
import { isAbsolute, join, normalize } from "node:path"

import { TEND_BOARD_SKILL, TEND_BOARD_SKILL_NAME, TEND_PAIRING_SKILL } from "./tend-board-skill"

import { writeOwnerFile } from "../state/owner-file"

import { cliLauncherScript } from "../../../cli/src/cli-launch"
import { readRepositorySource } from "../contexts/read-source.macro" with { type: "macro" }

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
exec pi --extension "$adapter_directory/pi-extension.ts" --skill "$adapter_directory/skills/${TEND_BOARD_SKILL_NAME}" --skill "$adapter_directory/skills/tend-pairing" "$@"
`

export type MaterializedProgramAdapters = {
  readonly binDirectory: string
  readonly piExtensionPath: string
  /** The `tend-board` skill directory the shim hands Pi with `--skill`. */
  readonly boardSkillDirectory: string
}

/** The launch-side half of the shim handshake above: PI_SHIM demands exactly
 *  `PATH == "<binDirectory>:<parent>"` with `TEND_PI_PARENT_PATH == parent`,
 *  so the sandwich is built and validated here, beside the text it must
 *  satisfy. Refusal gates every spawn that would carry the shim. */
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

export const materializeProgramAdapters = async (options: {
  readonly stateDirectory: string
  /** How to re-enter this daemon as the CLI (`cliLaunchForThisProcess`);
   *  absent, no `tend` launcher is written. */
  readonly cliLaunch?: readonly string[]
}): Promise<MaterializedProgramAdapters> => {
  const directory = join(options.stateDirectory, "program-adapters-v1")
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
  /* The board skill beside the extension: the shim names it, so every
     conversation Tend spawns knows the board — no profile edit required. */
  const skillsDirectory = join(directory, "skills")
  const boardSkillDirectory = join(skillsDirectory, TEND_BOARD_SKILL_NAME)
  await ensurePrivateDirectory(skillsDirectory)
  await ensurePrivateDirectory(boardSkillDirectory)
  const boardSkillPath = join(boardSkillDirectory, "SKILL.md")
  if (!(await hasExactPrivateContents(boardSkillPath, TEND_BOARD_SKILL, 0o600))) {
    await writeOwnerFile(boardSkillPath, TEND_BOARD_SKILL, 0o600)
  }
  const pairingDirectory = join(skillsDirectory, "tend-pairing")
  await ensurePrivateDirectory(pairingDirectory)
  const pairingPath = join(pairingDirectory, "SKILL.md")
  if (!(await hasExactPrivateContents(pairingPath, TEND_PAIRING_SKILL, 0o600))) {
    await writeOwnerFile(pairingPath, TEND_PAIRING_SKILL, 0o600)
  }
  /* `tend` beside `pi`: the agent's hands and the shell's, one launcher. The
     adapter reaches it by this path; the pi shim resets PATH, so it is
     never found by name. */
  if (options.cliLaunch !== undefined) {
    const tendLauncherPath = join(binDirectory, "tend")
    const launcher = cliLauncherScript(options.cliLaunch)
    if (!(await hasExactPrivateContents(tendLauncherPath, launcher, 0o700))) {
      await writeOwnerFile(tendLauncherPath, launcher, 0o700)
    }
  }
  return { binDirectory, piExtensionPath, boardSkillDirectory }
}

/**
 * A daemon-start assertion makes the embedded bytes a live sidecar dependency,
 * not an accessor a bundler may discard as unused.
 */
export const assertEmbeddedProgramAdapterSources = () => {
  if (
    !pi.source.includes("TEND_PI_PROGRAM_ADAPTER_V1") ||
    !pi.source.includes("export default createTendPiExtension()")
  ) {
    throw new Error("The embedded Pi program adapter source is unavailable.")
  }
  return INTERNAL_PROGRAM_ADAPTER_SOURCES
}
