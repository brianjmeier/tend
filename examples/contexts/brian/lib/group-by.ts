/** The items under each key, in the order the keys were first seen. */
export const groupBy = <T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> => {
	const groups = new Map<K, T[]>();
	for (const item of items) {
		const key = keyOf(item);
		const held = groups.get(key);
		if (held === undefined) groups.set(key, [item]);
		else held.push(item);
	}
	return groups;
};
