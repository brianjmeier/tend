// Pure working-hours math ported verbatim from the TEND extension wiring
// (agent/extensions/tend.ts, milestone M3). Owns the timezone-aware gate that
// decides whether a monitor may tick right now and, when it may not, when the
// next active window opens. No pi/typebox/DOM here — just Intl + Date math and
// the field parsers it needs.

import { optionalString } from "./tend-record-utils";
import { optionalRecord } from "./tend-params";
import type { MonitorRecord, MonitorWorkingHours, WorkingHoursGate } from "./tend-types";

export function parseHourMinute(value: string, field: string): { value: string; hour: number; minute: number; minutes: number } {
	const match = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
	if (!match) throw new Error(`${field} must be HH:MM in 24-hour time.`);
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	return { value: `${match[1]}:${match[2]}`, hour, minute, minutes: hour * 60 + minute };
}

export function assertTimeZone(value: string, field: string): string {
	const timeZone = value.trim();
	try {
		new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
	} catch {
		throw new Error(`${field} must be a valid IANA time zone.`);
	}
	return timeZone;
}

export function optionalWorkingHours(value: unknown, field: string): MonitorWorkingHours | undefined {
	const record = optionalRecord(value, field);
	if (!record) return undefined;
	const timeZone = optionalString(record.timeZone ?? record.timezone, `${field}.timeZone`);
	const start = optionalString(record.start, `${field}.start`);
	const end = optionalString(record.end, `${field}.end`);
	if (!timeZone || !start || !end) throw new Error(`${field} requires timeZone, start, and end.`);
	return {
		timeZone: assertTimeZone(timeZone, `${field}.timeZone`),
		start: parseHourMinute(start, `${field}.start`).value,
		end: parseHourMinute(end, `${field}.end`).value,
	};
}

export function zonedParts(date: Date, timeZone: string) {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		hourCycle: "h23",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	}).formatToParts(date);
	const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
	return {
		year: get("year"),
		month: get("month"),
		day: get("day"),
		hour: get("hour"),
		minute: get("minute"),
		second: get("second"),
	};
}

export function pad2(value: number): string {
	return String(value).padStart(2, "0");
}

export function formatZonedParts(parts: ReturnType<typeof zonedParts>): string {
	return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)} ${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
}

export function addLocalDays(year: number, month: number, day: number, days: number) {
	const date = new Date(Date.UTC(year, month - 1, day + days));
	return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
	let utcMs = Date.UTC(year, month - 1, day, hour, minute);
	const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute);
	for (let attempt = 0; attempt < 4; attempt++) {
		const actual = zonedParts(new Date(utcMs), timeZone);
		const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
		const delta = actualAsUtc - desiredAsUtc;
		if (delta === 0) break;
		utcMs -= delta;
	}
	return new Date(utcMs);
}

export function nextWorkingHoursStart(workingHours: MonitorWorkingHours, now: Date): Date {
	const start = parseHourMinute(workingHours.start, "workingHours.start");
	const end = parseHourMinute(workingHours.end, "workingHours.end");
	const local = zonedParts(now, workingHours.timeZone);
	const currentMinutes = local.hour * 60 + local.minute;
	const startIsToday =
		start.minutes < end.minutes
			? currentMinutes < start.minutes
			: currentMinutes >= end.minutes && currentMinutes < start.minutes;
	const date = startIsToday ? local : addLocalDays(local.year, local.month, local.day, 1);
	return zonedTimeToUtc(date.year, date.month, date.day, start.hour, start.minute, workingHours.timeZone);
}

export function evaluateMonitorWorkingHours(monitor: MonitorRecord, now = new Date()): WorkingHoursGate {
	const workingHours = monitor.workingHours;
	if (!workingHours) return { allowed: true };
	const start = parseHourMinute(workingHours.start, "workingHours.start");
	const end = parseHourMinute(workingHours.end, "workingHours.end");
	if (start.minutes === end.minutes) return { allowed: true };
	const local = zonedParts(now, workingHours.timeZone);
	const currentMinutes = local.hour * 60 + local.minute;
	const allowed =
		start.minutes < end.minutes
			? currentMinutes >= start.minutes && currentMinutes < end.minutes
			: currentMinutes >= start.minutes || currentMinutes < end.minutes;
	if (allowed) return { allowed: true, localTime: formatZonedParts(local) };
	const nextActiveAt = nextWorkingHoursStart(workingHours, now).toISOString();
	return {
		allowed: false,
		localTime: formatZonedParts(local),
		nextActiveAt,
		reason: `outside working hours (${formatZonedParts(local)} ${workingHours.timeZone}; allowed ${workingHours.start}-${workingHours.end})`,
	};
}
