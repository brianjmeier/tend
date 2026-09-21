import { expect, test } from "bun:test"

import { createWorkflowProfile } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"

test("Workers' required settings answer with their defaults: no machine means local, and the first repository is the default", () => {
  const settings = workersSettingsOf({ login: "me", repositories: ["me/app"] })
  expect(settings.machine).toBe("local")
  expect(settings.repositories).toEqual(["me/app"])
  expect(createWorkflowProfile(settings).repositories.default).toBe("app")
})

test("a local station declares zellij and pi; a named host declares ssh to it", () => {
  const local = createWorkflowProfile(workersSettingsOf({ login: "me", repositories: ["me/app"] }))
  expect(local.execution.machine()).toMatchObject({ transport: "local" })
  expect(local.execution.machine().agent?.id).toBe("pi")
  const box = createWorkflowProfile(workersSettingsOf({ machine: "box", login: "me", repositories: ["me/app"] }))
  expect(box.execution.machine()).toMatchObject({ transport: "ssh", host: "box" })
})
