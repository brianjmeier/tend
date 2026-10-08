import { useState } from "react";

/* A person's folds on a station page: the keys folded, kept in this browser
   under one storage key per station so a reload finds them as he left them. */

export const toggled = <T,>(held: ReadonlySet<T>, member: T): ReadonlySet<T> => {
	const next = new Set(held);
	if (next.has(member)) next.delete(member);
	else next.add(member);
	return next;
};

const readFolds = <T extends string>(key: string, fallback: readonly T[]): ReadonlySet<T> => {
	try {
		const raw = window.localStorage.getItem(key);
		const parsed: unknown = raw === null || raw === undefined ? null : JSON.parse(raw);
		return new Set(Array.isArray(parsed) ? parsed.filter((id): id is T => typeof id === "string") : fallback);
	} catch {
		return new Set(fallback);
	}
};

const writeFolds = (key: string, folds: ReadonlySet<string>): void => {
	try {
		window.localStorage.setItem(key, JSON.stringify([...folds]));
	} catch {
	}
};

/** The keys folded under `key` and the press that folds or opens one;
 *  `fallback` stands folded until the person has chosen. */
export const useFolds = <T extends string>(key: string, fallback: readonly T[] = []): readonly [ReadonlySet<T>, (id: T) => void] => {
	const [folded, setFolded] = useState<ReadonlySet<T>>(() => readFolds(key, fallback));
	const toggle = (id: T) =>
		setFolded((held) => {
			const next = toggled(held, id);
			writeFolds(key, next);
			return next;
		});
	return [folded, toggle];
};
