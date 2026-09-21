import { expect, test } from "bun:test"

import { CHANGE_LIMIT, parseGitStatus } from "./git-status"

const NUL = "\0"
const z = (...records: string[]) => records.map((record) => record + NUL).join("")

test("branch, head and each kind of change are read from porcelain v2; the tree's letter wins over the index's", () => {
  const parsed = parseGitStatus(
    z(
      "# branch.oid d7d5fd5048960c060c9376a615471f68d6de4c56",
      "# branch.head feat/x",
      "# branch.upstream origin/feat/x",
      "# branch.ab +1 -0",
      "1 A. N... 000000 100644 100644 0000000000000000000000000000000000000000 c1b0730e0133447badcfd47fd144e254807b06e1 staged.ts",
      "1 .M N... 100644 100644 100644 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa lib/edited file.ts",
      "1 MM N... 100644 100644 100644 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb both.ts",
      "1 .D N... 100644 100644 000000 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa gone.ts",
      "2 R. N... 100644 100644 100644 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa R100 new.ts",
      "old.ts",
      "u UU N... 100644 100644 100644 100644 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb cccccccccccccccccccccccccccccccccccccccc fight.ts",
      "? notes.md",
      "! node_modules/",
    ),
  )
  expect(parsed.branch).toBe("feat/x")
  expect(parsed.head).toBe("d7d5fd5048960c060c9376a615471f68d6de4c56")
  expect(parsed.truncated).toBe(false)
  expect(parsed.changes).toEqual([
    { path: "staged.ts", kind: "added", staged: true },
    { path: "lib/edited file.ts", kind: "modified", staged: false },
    { path: "both.ts", kind: "modified", staged: true },
    { path: "gone.ts", kind: "deleted", staged: false },
    { path: "new.ts", kind: "renamed", staged: true, from: "old.ts" },
    { path: "fight.ts", kind: "conflict", staged: false },
    { path: "notes.md", kind: "untracked", staged: false },
  ])
})

test("a detached head has no branch, an unborn one no head, and the fingerprint is the output's", () => {
  const detached = parseGitStatus(z("# branch.oid abc", "# branch.head (detached)"))
  expect(detached.branch).toBeNull()
  expect(detached.head).toBe("abc")
  const unborn = parseGitStatus(z("# branch.oid (initial)", "# branch.head main"))
  expect(unborn.head).toBe("")
  expect(unborn.branch).toBe("main")
  expect(parseGitStatus("").changes).toEqual([])
  expect(parseGitStatus(z("? a")).fingerprint).toBe(parseGitStatus(z("? a")).fingerprint)
  expect(parseGitStatus(z("? a")).fingerprint).not.toBe(parseGitStatus(z("? b")).fingerprint)
})

test("past the cap the answer says truncated rather than growing", () => {
  const many = Array.from({ length: CHANGE_LIMIT + 5 }, (_, index) => `? file-${index}`)
  const parsed = parseGitStatus(z(...many))
  expect(parsed.changes.length).toBe(CHANGE_LIMIT)
  expect(parsed.truncated).toBe(true)
})
