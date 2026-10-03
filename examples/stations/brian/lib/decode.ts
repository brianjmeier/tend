
export const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

export const isString = (value: unknown): value is string => typeof value === "string";

export const renamedKey = (value: unknown, from: string, to: string): unknown =>
	isRecord(value) && Object.hasOwn(value, from) && !Object.hasOwn(value, to)
		? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key === from ? to : key, entry]))
		: value;

export const isStringArray = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every(isString);

export const stringOrNull = (value: unknown): string | null | undefined =>
	value === null || typeof value === "string" ? value : undefined;

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;

export const isTimestamp = (value: unknown): value is string =>
	typeof value === "string" && TIMESTAMP.test(value) && !Number.isNaN(Date.parse(value));

export const isInstant = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export const CONTROLS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

export const boundedLine = (value: unknown, maximum: number): value is string =>
	typeof value === "string" &&
	value.length > 0 &&
	value.length <= maximum &&
	value === value.trim() &&
	!CONTROLS.test(value);

export const exactKeys = (
	record: Record<string, unknown>,
	required: readonly string[],
	optional: readonly string[] = [],
): boolean =>
	required.every((key) => key in record) &&
	Object.keys(record).every((key) => required.includes(key) || optional.includes(key));

export const omit = <T extends object, K extends keyof T>(
	value: T,
	...keys: readonly K[]
): Omit<T, K> => {
	const copy = { ...value } as Record<string, unknown>;
	for (const key of keys) delete copy[key as string];
	return copy as Omit<T, K>;
};

export const opt = <K extends string, V>(
	key: K,
	value: V | undefined,
): { [P in K]?: V } =>
	value === undefined ? {} : ({ [key]: value } as { [P in K]?: V });
