
export const clip = (text: string, limit: number): string =>
	text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;

export const clipEnd = (text: string, limit: number): string =>
	text.length <= limit ? text : `…${text.slice(-(limit - 1))}`;

export const clipMiddle = (text: string, limit: number, head: number): string =>
	text.length <= limit ? text : `${text.slice(0, head)}…${text.slice(-(limit - head - 1))}`;

export const listOf = (names: readonly string[]): string =>
	names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

export const clockOf = (at: number): string => `${new Date(at).toISOString().slice(11, 16)} UTC`;

export const goalTitle = (goal: string): string => goal.split("\n", 1)[0]!;

export const countWord = (count: number, one: string, many = `${one}s`): string =>
	`${count} ${count === 1 ? one : many}`;

export const DAYS_FROM_HOURS = 24;

export const ageOf = (iso: string | null, now: number): string => {
	if (iso === null) return "";
	const then = Date.parse(iso);
	if (Number.isNaN(then)) return "";
	const minutes = Math.max(0, Math.round((now - then) / 60_000));
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < DAYS_FROM_HOURS) return `${hours}h`;
	return `${Math.max(1, Math.round(hours / 24))}d`;
};
