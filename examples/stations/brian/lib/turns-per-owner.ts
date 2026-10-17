/** Runs each owner's operations one after another, in the order asked; a
 *  failed operation does not stop the next. Different owners run together. */
export const inTurnsPerOwner = () => {
	const locks = new Map<string, Promise<unknown>>();
	return <R>(owner: string, operation: () => Promise<R>): Promise<R> => {
		const next = (locks.get(owner) ?? Promise.resolve()).then(operation, operation);
		const settled = next.then(() => undefined, () => undefined);
		locks.set(owner, settled);
		void settled.then(() => { if (locks.get(owner) === settled) locks.delete(owner); });
		return next;
	};
};
