import { expect, test } from "bun:test"
import { createTauriAskNotifierPort } from "./ask-notifier"

const recorder = (granted: boolean | null) => {
  const calls: Array<{ readonly command: string; readonly args?: Record<string, unknown> }> = []
  const invoke = async (command: string, args?: Record<string, unknown>): Promise<unknown> => {
    calls.push(args === undefined ? { command } : { command, args })
    if (command === "plugin:notification|is_permission_granted") return granted
    if (command === "plugin:notification|request_permission") return "granted"
    return null
  }
  return { calls, invoke }
}

test("a note becomes the notification plugin's notify call with its title and line", async () => {
  const { calls, invoke } = recorder(true)
  await createTauriAskNotifierPort(invoke).notify({ title: "Fixer", body: "Waiting: Which branch?" })
  expect(calls).toEqual([
    { command: "plugin:notification|is_permission_granted" },
    { command: "plugin:notification|notify", args: { options: { title: "Fixer", body: "Waiting: Which branch?" } } },
  ])
})

test("permission is asked for once, the first time, and a refusal sends nothing", async () => {
  const { calls, invoke } = recorder(null)
  const port = createTauriAskNotifierPort(invoke)
  await port.notify({ title: "Fixer", body: "Which branch?" })
  await port.notify({ title: "Reviewer", body: "Merge now?" })
  expect(calls.map((call) => call.command)).toEqual([
    "plugin:notification|is_permission_granted",
    "plugin:notification|request_permission",
    "plugin:notification|notify",
    "plugin:notification|notify",
  ])

  const refused = recorder(false)
  const quiet = createTauriAskNotifierPort(refused.invoke)
  await quiet.notify({ title: "Fixer", body: "Which branch?" })
  await quiet.notify({ title: "Fixer", body: "Which branch?" })
  expect(refused.calls.map((call) => call.command)).toEqual(["plugin:notification|is_permission_granted"])
})
