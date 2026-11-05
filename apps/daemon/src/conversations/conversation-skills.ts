import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { mkdir, lstat, open } from "node:fs/promises"
import { dirname, join } from "node:path"

import { speakably } from "../../../../packages/protocol/src/errors"
import { SKILLS_AT_MOST, combinedSkillNames, validSkill, validSkills, validStoredSkills, type LaunchSkills, type SkillManifest, type Skills, type StoredSkills } from "../../../../packages/tend/src/skills"
import { countLoad } from "../runtime/main-thread-watch"
import { writeOwnerFile } from "../state/owner-file"

const SKILLS_FOLDER = "tend-skills"
const MAX_SOURCE_BYTES = 128 * 1024
const digestOf = (source: string | Uint8Array): string => createHash("sha256").update(source).digest("hex")
const skillFileOf = (stateDir: string, name: string): string => join(stateDir, SKILLS_FOLDER, "skills", name, "SKILL.md")
const unsafe = (name: string): Error => new Error(`The recorded skill "${name}" is missing, changed or unsafe; restore its original SKILL.md before continuing.`)

const privateDirectory = async (path: string, create: boolean): Promise<void> => {
  countLoad("skill-directory opens")
  if (create) {
    await mkdir(path, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error
    })
  }
  const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
    .catch(() => { throw new Error("The conversation's skill directory is missing or unsafe.") })
  try {
    const standing = await handle.stat()
    if (!standing.isDirectory() || standing.uid !== process.getuid?.() || (standing.mode & 0o077) !== 0) {
      throw new Error("The conversation's skill directory is not private.")
    }
  } finally { await handle.close() }
}

export const conversationSkillsOf = (skills: Skills, program: Skills | undefined): Skills => {
  const valid = validSkills(skills)
  const own = validSkills(program ?? {})
  const clash = Object.keys(valid).find((name) => Object.hasOwn(own, name))
  if (clash !== undefined) speakably(`The skill "${clash}" is the program's own; name the conversation's skill differently.`)
  if (Object.keys(valid).length + Object.keys(own).length > SKILLS_AT_MOST) speakably(`A conversation carries at most ${String(SKILLS_AT_MOST)} skills.`)
  return valid
}

export type ConversationSkills = {
  launching(stateDir: string): void
  writeSkills(stateDir: string, skills: Skills | undefined): Promise<SkillManifest>
  readPinnedSkills(stateDir: string, stored: StoredSkills | undefined): Promise<{ sources: Skills; manifest: SkillManifest }>
  prepareReviveSkills(
    stateDir: string,
    programPin: StoredSkills | undefined,
    conversationPin: StoredSkills | undefined,
    declared: Skills | undefined,
  ): Promise<{ program: SkillManifest; conversation: SkillManifest }>
}

