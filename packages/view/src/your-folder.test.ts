import { describe, expect, test } from "bun:test"

import { RoleId, ToolkitId, type YourFolder } from "../../protocol/src/index"
import { yourFolderView } from "./your-folder"

const FOLDER = "/Users/you/tend-code"

const read = (folder: YourFolder) => yourFolderView({ kind: "read", folder })

const roles = (...ids: string[]) => ids.map((id) => RoleId.spelled(id))

const toolkits = (...ids: string[]) => ids.map((id) => ToolkitId.spelled(id))

describe("your folder, as the settings page says it", () => {
  test("before the machine answers, the page says it is asking; a refused reading is said in the machine's words", () => {
    expect([yourFolderView({ kind: "reading" }), yourFolderView({ kind: "refused", why: "this read waits for the link to devbox" })]).toEqual([
      { tone: "working", words: "Asking what came from your folder.", lines: [] },
      { tone: "refused", words: "this read waits for the link to devbox", lines: [] },
    ])
  })

  test("with no folder named, it says what naming one does; while the machine loads it, it says so with the folder", () => {
    expect([read({ kind: "unnamed" }), read({ kind: "loading", folder: FOLDER })]).toEqual([
      { tone: "quiet", words: "Name a folder that holds toolkits/, roles/ or both, and its toolkits and roles load beside Tend's own.", lines: [] },
      { tone: "working", words: `Loading ${FOLDER}.`, lines: [] },
    ])
  })

  test("loaded, it names the roles and toolkits that came from it, none when one kind is missing; loaded with nothing in it, it says so", () => {
    expect([read({ kind: "current", folder: FOLDER, roles: roles("greeter", "lighter"), toolkits: [] }), read({ kind: "current", folder: FOLDER, roles: [], toolkits: [] })]).toEqual([
      {
        tone: "quiet",
        words: "Loaded beside Tend's own.",
        lines: [
          { label: "Roles from your folder", names: "greeter, lighter" },
          { label: "Toolkits from your folder", names: "none" },
        ],
      },
      { tone: "quiet", words: "Loaded, and it holds no toolkit or role yet.", lines: [] },
    ])
  })

  test("refused, it says the daemon's words whole, what still runs from it when anything does, and what runs from Tend's own folder", () => {
    const why = `${FOLDER}/roles/older.ts: the role older has no listens, which every role in this Tend has`
    const shipped = { roles: roles("builder", "gardener"), toolkits: toolkits("github", "pr") }
    expect([read({ kind: "refused", folder: FOLDER, why, roles: roles("lighter"), toolkits: toolkits("lamp"), shipped }), read({ kind: "refused", folder: FOLDER, why, roles: [], toolkits: [], shipped })]).toEqual([
      {
        tone: "refused",
        words: why,
        lines: [
          { label: "Roles still running from your folder", names: "lighter" },
          { label: "Toolkits still running from your folder", names: "lamp" },
          { label: "Tend's own roles", names: "builder, gardener" },
          { label: "Tend's own toolkits", names: "github, pr" },
        ],
      },
      {
        tone: "refused",
        words: why,
        lines: [
          { label: "Tend's own roles", names: "builder, gardener" },
          { label: "Tend's own toolkits", names: "github, pr" },
        ],
      },
    ])
  })
})
