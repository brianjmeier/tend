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

test("the providers' switches are off for a Workers with nothing configured, and Ogimap is offered (ask)", () => {
  const profile = createWorkersProfile(workersSettingsOf({}), stationIoFixture().io)
  expect(profile.providers).toEqual({ gcloudAuth: false, tunnels: false, pantry: false, ogimap: "ask" })
})

test("a Workers with nothing configured stands at import on this machine and refuses a delegation that resolves no repository", () => {
  const settings = workersSettingsOf({})
  expect(settings.machine).toBe("local")
  expect(settings.repositories).toEqual([])
  const profile = createWorkersProfile(settings, stationIoFixture().io)
  expect(profile.repositories.default).toBeUndefined()
  expect(profile.execution.machine()).toMatchObject({ transport: "local" })
  expect(profile.execution.machine().agent?.id).toBe("pi")
  expect(() => createWorkersStation(profile, stationIoFixture().io)).not.toThrow()
  const admission = admissionOf(admissionPolicyOf(profile))
  expect(() => admission.assertAllowedRepository({ mode: "isolated" })).toThrow(
    "No repository is configured for Workers — add one in Settings › Stations or in workers/settings.json.",
  )
})

test("a caveman setting is read loosely, and one that names no level refuses the settings with the levels to retry with", () => {
  const profile = createWorkersProfile(workersSettingsOf({ cavemanLead: " Caveman ", cavemanSubWorker: "ultra" }), stationIoFixture().io)
  expect(Object.keys(profile.caveman.lead)).toEqual(["caveman"])
  expect(profile.caveman.worker).toEqual({})
  expect(Object.keys(profile.caveman.subWorker)).toEqual(["ultracave"])
  expect(() => workersSettingsOf({ cavemanSubWorker: "ultar" })).toThrow(
    'The setting "cavemanSubWorker" of "workers" is "ultar"; use one of off, caveman, ultra.',
  )
})

const readsOf = (actions: Readonly<Record<string, { readOnly?: true }>>): string[] =>
  Object.entries(actions).filter(([, action]) => action.readOnly === true).map(([name]) => name).sort()

test("on a Tend that hears readOnly, Workers marks its reads and only them", () => {
  const profile = createWorkersProfile(workersSettingsOf({ repositories: ["me/app"] }), stationIoFixture().io)
  expect(readsOf(createWorkersStation(profile, stationIoFixture().io).actions ?? {})).toEqual(["inspect", "keptClones", "listMonitors", "listScheduledSends", "logs", "models", "overview", "readWorkerBoards", "readWorkerTranscript"])
})

test("on a Tend that does not hear readOnly, Workers sets no readOnly at all", () => {
  const profile = createWorkersProfile(workersSettingsOf({ repositories: ["me/app"] }), stationIoFixture().io)
  expect(readsOf(createWorkersStation(profile, stationIoFixture().io, () => false, { actionFields: [] }).actions ?? {})).toEqual([])
})

test("fallback routes decode one line per route, a missing value means none, and a bad line refuses the settings naming the key", () => {
  const settings = workersSettingsOf({ fallbacks: ["litellm/fireworks/global/deepseek-v4-1-flash -> litellm/venice/us/deepseek-v4-1-flash, litellm/modal/us/deepseek-v4-1-flash"] })
  expect([...settings.fallbacks]).toEqual([["litellm/fireworks/global/deepseek-v4-1-flash", ["litellm/venice/us/deepseek-v4-1-flash", "litellm/modal/us/deepseek-v4-1-flash"]]])
  expect(createWorkersProfile(settings, stationIoFixture().io).models.fallbacks.get("litellm/fireworks/global/deepseek-v4-1-flash")).toEqual(["litellm/venice/us/deepseek-v4-1-flash", "litellm/modal/us/deepseek-v4-1-flash"])
  expect(workersSettingsOf({}).fallbacks.size).toBe(0)
  expect(() => workersSettingsOf({ fallbacks: ["litellm/fireworks/global/deepseek-v4-1-flash"] })).toThrow('The setting "fallbacks" of "workers" has "litellm/fireworks/global/deepseek-v4-1-flash"')
  expect(() => workersSettingsOf({ fallbacks: ["a/b -> c/d", "a/b -> e/f"] })).toThrow('The setting "fallbacks" of "workers"')
  expect(() => workersSettingsOf({ fallbacks: ["a/b -> not a route"] })).toThrow('The setting "fallbacks" of "workers"')
})
