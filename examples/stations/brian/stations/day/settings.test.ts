import { expect, test } from "bun:test"
import { join } from "node:path"

import { dayCoreSettingsOf, daySettingsOf } from "./settings"

test("Day keeps its own zone, an IANA name, and its store under the state root", () => {
  const settings = daySettingsOf({ zone: "America/Argentina/Buenos_Aires" }, { XDG_STATE_HOME: "/state" })
  expect(settings).toEqual({ zone: "America/Argentina/Buenos_Aires", hours: { from: "09:00", to: "17:00" }, wrapUp: "17:00", repository: "", nightEnds: "07:00", refinementMeeting: "sprint grooming", assistantCheckout: "", calendarProvider: "zapier", googleAccount: "", statePath: join("/state", "tend", "day", "day.json") })
})

test("the backlog refinement meeting is recognised by its title, Sprint Grooming unless set (DAY-03)", () => {
  expect(daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).refinementMeeting).toBe("sprint grooming")
  expect(daySettingsOf({ zone: "Europe/Madrid", refinementMeeting: "refinement|grooming" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).refinementMeeting).toBe("refinement|grooming")
})

test("Day without a zone does not stand: the zone is never guessed from the device", () => {
  expect(() => daySettingsOf({}, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })).toThrow('The setting "zone" of "day" is not set')
})

test("a zone written as an offset is refused at load", () => {
  expect(() => daySettingsOf({ zone: "-03:00" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })).toThrow("Day's zone must be an IANA name like America/Argentina/Buenos_Aires — got \"-03:00\".")
})

test("the working hours default to 09:00–17:00 and read as two local times", () => {
  const settings = daySettingsOf({ zone: "America/Argentina/Buenos_Aires" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })
  expect(settings.hours).toEqual({ from: "09:00", to: "17:00" })
  expect(daySettingsOf({ zone: "Europe/Madrid", hours: "08:30–16:00" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).hours).toEqual({ from: "08:30", to: "16:00" })
})

test("working hours that are not two times, or that end before they start, are refused at load", () => {
  expect(() => daySettingsOf({ zone: "Europe/Madrid", hours: "nine to five" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })).toThrow("Day's working hours are HH:MM–HH:MM — got \"nine to five\".")
  expect(() => daySettingsOf({ zone: "Europe/Madrid", hours: "17:00–09:00" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })).toThrow("Day's working hours must end after they start — got \"17:00–09:00\".")
})

test("the repository a named block's worker starts in when what was published places it nowhere is Day's own setting, none by default", () => {
  expect(daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).repository).toBe("")
  expect(daySettingsOf({ zone: "Europe/Madrid", repository: "tend" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).repository).toBe("tend")
})

test("Zapier defaults without an account while existing Gog settings remain on Gog", () => {
  expect(daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })).toMatchObject({ calendarProvider: "zapier", googleAccount: "" })
  expect(daySettingsOf({ zone: "Europe/Madrid", googleAccount: "brian@example.com", calendarId: "day@example.com" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })).toMatchObject({ calendarProvider: "gog", googleAccount: "brian@example.com", calendarId: "day@example.com" })
})

test("a Day station using another calendar connector has no gog settings", () => {
  expect(dayCoreSettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/state" })).toEqual({
    zone: "Europe/Madrid", hours: { from: "09:00", to: "17:00" }, wrapUp: "17:00",
    repository: "", nightEnds: "07:00", refinementMeeting: "sprint grooming", assistantCheckout: "", statePath: join("/state", "tend", "day", "day.json"),
  })
})

test("the Wrap up time is Day's own setting, a local time, by default the end of the working hours", () => {
  expect(daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).wrapUp).toBe("17:00")
  expect(daySettingsOf({ zone: "Europe/Madrid", hours: "08:30–16:00" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).wrapUp).toBe("16:00")
  expect(daySettingsOf({ zone: "Europe/Madrid", wrapUp: "18:30" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).wrapUp).toBe("18:30")
})

test("a Wrap up time that is not HH:MM is refused at load", () => {
  expect(() => daySettingsOf({ zone: "Europe/Madrid", wrapUp: "6pm" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })).toThrow("Day's Wrap up time is HH:MM — got \"6pm\".")
})

test("Night ends itself at a local time, 07:00 unless set, and one that is not HH:MM is refused at load", () => {
  expect(daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).nightEnds).toBe("07:00")
  expect(daySettingsOf({ zone: "Europe/Madrid", nightEnds: "06:30" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).nightEnds).toBe("06:30")
  expect(() => daySettingsOf({ zone: "Europe/Madrid", nightEnds: "dawn" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })).toThrow("Day's Night end is HH:MM — got \"dawn\".")
})

test("an explicit provider wins and unsupported providers refuse without losing legacy ids", () => {
  expect(daySettingsOf({ zone: "Europe/Madrid", calendarProvider: "zapier", googleAccount: "fixture@example.test", calendarId: "legacy" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }).calendarProvider).toBe("zapier")
  expect(() => daySettingsOf({ zone: "Europe/Madrid", calendarProvider: "other" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })).toThrow("must be zapier or gog")
})
