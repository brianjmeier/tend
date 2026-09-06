import { expect, test } from "bun:test"
import { pi } from "./agents"

test("Pi selects default, replacement or no pairing guidance while keeping its capability reference", () => {
  const custom = "---\nname: my-pairing\ndescription: My pairing preferences.\n---\nAsk before drawing.\n"
  const ordinary = pi()
  const replacement = pi({ guidance: { source: custom } })
  const none = pi({ guidance: false })
  expect(Object.keys(ordinary.files!)).toEqual(["tend-board.md", "tend-pairing.md"])
  expect(replacement.files?.["tend-pairing.md"]).toBe(custom)
  expect(Object.keys(none.files!)).toEqual(["tend-board.md"])
  const paths = { "tend-board.md": "/private/reference.md", "tend-pairing.md": "/private/custom.md" }
  expect(replacement.command({ sessionFile: "/session", files: paths }).args).toContain("/private/custom.md")
  expect(pi({ executable: "/absolute/pi", guidance: false }).command({ sessionFile: "/session", files: paths }).args).not.toContain("/private/custom.md")
  expect(ordinary.command({ sessionFile: "/session" }).args).toEqual(["--mode", "rpc", "--session", "/session"])
  expect(() => replacement.command({ sessionFile: "/session" })).toThrow("prepared")
  expect(() => pi({ guidance: { source: "missing skill metadata" } })).toThrow("name")
  expect(() => pi({ guidance: { source: "---\nother: value\n---\nname: fake\ndescription: This is body text." } })).toThrow("frontmatter")
  expect(() => pi({ guidance: { source: custom.replace("my-pairing", "tend-board") } })).toThrow("tend-board")
})
