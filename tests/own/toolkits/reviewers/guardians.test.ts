import { describe, expect, test } from "bun:test"

import { guardianOf, type Known, type Pick, type Pull, type Seen } from "./guardians"
import { awayWords, NO_SHARED_PATHS, notTakingWords, noWorktreeWords } from "./words"

const PULL: Pull = { watcher: "t-watch", machine: "mac", repository: { owner: "o", repo: "r" }, branch: "kim/kettle", paths: ["apps/daemon/src/link/retry.ts", "apps/daemon/src/link/index.ts", "bun.lock"] }

type Place = { readonly distance: number; readonly machine: string; readonly remote: string; readonly branch: string }

const HERE: Place = { distance: 2, machine: "mac", remote: "https://github.com/o/r.git", branch: "own/work" }

const working = (tendy: string, paths: readonly string[], place: Place): Seen => ({
  tendy,
  name: tendy.slice(2, 3).toUpperCase() + tendy.slice(3),
  distance: place.distance,
  machine: place.machine,
  work: { kind: "worktree", remote: place.remote, branch: place.branch, paths, cut: false },
})

const known = (seen: readonly Seen[], kept: Known["kept"]): Known => ({ seen, taking: seen.map((one) => one.tendy), kept })

const picked = (pick: Pick): string => (pick.kind === "guardian" ? pick.name : `none: ${pick.why}`)

describe("the guardian of a pull request, picked by code from who changes what", () => {
  test("the Tendy that changes most of the same files guards it, and the reason names them", () => {
    const pick = guardianOf(PULL, known([working("t-fern", ["apps/daemon/src/link/retry.ts", "apps/daemon/src/link/index.ts"], HERE), working("t-sage", ["apps/daemon/src/link/retry.ts"], HERE)], {}))
    expect(pick).toEqual({ kind: "guardian", tendy: "t-fern", name: "Fern", reason: "2 files it changes: apps/daemon/src/link/retry.ts, apps/daemon/src/link/index.ts" })
  })

  test.each([
    ["more shared files beat more shared folders", [working("t-fern", ["apps/daemon/src/link/retry.ts"], HERE), working("t-sage", ["apps/daemon/src/link/other.ts", "apps/daemon/src/a/b.ts"], HERE)], {}, "Fern"],
    ["with files equal, more shared folders two levels deep win", [working("t-fern", ["apps/daemon/x.ts"], HERE), working("t-sage", ["apps/daemon/src/link/other.ts"], HERE)], {}, "Sage"],
    ["with files and folders equal, more memories of its garden win", [working("t-fern", ["apps/daemon/src/link/retry.ts"], HERE), working("t-sage", ["apps/daemon/src/link/retry.ts"], HERE)], { "t-sage": 2 }, "Sage"],
    ["with all else equal, the nearest the watcher wins", [working("t-fern", ["apps/daemon/src/link/retry.ts"], { ...HERE, distance: 3 }), working("t-sage", ["apps/daemon/src/link/retry.ts"], { ...HERE, distance: 1 })], {}, "Sage"],
  ] as const)("%s", (_, seen, kept, name) => {
    expect(picked(guardianOf(PULL, known(seen, kept)))).toBe(name)
  })

  test("a shared folder alone is enough, and is named in the reason; a top-level folder is not", () => {
    expect(guardianOf(PULL, known([working("t-fern", ["apps/daemon/src/link/other.ts"], HERE)], {}))).toEqual({ kind: "guardian", tendy: "t-fern", name: "Fern", reason: "3 folders it changes in: apps/daemon, apps/daemon/src, apps/daemon/src/link" })
    expect(picked(guardianOf(PULL, known([working("t-fern", ["apps/app/x.ts"], HERE)], {})))).toBe(`none: ${NO_SHARED_PATHS}`)
  })

  test("a path more than half the candidates change, when three or more do, is left out of the comparison; two that change one file both stay in", () => {
    const seen = [working("t-fern", ["bun.lock"], HERE), working("t-sage", ["bun.lock", "apps/daemon/x.ts"], HERE), working("t-moss", ["bun.lock"], HERE)]
    expect(picked(guardianOf(PULL, known(seen, {})))).toBe("Sage")
    expect(picked(guardianOf({ ...PULL, paths: ["bun.lock"] }, known(seen, {})))).toBe(`none: ${NO_SHARED_PATHS}`)
    expect(picked(guardianOf({ ...PULL, paths: ["bun.lock"] }, known([working("t-fern", ["bun.lock"], HERE)], {})))).toBe("Fern")
  })

  test("memories of its garden are named in the reason", () => {
    const pick = guardianOf(PULL, known([working("t-fern", ["bun.lock"], HERE)], { "t-fern": 3 }))
    expect(pick.kind === "guardian" ? pick.reason : pick.why).toBe("1 file it changes: bun.lock; 3 memories of its garden about them")
  })

  test("more than three files are named three and an ellipsis", () => {
    const paths = ["a/b/1.ts", "a/b/2.ts", "a/b/3.ts", "a/b/4.ts"]
    const pick = guardianOf({ ...PULL, paths }, known([working("t-fern", paths, HERE)], {}))
    expect(pick.kind === "guardian" ? pick.reason : pick.why).toBe("4 files it changes: a/b/1.ts, a/b/2.ts, a/b/3.ts, …")
  })
})

