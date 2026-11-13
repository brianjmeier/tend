import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { NOT_SAMPLED } from "../runtime/cpu-sample"
import { watchMainThread } from "../runtime/main-thread-watch"
import type { Clock } from "../runtime/timers"
import { openConversationSkills } from "./conversation-skills"

const skillSource = (name: string, description = "Reads carefully.") => `---\nname: ${name}\ndescription: ${description}\n---\n\nBody.\n`

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

const conversationStore = async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-skills-"))
  roots.push(root)
  const store = join(root, "conversations")
  await mkdir(store, { mode: 0o700 })
  const stateDir = join(store, "sess-a")
  await mkdir(stateDir, { mode: 0o700 })
  return { stateDir }
}

const directoryOpensDuring = async (work: () => Promise<void>): Promise<string> => {
  let now = 0
  let beat: (() => void) | undefined
  const clock: Clock = { now: () => now, setTimeout: (callback) => { beat = callback; return callback }, clearTimeout: () => { beat = undefined } }
  let cpu = 0
  const warnings: string[] = []
  const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => cpu })
  await watch.during("skill reads", work)
  cpu = 60_000
  now = 60_000
  beat?.()
  watch.stop()
  return warnings.find((line) => line.includes("was busy")) ?? ""
}

describe("a conversation's skills", () => {
  test("ten skill reads in one launch open the five skill directories once, and none after the launch wrote them", async () => {
    const { stateDir } = await conversationStore()
    const writing = openConversationSkills()
    const manifest = await writing.writeSkills(stateDir, { reader: skillSource("reader") })
    const afterWrite = await directoryOpensDuring(async () => {
      for (let read = 0; read < 10; read++) await writing.readPinnedSkills(stateDir, manifest)
    })
    expect(afterWrite).toContain("Most called: skill reads ×1")
    expect(afterWrite).not.toContain("skill-directory opens")
    const next = openConversationSkills()
    const tally = await directoryOpensDuring(async () => {
      for (let read = 0; read < 10; read++) {
        expect((await next.readPinnedSkills(stateDir, manifest)).sources.reader).toBe(skillSource("reader"))
      }
    })
    expect(tally).toContain("skill reads ×1 (5 skill-directory opens)")
  })

  test("a skill directory opened to others is refused on the next launch", async () => {
    const { stateDir } = await conversationStore()
    const manifest = await openConversationSkills().writeSkills(stateDir, { reader: skillSource("reader") })
    await chmod(join(stateDir, "tend-skills", "skills"), 0o755)
    await expect(openConversationSkills().readPinnedSkills(stateDir, manifest)).rejects.toThrow("not private")
  })

  test("a skill directory opened to others after a launch read it is refused when the conversation launches again in the same daemon", async () => {
    const { stateDir } = await conversationStore()
    const daemon = openConversationSkills()
    const manifest = await daemon.writeSkills(stateDir, { reader: skillSource("reader") })
    await daemon.readPinnedSkills(stateDir, manifest)
    await chmod(join(stateDir, "tend-skills", "skills", "reader"), 0o755)
    daemon.launching(stateDir)
    await expect(daemon.readPinnedSkills(stateDir, manifest)).rejects.toThrow("not private")
  })

  test("a skill directory swapped for a symlink is refused on the next launch", async () => {
    const { stateDir } = await conversationStore()
    const manifest = await openConversationSkills().writeSkills(stateDir, { reader: skillSource("reader") })
    const skillDir = join(stateDir, "tend-skills", "skills", "reader")
    const elsewhere = join(stateDir, "elsewhere")
    await rename(skillDir, elsewhere)
    await symlink(elsewhere, skillDir)
    await expect(openConversationSkills().readPinnedSkills(stateDir, manifest)).rejects.toThrow("missing or unsafe")
  })

  test("a skill file changed after its directories were checked is still refused on read in the same launch", async () => {
    const { stateDir } = await conversationStore()
    const launch = openConversationSkills()
    const manifest = await launch.writeSkills(stateDir, { reader: skillSource("reader") })
    await launch.readPinnedSkills(stateDir, manifest)
    const file = join(stateDir, "tend-skills", "skills", "reader", "SKILL.md")
    await writeFile(file, skillSource("reader", "Reads something else."), { mode: 0o600 })
    await expect(launch.readPinnedSkills(stateDir, manifest)).rejects.toThrow('The recorded skill "reader" is missing, changed or unsafe')
    await rm(file)
    await symlink(join(stateDir, "elsewhere.md"), file)
    await writeFile(join(stateDir, "elsewhere.md"), skillSource("reader"), { mode: 0o600 })
    await expect(launch.readPinnedSkills(stateDir, manifest)).rejects.toThrow('The recorded skill "reader" is missing, changed or unsafe')
  })
})
