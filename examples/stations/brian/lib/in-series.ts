export const inSeries = () => {
	let turn: Promise<unknown> = Promise.resolve();
	return <T>(run: () => Promise<T>): Promise<T> => {
		const next = turn.then(run, run);
		turn = next.catch(() => undefined);
		return next;
	};
};
