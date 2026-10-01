/**
 * The small predicates every strict decoder starts from.
 *
 * `gh`, `linear`, durable files and the roster all hand back `unknown`, and
 * each reader used to carry its own `isRecord`, its own timestamp regex, its
 * own "bounded single line" rule. They are one vocabulary; this is its home.
 * Shape checks specific to one wire — a pull request, a ticket — stay beside
 * the reader that knows the wire.
 */

/** A plain object — the shape every decoder starts by asserting. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

export const isString = (value: unknown): value is string => typeof value === "string";

/** One key renamed where it stands; a record already carrying the new key is
 *  left for its decoder to refuse. For records written before a rename. */
export const renamedKey = (value: unknown, from: string, to: string): unknown =>
	isRecord(value) && Object.hasOwn(value, from) && !Object.hasOwn(value, to)
		? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key === from ? to : key, entry]))
		: value;

export const isStringArray = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every(isString);

/** A string, or null; anything else is refused with `undefined`. */
export const stringOrNull = (value: unknown): string | null | undefined =>
	value === null || typeof value === "string" ? value : undefined;

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;

/** An ISO-8601 UTC instant that parses — the only timestamp shape the wire
 *  and the durable files are allowed to carry. */
export const isTimestamp = (value: unknown): value is string =>
	typeof value === "string" && TIMESTAMP.test(value) && !Number.isNaN(Date.parse(value));

export const isInstant = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Control characters a single line may never carry — the C0/C1 sets and the
 *  two Unicode line separators. */
export const CONTROLS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** One bounded, trimmed, printable line: a title, a branch, a name. */
export const boundedLine = (value: unknown, maximum: number): value is string =>
	typeof value === "string" &&
	value.length > 0 &&
	value.length <= maximum &&
	value === value.trim() &&
	!CONTROLS.test(value);

/** True when the record carries exactly the required keys plus a subset of
 *  the optional ones — nothing missing, nothing extra. */
export const exactKeys = (
	record: Record<string, unknown>,
	required: readonly string[],
	optional: readonly string[] = [],
): boolean =>
	required.every((key) => key in record) &&
	Object.keys(record).every((key) => required.includes(key) || optional.includes(key));

/** The value without the named keys — the `const { x, ...rest } = value;
 *  void x;` idiom, said once. */
export const omit = <T extends object, K extends keyof T>(
	value: T,
	...keys: readonly K[]
): Omit<T, K> => {
	const copy = { ...value } as Record<string, unknown>;
	for (const key of keys) delete copy[key as string];
	return copy as Omit<T, K>;
};

/** One optional field of an object literal: `{ ...opt("branch", branch) }`
 *  adds the key only when the value is defined, so a literal never carries an
 *  explicit `undefined` a later exact-keys check would refuse. */
export const opt = <K extends string, V>(
	key: K,
	value: V | undefined,
): { [P in K]?: V } =>
	value === undefined ? {} : ({ [key]: value } as { [P in K]?: V });
