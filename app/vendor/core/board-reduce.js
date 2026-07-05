// app/board-reduce.js
// Pure fold from journal records onto the rendered board state (reimagine-tend
// slice 5). Snapshot supremacy decides the split:
//   heartbeat-class → PATCH in place (activity pulse, narration line, tick
//     times) — cheap, no reload, no full repaint;
//   event-class (or anything unknown/unmatched) → the STRUCTURE changed and
//     the atomic JSON store owns the truth — report needsReload and let the
//     wiring debounce one quiet tend_board_get. Never guess structure from a
//     delta; never stay silent on something we can't apply.
//
// DOM-free and immutable: shared by the webview wiring and node tests.

export function applyJournalRecords(state, records) {
	const contexts = Array.isArray(state?.contexts) ? state.contexts : [];
	// Copy-on-write clones, built lazily so an informational-only batch returns
	// structurally equal state and an empty changed set.
	let nextContexts = null;
	const changed = new Set();
	let needsReload = false;

	const cloneContext = (index) => {
		if (!nextContexts) nextContexts = contexts.slice();
		if (nextContexts[index] === contexts[index]) {
			nextContexts[index] = {
				...contexts[index],
				sessions: (contexts[index].sessions ?? []).slice(),
				monitors: (contexts[index].monitors ?? []).slice(),
			};
		}
		return nextContexts[index];
	};

	const patchSession = (sessionId, patch) => {
		for (let i = 0; i < contexts.length; i++) {
			const sessions = contexts[i].sessions ?? [];
			const at = sessions.findIndex((session) => session?.id === sessionId);
			if (at === -1) continue;
			const context = cloneContext(i);
			context.sessions[at] = { ...context.sessions[at], ...patch };
			changed.add(context.id);
			return true;
		}
		return false;
	};

	const patchMonitorTick = (monitorId, ts) => {
		for (let i = 0; i < contexts.length; i++) {
			const monitors = contexts[i].monitors ?? [];
			const at = monitors.findIndex((monitor) => monitor?.id === monitorId);
			if (at === -1) continue;
			const context = cloneContext(i);
			const monitor = context.monitors[at];
			context.monitors[at] = { ...monitor, scheduler: { ...(monitor.scheduler ?? {}), lastTickAt: ts } };
			changed.add(context.id);
			return true;
		}
		return false;
	};

	for (const record of Array.isArray(records) ? records : []) {
		if (!record || typeof record !== "object" || typeof record.kind !== "string") {
			needsReload = true;
			continue;
		}
		switch (record.kind) {
			case "session_activity":
				if (!patchSession(record.sessionId, { activity: record.data?.activity, activityMessage: record.data?.message, lastActivityAt: record.ts })) needsReload = true;
				break;
			case "narration":
				if (!patchSession(record.sessionId, { narrationLine: record.data?.line, lastActivityAt: record.ts })) needsReload = true;
				break;
			case "monitor_tick":
				if (!patchMonitorTick(record.data?.monitorId, record.ts)) needsReload = true;
				break;
			case "scheduler_state":
				// Working-hours skips etc: informational, nothing on the board shows it yet.
				break;
			default:
				// Every event-class kind and anything from the future: structure changed.
				needsReload = true;
				break;
		}
	}

	return {
		state: nextContexts ? { ...state, contexts: nextContexts } : state,
		changedContextIds: [...changed],
		needsReload,
	};
}
