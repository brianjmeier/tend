// app/board-layout.js
// Operator-arranged context order (reimagine-tend slice 13, ticket 001
// reshaped). State-over-position: the arrangement carries NO meaning — it is
// operator comfort, so the mechanism is just a persisted id order applied at
// render. Pure and DOM-free; main.js owns the drag wiring + localStorage.

export function orderContexts(contexts, savedOrder) {
	const list = Array.isArray(contexts) ? contexts : [];
	if (!Array.isArray(savedOrder) || savedOrder.length === 0) return list;
	const byId = new Map(list.map((context) => [context?.id, context]));
	const ordered = [];
	for (const id of savedOrder) {
		const context = byId.get(id);
		if (context) {
			ordered.push(context);
			byId.delete(id);
		}
	}
	for (const context of list) {
		if (byId.has(context?.id)) ordered.push(context);
	}
	return ordered;
}

/**
 * The order to persist after dragging `movedId` onto `beforeId` (the moved
 * card lands immediately before the target). Returns the FULL explicit id
 * order so future contexts append naturally after it.
 */
export function moveContextInOrder(contexts, savedOrder, movedId, beforeId) {
	const current = orderContexts(contexts, savedOrder).map((context) => context.id);
	if (movedId === beforeId || !current.includes(movedId) || !current.includes(beforeId)) return current;
	const without = current.filter((id) => id !== movedId);
	without.splice(without.indexOf(beforeId), 0, movedId);
	return without;
}
