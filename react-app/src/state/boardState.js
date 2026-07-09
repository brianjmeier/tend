/**
 * Project the context selected by the focused workspace pane.
 *
 * Empty/composer panes deliberately have no selected context. This keeps the
 * selection control truthful and lets the first context activate on click.
 */
export function activeContextIdForWorkspace(workspace) {
	const focused = workspace.panes.find((pane) => pane.id === workspace.focusedId) ?? workspace.panes[0];
	const state = focused?.screenState;
	if (state?.level === "context" || state?.level === "session") return state.contextId;
	return undefined;
}

/**
 * Shape the public outcome of the scaffold-then-start context workflow.
 *
 * A failed second phase does not erase the context created by the first phase,
 * but it must retain the complete failure so the UI can explain and retry it.
 */
export function contextCreationResult(contextId, started) {
	if (started?.ok) return { ok: true, data: { contextId, sessionStarted: true } };
	return {
		ok: true,
		data: {
			contextId,
			sessionStarted: false,
			partial: true,
			sessionStartFailure: started,
		},
	};
}
