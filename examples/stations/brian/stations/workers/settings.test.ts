import { stationIoFixture } from "../../testing/station-io";
import { expect, test } from "bun:test"

import { createWorkersStation } from "./station"
import { admissionOf } from "./lib/delegation-admission"
import { admissionPolicyOf } from "./lib/profile-workers"
import { createWorkersProfile } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"

test("Workers' settings answer with their defaults: no machine means local, and the first repository is the default", () => {
  const settings = workersSettingsOf({ login: "me", repositories: ["me/app"] })
  expect(settings.machine).toBe("local")
  expect(settings.repositories).toEqual(["me/app"])
  expect(createWorkersProfile(settings, stationIoFixture().io).repositories.default).toBe("app")
})

test("several managed repositories require a choice even though the profile names its first for display", () => {
  const profile = createWorkersProfile(workersSettingsOf({ repositories: ["me/app", "me/other"] }), stationIoFixture().io)
  expect(profile.repositories.default).toBe("app")
  const admission = admissionOf(admissionPolicyOf(profile))
  expect(() => admission.assertAllowedRepository({ mode: "isolated" })).toThrow("Choose a repository")
  expect(() => admission.assertAllowedRepository({ mode: "isolated", repository: "other" })).not.toThrow()
})

test("a local station declares zellij and pi; a named host declares ssh to it", () => {
  const local = createWorkersProfile(workersSettingsOf({ login: "me", repositories: ["me/app"] }), stationIoFixture().io)
  expect(local.execution.machine()).toMatchObject({ transport: "local" })
  expect(local.execution.machine().agent?.id).toBe("pi")
  const box = createWorkersProfile(workersSettingsOf({ machine: "box", login: "me", repositories: ["me/app"] }), stationIoFixture().io)
  expect(box.execution.machine()).toMatchObject({ transport: "ssh", host: "box" })
})

test("the providers are switches: a Workers with nothing configured has every one off", () => {
  const profile = createWorkersProfile(workersSettingsOf({}), stationIoFixture().io)
  expect(profile.providers).toEqual({ gcloudAuth: false, tunnels: false, pantry: false })
})

test("a Workers with nothing configured stands at import on this machine and refuses a delegation that resolves no repository", () => {
  const settings = workersSettingsOf({})
  expect(settings.machine).toBe("local")
  expect(settings.repositories).toEqual([])
  const profile = createWorkersProfile(settings, stationIoFixture().io)
  expect(profile.repositories.default).toBeUndefined()
  expect(profile.execution.machine()).toMatchObject({ transport: "local" })
  expect(profile.execution.machine().agent?.id).toBe("pi")
  expect(() => createWorkersStation(profile, { clock: { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} }, fetch: (async () => { throw new Error("no HTTP here") }) as unknown as typeof fetch, environment: { XDG_STATE_HOME: "/nonexistent/tend-test-state" } })).not.toThrow()
  const admission = admissionOf(admissionPolicyOf(profile))
  expect(() => admission.assertAllowedRepository({ mode: "isolated" })).toThrow(
    "No repository is configured for Workers — add one in Settings › Stations or in workers/settings.json.",
  )
})
