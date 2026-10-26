import { describe, expect, test } from "bun:test";

import { BRIAN_WORKING_HOURS, createWorkingHours } from "./working-hours";

const hours = createWorkingHours(BRIAN_WORKING_HOURS);
const at = (iso: string): number => Date.parse(iso);

describe("working hours", () => {
	test("Friday 17:59 PT is working and 18:00 is not", () => {
		expect(hours.isWorking(at("2026-10-23T17:59:00-07:00"))).toBe(true);
		expect(hours.isWorking(at("2026-10-23T18:00:00-07:00"))).toBe(false);
		expect(hours.isWorking(at("2026-10-23T08:59:00-07:00"))).toBe(false);
		expect(hours.isWorking(at("2026-10-23T09:00:00-07:00"))).toBe(true);
	});

	test("Saturday is not working, and the next working start is Monday 9:00 PT", () => {
		const saturday = at("2026-10-24T10:00:00-07:00");
		expect(hours.isWorking(saturday)).toBe(false);
		expect(hours.nextWorkingStart(saturday)).toBe(at("2026-10-26T09:00:00-07:00"));
	});

	test("inside hours the next working start is now", () => {
		const tuesday = at("2026-10-27T11:30:00-07:00");
		expect(hours.nextWorkingStart(tuesday)).toBe(tuesday);
	});

	test("daylight saving ends: Monday after the fall change starts at 9:00 PST", () => {
		const sundayAfterChange = at("2026-11-01T12:00:00-08:00");
		expect(hours.nextWorkingStart(sundayAfterChange)).toBe(at("2026-11-02T09:00:00-08:00"));
		expect(hours.isWorking(at("2026-11-02T08:30:00-08:00"))).toBe(false);
		expect(hours.isWorking(at("2026-11-02T17:30:00-08:00"))).toBe(true);
	});

	test("daylight saving starts: Monday after the spring change starts at 9:00 PDT", () => {
		expect(hours.nextWorkingStart(at("2027-03-13T12:00:00-08:00"))).toBe(at("2027-03-15T09:00:00-07:00"));
		expect(hours.isWorking(at("2027-03-15T17:30:00-07:00"))).toBe(true);
		expect(hours.isWorking(at("2027-03-15T18:30:00-07:00"))).toBe(false);
	});

	test("working hours between two instants count only weekday hours", () => {
		expect(hours.workingHoursBetween(at("2026-10-23T16:00:00-07:00"), at("2026-10-26T11:00:00-07:00"))).toBe(4);
		expect(hours.workingHoursBetween(at("2026-10-24T08:00:00-07:00"), at("2026-10-25T20:00:00-07:00"))).toBe(0);
		expect(hours.workingHoursBetween(at("2026-10-26T09:00:00-07:00"), at("2026-11-02T18:00:00-08:00"))).toBe(54);
		expect(hours.workingHoursBetween(at("2026-10-27T12:00:00-07:00"), at("2026-10-27T10:00:00-07:00"))).toBe(0);
	});

	test("a due date ends at the close of its working day", () => {
		expect(hours.endOfWorkingDay("2026-10-30")).toBe(at("2026-10-30T18:00:00-07:00"));
		expect(hours.endOfWorkingDay("2026-12-01")).toBe(at("2026-12-01T18:00:00-08:00"));
		expect(() => hours.endOfWorkingDay("soon")).toThrow("is not a date");
	});

	test("the hours read as Brian agreed them", () => {
		expect(hours.hoursLine()).toBe("9:00–18:00 PT, Mon–Fri");
		expect(hours.describe(at("2026-10-26T09:00:00-07:00"))).toBe("Mon Oct 26, 9:00 PT");
	});

	test("an off-hours review counts only when both its login and its marker match", () => {
		expect(hours.allowedOffHours({ login: "REDDITARUN", body: "## 🪿 Review — Silly Goose\nLooks fine" })).toBe(true);
		expect(hours.allowedOffHours({ login: "REDDITARUN", body: "lgtm" })).toBe(false);
		expect(hours.allowedOffHours({ login: "alanpog", body: "<!-- prra:close head=abc -->\nAutomated review by pr-review-agent running as @alanpog" })).toBe(true);
		expect(hours.allowedOffHours({ login: "alanpog", body: "nit: rename this" })).toBe(false);
		expect(hours.allowedOffHours({ login: "someone", body: "Silly Goose" })).toBe(false);
	});
});
