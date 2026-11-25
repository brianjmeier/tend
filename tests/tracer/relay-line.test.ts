import { afterAll, beforeAll, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, resolve } from "node:path"

import { codeFilesIn } from "../../apps/pack/src/index"
import { relayLine } from "../../apps/daemon/src/phone/index"
import { realWorld } from "../../packages/world/src/real"
import { relayRun, freePort, type RelayRun } from "./relay-run"

const REPO = resolve(import.meta.dir, "../..")

let root = ""
let run: RelayRun
let port = 0

beforeAll(async () => {
  root = await realpath(await mkdtemp(`${tmpdir()}/tend relay's line-`))
  const code = await codeFilesIn(realWorld().files, REPO)
  if (code.kind === "refused") throw new Error(code.why)
  for (const path of code.paths) {
    await mkdir(dirname(`${root}/code/${path}`), { recursive: true })
    await cp(`${REPO}/${path}`, `${root}/code/${path}`)
  }
  port = freePort()
  run = await relayRun(relayLine(process.execPath, `${root}/code`, port), port, root)
}, 60_000)

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

test("the line the daemon answers, run through the shell with only /usr/bin and /bin on the PATH, starts the relay the code folder carries: it says it listens, answers its health, and stops on SIGTERM", () => {
  expect([run.said, run.health, run.exit, run.after, run.errors]).toEqual([`tend relay: listening on http://127.0.0.1:${port}`, '{"relay":"tend","routes":0}', 0, "no answer", ""])
})
