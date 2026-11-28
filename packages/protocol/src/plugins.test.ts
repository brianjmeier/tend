import { describe, expect, test } from "bun:test"

import { lockOf, manifestOf } from "./plugins"

const MANIFEST = { name: "Reviewers", version: "1.2.0", writtenFor: 1, toolkits: ["reviewers"], roles: ["pull-reviewer"] }

const COMMIT = "0123456789abcdef0123456789abcdef01234567"

const HASH = "ab".repeat(32)

const FROM_GIT = { name: "Reviewers", version: "1.2.0", source: { kind: "git", address: "https://example.com/someone/garden-tools.git", revision: COMMIT, folder: "plugins/reviewers" }, toolkits: ["reviewers"], roles: ["pull-reviewer"], files: ["toolkits/reviewers/index.ts", "roles/pull-reviewer.ts"], sha256: HASH }

const FROM_FOLDER = { name: "Lamps", version: "0.1.0", source: { kind: "folder", path: "/Users/someone/lamps" }, toolkits: ["lamp"], roles: [], files: ["toolkits/lamp.ts"], sha256: HASH }

const text = (value: unknown): string => JSON.stringify(value)

const why = (read: { readonly kind: string; readonly why?: string }): string => (read.kind === "refused" ? read.why! : "decoded")

describe("a plugin's plugin.json", () => {
  test("decodes its name, version, the interface number it is written for and the ids it holds", () => {
    expect(manifestOf(text(MANIFEST))).toEqual({ kind: "decoded", value: MANIFEST } as never)
  })

  test("a malformed one is refused in words saying what is wrong", () => {
    const { writtenFor: _, ...unnumbered } = MANIFEST
    expect([
      why(manifestOf("{ name: Reviewers")).split(":")[0],
      why(manifestOf(text(unnumbered))),
      why(manifestOf(text({ ...MANIFEST, writtenFor: 0 }))),
      why(manifestOf(text({ ...MANIFEST, toolkits: [], roles: [] }))),
      why(manifestOf(text({ ...MANIFEST, toolkits: ["reviewers", "reviewers"] }))),
      why(manifestOf(text({ ...MANIFEST, version: "" }))),
    ]).toEqual([
      "plugin.json is not JSON",
      'plugin.json is missing "writtenFor"',
      "plugin.json.writtenFor: must be the version of Tend's toolkit interface the plugin is written for, a whole number from 1",
      "plugin.json holds no toolkit and no role: name the ids it brings under toolkits and roles",
      "plugin.json names reviewers twice",
      "plugin.json.version must be a non-empty string",
    ])
  })
})

describe("your folder's plugins.lock", () => {
  test("decodes a line for each plugin placed, from a git address at a revision or from a folder on this machine", () => {
    const lock = { plugins: [FROM_GIT, FROM_FOLDER] }
    expect([lockOf(text(lock)), lockOf(text({ plugins: [] }))]).toEqual([
      { kind: "decoded", value: lock },
      { kind: "decoded", value: { plugins: [] } },
    ] as never)
  })

  test("a malformed one is refused in words saying what is wrong", () => {
    const line = (changed: Readonly<Record<string, unknown>>) => text({ plugins: [{ ...FROM_GIT, ...changed }] })
    expect([
      why(lockOf("plugins = []")).split(":")[0],
      why(lockOf(line({ source: { kind: "archive", path: "/tmp/reviewers.tgz" } }))),
      why(lockOf(line({ source: { ...FROM_GIT.source, revision: "main" } }))),
      why(lockOf(line({ source: { ...FROM_GIT.source, folder: "../elsewhere" } }))),
      why(lockOf(line({ files: ["toolkits/reviewers/index.ts", "../.ssh/config"] }))),
      why(lockOf(line({ files: [] }))),
      why(lockOf(line({ sha256: "abc" }))),
      why(lockOf(text({ plugins: [FROM_GIT, { ...FROM_FOLDER, name: "Reviewers", files: ["toolkits/lamp.ts"] }] }))),
      why(lockOf(text({ plugins: [FROM_GIT, { ...FROM_FOLDER, files: ["roles/pull-reviewer.ts"] }] }))),
    ]).toEqual([
      "plugins.lock is not JSON",
      "plugins.lock.plugins[0].source.kind is unknown",
      "plugins.lock.plugins[0].source.revision: must be a whole commit id, 40 or 64 hexadecimal characters, not a branch or a tag",
      "plugins.lock.plugins[0].source.folder: must be a path inside the repository, as plugins/reviewers, or . for its root",
      "plugins.lock.plugins[0].files[1]: must be a path inside toolkits/ or roles/ of your folder, as toolkits/reviewers/index.ts",
      "plugins.lock.plugins[0].files: must name at least one file the plugin placed",
      "plugins.lock.plugins[0].sha256: must be a sha256, 64 hexadecimal characters",
      "plugins.lock names the plugin Reviewers twice",
      "plugins.lock places roles/pull-reviewer.ts for both Reviewers and Lamps",
    ])
  })
})
