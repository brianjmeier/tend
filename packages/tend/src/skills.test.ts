import { describe, expect, test } from "bun:test"
import { combinedSkillNames, validSkill, validSkillManifest, validSkillNames } from "./skills"

describe("skills", () => {
  test("refuses a description made only of whitespace", () => {
    expect(() => validSkill("notes", "---\nname: notes\ndescription:   \t  \n---\nText\n")).toThrow(/needs a description/)
    expect(validSkill("notes", "---\nname: notes\ndescription: Read before working.  \n---\nText\n")).toContain("Text")
  })

  test("refuses duplicate name or description keys rather than choosing one", () => {
    expect(() => validSkill("notes", "---\nname: notes\nname: notes\ndescription: Read first.\n---\nText\n")).toThrow(/names itself differently/)
    expect(() => validSkill("notes", "---\nname: notes\ndescription: Read first.\ndescription: \n---\nText\n")).toThrow(/needs a description/)
    expect(() => validSkill("notes", "---\nname: notes\ndescription: \ndescription: Read first.\n---\nText\n")).toThrow(/needs a description/)
  })

  test("refuses unsafe, repeated and excessive legacy names", () => {
    for (const names of [["../escape"], [""], ["two/parts"], ["Bad"], ["ok", "ok"], Array.from({ length: 33 }, (_, at) => `skill-${at}`)]) {
      expect(() => validSkillNames(names)).toThrow()
    }
    expect(validSkillNames(["notes"])).toEqual(["notes"])
  })

  test("refuses unsafe names and malformed digest manifests", () => {
    const digest = "a".repeat(64)
    for (const manifest of [{ "../escape": digest }, { "": digest }, { "two/parts": digest }, { notes: "abc" }, { notes: "A".repeat(64) }, Object.fromEntries(Array.from({ length: 33 }, (_, at) => [`skill-${at}`, digest]))]) {
      expect(() => validSkillManifest(manifest)).toThrow()
    }
    expect(validSkillManifest({ notes: digest })).toEqual({ notes: digest })
    expect(validSkillManifest({})).toEqual({})
  })

  test("the program and conversation share one 32-skill budget and distinct names", () => {
    const digest = "b".repeat(64)
    const program = Object.fromEntries(Array.from({ length: 32 }, (_, at) => [`own-${at}`, digest]))
    expect(() => combinedSkillNames(program, { added: digest })).toThrow(/at most 32/)
    expect(() => combinedSkillNames(["same"], { same: digest })).toThrow(/own names/)
    expect(combinedSkillNames({ own: digest }, ["added"])).toEqual(["own", "added"])
  })
})