export const openConversationSkills = (): ConversationSkills => {
  const checked = new Map<string, Set<string>>()

  const skillDirectories = async (stateDir: string, name: string, create: boolean): Promise<void> => {
    const standing = checked.get(stateDir) ?? new Set<string>()
    const directories: ReadonlyArray<readonly [string, boolean]> = [
      [dirname(stateDir), false],
      [stateDir, false],
      [join(stateDir, SKILLS_FOLDER), create],
      [join(stateDir, SKILLS_FOLDER, "skills"), create],
      [join(stateDir, SKILLS_FOLDER, "skills", name), create],
    ]
    for (const [path, creating] of directories) {
      if (!create && standing.has(path)) continue
      await privateDirectory(path, creating)
      standing.add(path)
    }
    checked.set(stateDir, standing)
  }

  const readSkill = async (stateDir: string, name: string, expected?: string): Promise<string> => {
    try {
      return await readCheckedSkill(stateDir, name, expected)
    } catch (error) {
      checked.delete(stateDir)
      throw error
    }
  }

  const readCheckedSkill = async (stateDir: string, name: string, expected?: string): Promise<string> => {
    await skillDirectories(stateDir, name, false)
    const file = await open(skillFileOf(stateDir, name), constants.O_RDONLY | constants.O_NOFOLLOW)
      .catch(() => { throw unsafe(name) })
    try {
      const before = await file.stat()
      if (!before.isFile() || before.nlink !== 1 || before.uid !== process.getuid?.() ||
        (before.mode & 0o077) !== 0 || before.size > MAX_SOURCE_BYTES) throw unsafe(name)
      const bytes = await file.readFile()
      const after = await file.stat()
      const named = await lstat(skillFileOf(stateDir, name)).catch(() => { throw unsafe(name) })
      if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || bytes.length !== before.size ||
        !named.isFile() || named.dev !== before.dev || named.ino !== before.ino ||
        after.nlink !== 1 || after.uid !== process.getuid?.() || (after.mode & 0o077) !== 0 ||
        (expected !== undefined && digestOf(bytes) !== expected)) throw unsafe(name)
      const source = bytes.toString("utf8")
      if (!Buffer.from(source).equals(bytes)) throw unsafe(name)
      try { validSkill(name, source) } catch { throw unsafe(name) }
      return source
    } finally { await file.close() }
  }

  const writePreparedSkills = async (stateDir: string, skills: Skills | undefined, unpinned: boolean): Promise<SkillManifest> => {
    const entries = Object.entries(validSkills(skills ?? {}))
    const manifest: Record<string, string> = {}
    for (const [name, source] of entries) {
      await skillDirectories(stateDir, name, true)
      const hash = digestOf(source)
      const file = skillFileOf(stateDir, name)
      const standing = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return undefined
        throw unsafe(name)
      })
      if (standing !== undefined) {
        await standing.close()
        const prior = await readSkill(stateDir, name, unpinned ? undefined : hash)
        if (unpinned && prior !== source) await writeOwnerFile(file, source, 0o600)
      } else {
        await writeOwnerFile(file, source, 0o600)
      }
      await readSkill(stateDir, name, hash)
      manifest[name] = hash
    }
    return Object.freeze(manifest)
  }

  const readPinnedSkills = async (stateDir: string, stored: StoredSkills | undefined): Promise<{ sources: Skills; manifest: SkillManifest }> => {
    const valid = validStoredSkills(stored ?? {})
    const entries = Array.isArray(valid) ? valid.map(name => [name, undefined] as const) : Object.entries(valid)
    const sources: Record<string, string> = {}
    const manifest: Record<string, string> = {}
    for (const [name, expected] of entries) {
      const source = await readSkill(stateDir, name, expected)
      sources[name] = source
      manifest[name] = expected ?? digestOf(source)
    }
    return { sources: Object.freeze(sources), manifest: Object.freeze(manifest) }
  }

  return {
    launching: (stateDir) => { checked.delete(stateDir) },
    writeSkills: (stateDir, skills) => writePreparedSkills(stateDir, skills, false),
    readPinnedSkills,
    prepareReviveSkills: async (stateDir, programPin, conversationPin, declared) => {
      checked.delete(stateDir)
      const conversation = await readPinnedSkills(stateDir, conversationPin)
      const program = programPin === undefined
        ? { sources: validSkills(declared ?? {}), manifest: undefined }
        : await readPinnedSkills(stateDir, programPin)
      conversationSkillsOf(conversation.sources, program.sources)
      return {
        program: program.manifest ?? await writePreparedSkills(stateDir, program.sources, true),
        conversation: conversation.manifest,
      }
    },
  }
}

export const launchSkillsOf = (stateDir: string, program: StoredSkills | undefined, conversation: StoredSkills | undefined): LaunchSkills | undefined => {
  const names = combinedSkillNames(program ?? {}, conversation ?? {})
  return names.length === 0 ? undefined : { root: join(stateDir, SKILLS_FOLDER), names }
}
