import { expect, test } from "bun:test"
import { createAppUpdates, type AppFetch } from "./app-updates"

const appAnswering = (answer: (url: string) => Response | Error) => {
  const asked: Array<{ method: string | undefined; url: string; unix: string }> = []
  const appFetch: AppFetch = async (url, init) => {
    asked.push({ method: init.method, url, unix: init.unix })
    const answered = answer(url)
    if (answered instanceof Error) throw answered
    return answered
  }
  return { asked, app: createAppUpdates("/state/update-check.sock", appFetch) }
}

test("the daemon asks the app's update socket for its state, an install with the offer's token, and a switch", async () => {
  const snapshot = { revision: 3, phase: "staged", currentVersion: "0.0.1-alpha.137" }
  const { asked, app } = appAnswering(() => Response.json(snapshot))
  expect(await app.state()).toEqual(snapshot)
  expect(await app.install("update-7")).toEqual(snapshot)
  expect(await app.switchNow()).toEqual(snapshot)
  expect(asked).toEqual([
    { method: "GET", url: "http://tend.local/native/update-state", unix: "/state/update-check.sock" },
    { method: "POST", url: "http://tend.local/native/update-install/update-7", unix: "/state/update-check.sock" },
    { method: "POST", url: "http://tend.local/native/update-switch", unix: "/state/update-check.sock" },
  ])
})

test("no app listening answers null; the app's refusal is spoken; an app without the routes says to use the Mac app", async () => {
  expect(await appAnswering(() => new Error("ENOENT")).app.state()).toBeNull()
  await expect(appAnswering(() => new Response("This prepared update is no longer ready.", { status: 409 })).app.install("update-1")).rejects.toThrow("This prepared update is no longer ready.")
  await expect(appAnswering(() => new Response("", { status: 404 })).app.state()).rejects.toThrow("This Tend app takes no install requests; install from the Mac app.")
})
