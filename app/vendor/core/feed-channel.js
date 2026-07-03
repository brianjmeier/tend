// app/feed-channel.js
// The transport half of the Journal feed (reimagine-tend slice 4): a thin,
// DOM-free adapter mapping each transport's primitives onto the inputs
// createFeedSource consumes. Composition — source.start() then
// channel.subscribeTail(source.cursor(), source.deliver), and re-subscribing
// from onGap — happens in the board wiring (slice 5), not here.
//
//   desktop → push: invoke tend_journal_subscribe {cursor}, then Tauri events
//   serve   → push: per-connection SSE tail at /journal?token+cursor
//   remote  → poll: no tail; feed-source paces tend_journal_get cursor-polls
//
// snapshot() anchors on the journal's tail point (latest:true); fetch() pages
// forward from a cursor. Push payloads are {fromCursor, cursor, records} on
// both push transports — byte-parity pinned in transport-invoke.test.mjs.

import { JOURNAL_RECORDS_EVENT, serveJournalStreamUrl } from "./transport-invoke.js";

export function createFeedChannel({ mode, invoke, subscribe, openStream, serve }) {
	const push = mode === "desktop" || mode === "serve";

	async function snapshot() {
		const data = await invoke("tend_journal_get", { latest: true });
		return { cursor: data.cursor };
	}

	async function fetch(cursor, limit) {
		return invoke("tend_journal_get", { cursor, ...(limit !== undefined && { limit }) });
	}

	// Desktop: the native tail thread emits Tauri events after subscribing from
	// the cursor. Serve: a per-connection SSE stream carries the same payloads.
	// Remote has no tail — feed-source paces the cursor-poll itself.
	let subscribeTail = null;
	if (mode === "desktop") {
		subscribeTail = async (cursor, deliver) => {
			await invoke("tend_journal_subscribe", { cursor });
			return subscribe(JOURNAL_RECORDS_EVENT, (event) => deliver(event.payload));
		};
	} else if (mode === "serve") {
		subscribeTail = async (cursor, deliver) => {
			return openStream(serveJournalStreamUrl(serve, cursor), (data) => deliver(JSON.parse(data)));
		};
	}

	return { mode: push ? "push" : "poll", snapshot, fetch, subscribeTail };
}
