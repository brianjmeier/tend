import { describe, expect, test } from "bun:test"

import { defineRole, type Tend } from "tend"
import { garden } from "tend/testing"
import { FAKE_START } from "../../world/src/fake"
import { FETCH_CUT_MS, FETCHED_KEPT_MS, NO_REPOSITORY_TO_FETCH } from "./fetched"

const SHED = "https://github.com/o/shed.git"
const FETCH = ["fetch", "--quiet", "--", SHED]

const KEEPER = defineRole({ id: "keeper", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const output = (code: number, stderr: string) => ({ exit: { kind: "code", code } as const, stdout: new Uint8Array(), stderr: new TextEncoder().encode(stderr) })

const planted = (repository: string | null) => {
  const g = garden({ toolkits: [], roles: [KEEPER] })
  if (repository !== null) g.choose("repository", repository)
  const fern: Tend = g.wear("keeper")
  const fetches = () => g.world.processes.ran().filter((one) => one.program === "git" && one.args[0] === "fetch").length
  return { g, fern, fetches }
}

describe("a garden's repository fetched at a caller's ask, in the daemon's own queue", () => {
  test("a garden with no repository is refused, and nothing is run", async () => {
    const { fern, fetches } = planted(null)
    expect(await fern.fetched()).toEqual({ kind: "refused", why: NO_REPOSITORY_TO_FETCH })
    expect(fetches()).toBe(0)
  })

  test("a fetch that works answers fetched with the clock's time; one that fails answers not fetched with git's words and the last good time", async () => {
    const { g, fern } = planted(SHED)
    g.world.processes.scriptArgs("git", FETCH, { kind: "ends", output: output(0, "") })
    expect(await fern.fetched()).toEqual({ kind: "fetched", at: FAKE_START })
    await g.advance(FETCHED_KEPT_MS)
    g.world.processes.scriptArgs("git", FETCH, { kind: "ends", output: output(128, "fatal: could not read from remote repository") })
    expect(await fern.fetched()).toEqual({ kind: "not fetched", why: "fatal: could not read from remote repository", last: FAKE_START })
  })

  test("a first fetch that fails says there was no good one before", async () => {
    const { g, fern } = planted(SHED)
    g.world.processes.scriptArgs("git", FETCH, { kind: "ends", output: output(128, "fatal: unable to access") })
    expect(await fern.fetched()).toEqual({ kind: "not fetched", why: "fatal: unable to access", last: null })
  })

  test("an ask within a minute of the last fetch is answered from what is kept, with no new fetch, and a later one fetches again", async () => {
    const { g, fern, fetches } = planted(SHED)
    g.world.processes.scriptArgs("git", FETCH, { kind: "ends", output: output(0, "") })
    await fern.fetched()
    await g.advance(FETCHED_KEPT_MS - 1)
    expect(await fern.fetched()).toEqual({ kind: "fetched", at: FAKE_START })
    expect(fetches()).toBe(1)
    await g.advance(1)
    expect(await fern.fetched()).toEqual({ kind: "fetched", at: FAKE_START + FETCHED_KEPT_MS })
    expect(fetches()).toBe(2)
  })

  test("a failed fetch is not tried again within a minute either", async () => {
    const { g, fern, fetches } = planted(SHED)
    g.world.processes.scriptArgs("git", FETCH, { kind: "ends", output: output(128, "fatal: unable to access") })
    await fern.fetched()
    await g.advance(FETCHED_KEPT_MS - 1)
    expect(await fern.fetched()).toEqual({ kind: "not fetched", why: "fatal: unable to access", last: null })
    expect(fetches()).toBe(1)
  })

  test("two asks at once share one fetch", async () => {
    const { g, fern, fetches } = planted(SHED)
    g.world.processes.scriptArgs("git", FETCH, { kind: "runs" })
    const first = fern.fetched()
    const second = g.wear("keeper").fetched()
    g.world.processes.scriptArgs("git", FETCH, { kind: "ends", output: output(0, "") })
    expect(await Promise.all([first, second])).toEqual([
      { kind: "fetched", at: FAKE_START },
      { kind: "fetched", at: FAKE_START },
    ])
    expect(fetches()).toBe(1)
  })

  test("a fetch that hangs is cut by the clock and reads as not fetched, keeping the last good time", async () => {
    const { g, fern } = planted(SHED)
    g.world.processes.scriptArgs("git", FETCH, { kind: "ends", output: output(0, "") })
    await fern.fetched()
    await g.advance(FETCHED_KEPT_MS)
    g.world.processes.scriptArgs("git", FETCH, { kind: "runs" })
    const hanging = fern.fetched()
    await g.advance(FETCH_CUT_MS)
    expect(await hanging).toEqual({ kind: "not fetched", why: `the fetch did not end within ${FETCH_CUT_MS / 1000} s, so it was stopped`, last: FAKE_START })
  })
})
