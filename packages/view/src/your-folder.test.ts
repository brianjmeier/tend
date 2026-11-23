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
      { tone: "working", words: "Asking about your folder.", lines: [] },
      { tone: "refused", words: "this read waits for the link to devbox", lines: [] },
    ])
  })

  test("with no folder named it says nothing, the field's own label says what naming one does; while the machine loads it, it says so with the folder", () => {
    expect([read({ kind: "unnamed", from: "here" }), read({ kind: "loading", from: "here", folder: FOLDER })]).toEqual([
      { tone: "quiet", words: null, lines: [] },
      { tone: "working", words: `Loading ${FOLDER}.`, lines: [] },
    ])
  })

  test("loaded, it names the roles and toolkits that came from it, none when one kind is missing; loaded with nothing in it, it says so", () => {
    expect([read({ kind: "current", from: "here", folder: FOLDER, roles: roles("greeter", "lighter"), toolkits: [] }), read({ kind: "current", from: "here", folder: FOLDER, roles: [], toolkits: [] })]).toEqual([
      {
        tone: "quiet",
        words: "Loaded.",
        lines: [
          { label: "Roles from your folder", names: "greeter, lighter" },
          { label: "Toolkits from your folder", names: "none" },
        ],
      },
      { tone: "quiet", words: "Loaded, and it holds no toolkit or role yet.", lines: [] },
    ])
  })

  test("refused, it says the daemon's words whole, what still runs from it when anything does, and how much of Tend's own runs on", () => {
    const why = `${FOLDER}/roles/older.ts: role "older": listens must be a list`
    const shipped = { roles: roles("builder"), toolkits: toolkits("github", "pr") }
    expect([read({ kind: "refused", from: "here", folder: FOLDER, why, roles: roles("lighter"), toolkits: toolkits("lamp"), shipped }), read({ kind: "refused", from: "here", folder: FOLDER, why, roles: [], toolkits: [], shipped })]).toEqual([
      {
        tone: "refused",
        words: `Refused: ${why}`,
        lines: [
          { label: "Roles still running from your folder", names: "lighter" },
          { label: "Toolkits still running from your folder", names: "lamp" },
          { label: "Still running of Tend's own", names: "1 role and 2 toolkits" },
        ],
      },
      {
        tone: "refused",
        words: `Refused: ${why}`,
        lines: [{ label: "Still running of Tend's own", names: "1 role and 2 toolkits" }],
      },
    ])
  })

  test("handed from the machine you sit at, it names the path chosen there above what came from it, and says when nothing is handed", () => {
    const why = `${FOLDER}/roles/older.ts: role "older": listens must be a list`
    const shipped = { roles: roles("builder"), toolkits: [] }
    const handed = { label: "Handed from the machine you sit at", names: FOLDER }
    expect([
      read({ kind: "unnamed", from: "handed" }),
      read({ kind: "loading", from: "handed", folder: FOLDER }),
      read({ kind: "current", from: "handed", folder: FOLDER, roles: roles("lighter"), toolkits: [] }),
      read({ kind: "current", from: "handed", folder: FOLDER, roles: [], toolkits: [] }),
      read({ kind: "refused", from: "handed", folder: FOLDER, why, roles: [], toolkits: [], shipped }),
    ]).toEqual([
      { tone: "quiet", words: "Nothing is handed from the machine you sit at.", lines: [] },
      { tone: "working", words: "Loading.", lines: [handed] },
      { tone: "quiet", words: "Loaded.", lines: [handed, { label: "Roles from your folder", names: "lighter" }, { label: "Toolkits from your folder", names: "none" }] },
      { tone: "quiet", words: "Loaded, and it holds no toolkit or role yet.", lines: [handed] },
      { tone: "refused", words: `Refused: ${why}`, lines: [handed, { label: "Still running of Tend's own", names: "1 role and 0 toolkits" }] },
    ])
  })
})
