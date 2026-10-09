import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { openLabControl, requestLabControl } from "./lifecycle-control"

test("only a root-bound live control receipt can restart or stop the lab", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tend-lab-control-test-")))
  const other = realpathSync(mkdtempSync(join(tmpdir(), "tend-lab-control-other-")))
  const actions: string[] = []
  try {
    mkdirSync(join(root, "daemon"), { mode: 0o700 })
    const control = openLabControl(root, (action) => { actions.push(action) }, { newId: () => "df873e0f-e6df-4c2b-bc98-b967ea9b37fa" })
    try {
      await requestLabControl(root, "restart")
      await requestLabControl(root, "stop")
      await expect(requestLabControl(other, "stop")).rejects.toThrow()
      expect(actions).toEqual(["restart", "stop"])
    } finally { await control.close() }
    await expect(requestLabControl(root, "stop")).rejects.toThrow()
    expect(actions).toEqual(["restart", "stop"])
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(other, { recursive: true, force: true })
  }
})
