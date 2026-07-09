import { boardHeadline, contextCard } from "../../../packages/core/src/board-screen.js";
import { classifyAttention } from "../../../packages/core/src/rail-groups.js";

/**
 * Project the durable board snapshot and journal records into the locked
 * Fractal board model. Attention is layout here: one fleet headline plus
 * dense per-context rollups, never a second standing navigation rail.
 *
 * @param {{ board?: unknown, records?: unknown[], now?: number }} [args]
 */
export function buildBoardOverview({ board, records = [], now = Date.now() } = {}) {
	const contexts = Array.isArray(board?.contexts) ? board.contexts : [];
	const attention = classifyAttention({ board, records, now });
	const overview = {
		headline: boardHeadline({ attention, board }),
		contexts: contexts.map((context) => contextCard({ context, attention, now })),
	};

	if (contexts.length === 0) {
		overview.emptyText = "No contexts yet. Create a context to define your first workflow.";
	}

	return overview;
}
