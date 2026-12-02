import { describe, expect, test } from "bun:test"

import { GITHUB, githubRepositoryOf, parseRemote } from "./index"

describe("a remote", () => {
  test("is refused when git would misread it", () => {
    const refused = ["", "-uupload-pack=touch /tmp/x", "ssh://git.example/my hours.git", "git.example:hours\n", "git.example:\u0007hours", "tab\there"]
    expect(refused.map((text) => parseRemote(text))).toEqual(refused.map((text) => ({ kind: "refused", name: "remote", text })))
  })

  test("is taken as written when it is a URL, a host:path or a local path", () => {
    const taken = ["ssh://git.example/hours.git", "git.example:team/hours.git", "/srv/git/hours.git"]
    expect<unknown[]>(taken.map((text) => parseRemote(text))).toEqual(taken)
  })
})

describe("a GitHub repository's address", () => {
  test("is named by https, by https with a user and no password, by git@ over ssh, and by ssh://git@, with or without .git; a user is dropped from the address kept", () => {
    const named = ["https://github.com/o/shed.git", "https://github.com/o/shed", "https://github.com/o/shed/", "https://moss@github.com/o/shed.git", "git@github.com:o/shed.git", "ssh://git@github.com/o/shed.git", "ssh://git@github.com/o/shed"]
    expect(named.map((address) => githubRepositoryOf(GITHUB, address))).toEqual([
      { owner: "o", name: "shed", by: "web", address: "https://github.com/o/shed.git" },
      { owner: "o", name: "shed", by: "web", address: "https://github.com/o/shed" },
      { owner: "o", name: "shed", by: "web", address: "https://github.com/o/shed/" },
      { owner: "o", name: "shed", by: "web", address: "https://github.com/o/shed.git" },
      { owner: "o", name: "shed", by: "ssh", address: "git@github.com:o/shed.git" },
      { owner: "o", name: "shed", by: "ssh", address: "ssh://git@github.com/o/shed.git" },
      { owner: "o", name: "shed", by: "ssh", address: "ssh://git@github.com/o/shed" },
    ])
  })

  test("is none for an address Tend would not sign in to or push to as GitHub: plain http, git://, another ssh user, a sign-in in the address, a lookalike host, a deeper path, a folder", () => {
    const unnamed = [
      "http://github.com/o/shed.git",
      "git://github.com/o/shed.git",
      "ssh://moss@github.com/o/shed.git",
      "ssh://github.com/o/shed.git",
      "moss@github.com:o/shed.git",
      "https://fern:hidden@github.com/o/shed.git",
      "https://github.com.example.invalid/o/shed.git",
      "https://example.invalid/github.com/o/shed.git",
      "https://github.com/o/shed/tree/main",
      "/work/shed",
    ]
    expect(unnamed.map((address) => githubRepositoryOf(GITHUB, address))).toEqual(unnamed.map(() => null))
  })
})
