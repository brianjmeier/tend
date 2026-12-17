import { describe, expect, test } from "bun:test"

import { RoleId, SkillName, TendyId } from "../../../../packages/protocol/src/index"
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { launchedWith, releasedOf, releasedRead, type Guidance, type Released } from "./index"
import shipped from "./released.json"

const TENDY = TendyId.spelled("t-builder")
const BUILDER = RoleId.spelled("builder")

const LAUNCHED: Guidance = {
  tools: [
    { call: "garden.about", tool: { says: "What a word means.", input: { word: "string" }, onlyReads: true } },
    { call: "messages.mail", tool: { says: "Mails a Tendy.", input: { to: "string" }, onlyReads: false } },
  ],
  words: [{ word: "board", says: "What the person looks at." }],
  skills: [{ name: SkillName.spelled("role"), body: "You build." }],
  launch: ["Read the `role` skill before your first action."],
}

type Letter = { readonly tendy: TendyId; readonly words: string }

const noticing = (released: Released = { release: "0.0.0", shared: {}, roles: {} }) => {
  const letters: Letter[] = []
  const reading = launchedWith({
    files: fakeWorld(FAKE_START).files,
    under: "/state/launched-with",
    released,
    tell: async (tendy, words) => {
      letters.push({ tendy, words })
    },
  })
  return { letters, heard: reading.heard }
}

const withTool = (says: string): Guidance => ({ ...LAUNCHED, tools: LAUNCHED.tools.map((one) => (one.call === "messages.mail" ? { ...one, tool: { ...one.tool, says } } : one)) })

describe("a Tendy hears once what changed in what it read when it started", () => {
  test("a Tendy whose guidance is unchanged hears nothing, however often it is launched again", async () => {
    const { letters, heard } = noticing()
    await heard(TENDY, BUILDER, LAUNCHED, { kind: "fresh" })
    await heard(TENDY, BUILDER, LAUNCHED, { kind: "continued" })
    await heard(TENDY, BUILDER, LAUNCHED, { kind: "continued" })
    expect(letters).toHaveLength(0)
  })

  test("a continued conversation hears the new description of a changed tool, quoted, and nothing it read as it was", async () => {
    const { letters, heard } = noticing()
    await heard(TENDY, BUILDER, LAUNCHED, { kind: "fresh" })
    await heard(TENDY, BUILDER, withTool("Mails a Tendy; the key makes it once."), { kind: "continued" })
    expect(letters).toHaveLength(1)
    expect(letters[0]!.words).toContain("`messages.mail`")
    expect(letters[0]!.words).toContain("> Mails a Tendy; the key makes it once.")
    expect(letters[0]!.words).not.toContain("garden.about` now")
    expect(letters[0]!.words).not.toContain("skill")
  })

  test("the same change is told once, however often the code is loaded again or the Tendy launched again", async () => {
    const { letters, heard } = noticing()
    await heard(TENDY, BUILDER, LAUNCHED, { kind: "fresh" })
    const changed = withTool("Mails a Tendy, once.")
    await heard(TENDY, BUILDER, changed, { kind: "continued" })
    await heard(TENDY, BUILDER, changed, { kind: "continued" })
    expect(letters).toHaveLength(1)
  })

  test("a new conversation reads everything afresh, so it hears nothing and the next change is measured from it", async () => {
    const { letters, heard } = noticing()
    await heard(TENDY, BUILDER, LAUNCHED, { kind: "fresh" })
    await heard(TENDY, BUILDER, withTool("Second."), { kind: "fresh" })
    await heard(TENDY, BUILDER, withTool("Second."), { kind: "continued" })
    expect(letters).toHaveLength(0)
  })

  test("a changed word points to garden.about, a changed skill and launch words are quoted, and lost or new pieces are named", async () => {
    const { letters, heard } = noticing()
    await heard(TENDY, BUILDER, LAUNCHED, { kind: "fresh" })
    const now: Guidance = {
      tools: [LAUNCHED.tools[0]!, { call: "tend.assign", tool: { says: "Assigns work.", input: {}, onlyReads: false } }],
      words: [{ word: "board", says: "Where the work is drawn." }],
      skills: [{ name: SkillName.spelled("role"), body: "You build, then hand in." }],
      launch: ["Read the `role` skill first."],
    }
    await heard(TENDY, BUILDER, now, { kind: "continued" })
    const words = letters[0]!.words
    expect(words).toContain("`garden.about` and the word `board`")
    expect(words).toContain("> You build, then hand in.")
    expect(words).toContain("> Read the `role` skill first.")
    expect(words).toContain("You now hold `tend.assign`")
    expect(words).toContain("You no longer hold `messages.mail`")
  })

  test("a Tendy launched before Tend kept any record is measured against the last release of its role, which names changes but not what its garden adds", async () => {
    const releasedBuilder = releasedOf("0.0.8", [{ role: BUILDER, guidance: LAUNCHED }])
    const { letters, heard } = noticing(releasedBuilder)
    const carried: Guidance = { ...withTool("Mails a Tendy, now with keys."), tools: [...withTool("Mails a Tendy, now with keys.").tools, { call: "pr.attach", tool: { says: "Attaches.", input: {}, onlyReads: false } }] }
    await heard(TENDY, BUILDER, carried, { kind: "continued" })
    expect(letters).toHaveLength(1)
    expect(letters[0]!.words).toContain("`messages.mail`")
    expect(letters[0]!.words).not.toContain("pr.attach")
  })

  test("a Tendy of a role the last release did not have, and with no record, hears nothing", async () => {
    const { letters, heard } = noticing(releasedOf("0.0.8", [{ role: RoleId.spelled("reader"), guidance: LAUNCHED }]))
    await heard(TENDY, BUILDER, withTool("Changed."), { kind: "continued" })
    expect(letters).toHaveLength(0)
  })

  test("a Tendy whose role changed is told so by the change itself, so it hears nothing more, and the next change is measured from its new role", async () => {
    const { letters, heard } = noticing()
    await heard(TENDY, BUILDER, LAUNCHED, { kind: "fresh" })
    const fixer = RoleId.spelled("fixer")
    await heard(TENDY, fixer, withTool("The Fixer's mail."), { kind: "continued" })
    await heard(TENDY, fixer, withTool("The Fixer's mail, changed."), { kind: "continued" })
    expect(letters).toHaveLength(1)
    expect(letters[0]!.words).toContain("> The Fixer's mail, changed.")
  })

  test("the guidance of the last release that ships with Tend reads", () => {
    expect(releasedRead(shipped).release).toBe("0.0.8")
  })
})