describe("who never guards", () => {
  test.each([
    ["the watcher itself", working("t-watch", ["bun.lock"], HERE)],
    ["a Tendy on the pull request's own branch, its author", working("t-fern", ["bun.lock"], { ...HERE, branch: "kim/kettle" })],
    ["a worktree of another repository", working("t-fern", ["bun.lock"], { ...HERE, remote: "git@github.com:o/elsewhere.git" })],
    ["a Tendy with no worktree", { tendy: "t-fern", name: "Fern", distance: 1, machine: "mac", work: { kind: "none" } } as Seen],
    ["a worktree git could not read", { tendy: "t-fern", name: "Fern", distance: 1, machine: "mac", work: { kind: "unread", why: "git failed" } } as Seen],
  ] as const)("%s", (_, one) => {
    expect(picked(guardianOf(PULL, known([one], {})))).toBe(`none: ${noWorktreeWords("o/r")}`)
  })

  test("a remote spelled with ssh or another case names the same repository", () => {
    expect(picked(guardianOf(PULL, known([working("t-fern", ["bun.lock"], { ...HERE, remote: "git@github.com:O/R.git" })], {})))).toBe("Fern")
  })

  test("a Tendy on another machine is left out, and the reason says so", () => {
    expect(picked(guardianOf(PULL, known([working("t-fern", ["bun.lock"], { ...HERE, machine: "devbox" })], {})))).toBe(`none: ${awayWords("Fern", "devbox")}`)
  })

  test("a Tendy whose take has not run lately is left out, and the reason says so", () => {
    expect(picked(guardianOf(PULL, { seen: [working("t-fern", ["bun.lock"], HERE)], taking: [], kept: {} }))).toBe(`none: ${notTakingWords("Fern")}`)
  })

  test("a left-out Tendy does not hide a candidate that shares less", () => {
    const seen = [working("t-fern", ["apps/daemon/src/link/retry.ts", "apps/daemon/src/link/index.ts"], { ...HERE, machine: "devbox" }), working("t-sage", ["apps/daemon/src/link/retry.ts"], HERE)]
    expect(picked(guardianOf(PULL, known(seen, {})))).toBe("Sage")
  })
})

describe("the pick, as properties", () => {
  const PATHS = ["a/b/c.ts", "a/b/d.ts", "a/e.ts", "f/g/h.ts", "f/g/i/j.ts", "k.ts"]
  const seeded = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const cases = Array.from({ length: 200 }, (_, at) => {
    const random = seeded(at + 1)
    const some = () => PATHS.filter(() => random() < 0.4)
    const seen = Array.from({ length: 1 + Math.floor(random() * 4) }, (__, one) => working(`t-${"abcdefgh"[one]}x`, some(), { ...HERE, distance: 1 + Math.floor(random() * 3), machine: random() < 0.8 ? "mac" : "devbox" }))
    return { pull: { ...PULL, paths: some() }, known: { seen, taking: seen.filter(() => random() < 0.8).map((one) => one.tendy), kept: {} } }
  })

  test("a guardian is always on this machine, taking, not the watcher, and shares a file or a folder two levels deep with the pull request", () => {
    const wrong = cases.flatMap(({ pull, known: given }) => {
      const pick = guardianOf(pull, given)
      if (pick.kind === "none") return []
      const one = given.seen.find((seen) => seen.tendy === pick.tendy)!
      const theirs = one.work.kind === "worktree" ? one.work.paths : []
      const folders = (paths: readonly string[]) => paths.flatMap((path) => path.split("/").slice(0, -1).flatMap((_, at, parts) => (at >= 1 ? [parts.slice(0, at + 1).join("/")] : [])))
      const shares = theirs.some((path) => pull.paths.includes(path)) || folders(theirs).some((folder) => folders(pull.paths).includes(folder))
      return one.machine === "mac" && given.taking.includes(one.tendy) && one.tendy !== pull.watcher && shares ? [] : [pick]
    })
    expect(wrong).toEqual([])
  })

  test("the pick does not depend on the order Tendies are listed in", () => {
    const moved = cases.filter(({ pull, known: given }) => picked(guardianOf(pull, given)) !== picked(guardianOf(pull, { ...given, seen: [...given.seen].reverse() })))
    expect(moved).toEqual([])
  })

  test("with nobody sharing a path, there is no guardian", () => {
    const lonely = cases.filter(({ pull, known: given }) => guardianOf({ ...pull, paths: ["z/y/x.ts"] }, given).kind !== "none")
    expect(lonely).toEqual([])
  })
})
