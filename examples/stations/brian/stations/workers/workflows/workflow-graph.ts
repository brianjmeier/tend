export const ROOT = "orchestrator";

export type GraphEdge = { readonly from: string; readonly to: string };

const reachedFrom = (edges: readonly GraphEdge[]): Set<string> => {
	const reached = new Set<string>([ROOT]);
	const frontier = [ROOT];
	while (frontier.length > 0) {
		const at = frontier.pop()!;
		for (const edge of edges) {
			if (edge.from !== at || reached.has(edge.to)) continue;
			reached.add(edge.to);
			frontier.push(edge.to);
		}
	}
	return reached;
};

export const unreachable = (nodes: readonly string[], edges: readonly GraphEdge[]): string[] => {
	const reached = reachedFrom(edges);
	return nodes.filter((node) => !reached.has(node));
};

export const requireReachable = (nodes: readonly string[], edges: readonly GraphEdge[]): void => {
	const stranded = unreachable(nodes, edges)[0];
	if (stranded !== undefined) throw new Error(`Node "${stranded}" would hang off nothing: no path of edges from "${ROOT}" reaches it. Add an edge into it, from "${ROOT}" when the orchestrator starts work there.`);
};

const forwardEdges = (nodes: readonly string[], edges: readonly GraphEdge[]): GraphEdge[] => {
	const forward: GraphEdge[] = [];
	const onPath = new Set<string>();
	const done = new Set<string>();
	const visit = (node: string): void => {
		onPath.add(node);
		for (const edge of edges.filter((each) => each.from === node)) {
			if (onPath.has(edge.to)) continue;
			forward.push(edge);
			if (!done.has(edge.to)) visit(edge.to);
		}
		onPath.delete(node);
		done.add(node);
	};
	visit(ROOT);
	for (const node of nodes) if (!done.has(node)) visit(node);
	return forward;
};

export const stageOrder = (nodes: readonly string[], edges: readonly GraphEdge[]): string[] => {
	const forward = forwardEdges(nodes, edges);
	const rank = new Map<string, number>([[ROOT, 0]]);
	const rankOf = (node: string): number => {
		const held = rank.get(node);
		if (held !== undefined) return held;
		const inbound = forward.filter((edge) => edge.to === node);
		const value = inbound.length === 0 ? 1 : Math.max(...inbound.map((edge) => rankOf(edge.from) + 1));
		rank.set(node, value);
		return value;
	};
	const declared = new Map(nodes.map((node, index) => [node, index]));
	return [...nodes].sort((a, b) => rankOf(a) - rankOf(b) || declared.get(a)! - declared.get(b)!);
};
