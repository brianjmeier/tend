import { applyJournalRecords } from "../../../packages/core/src/board-reduce.js";
import { createFeedChannel } from "../../../packages/core/src/feed-channel.js";
import { createFeedSource } from "../../../packages/core/src/feed-source.js";
import { JOURNAL_RECORDS_EVENT } from "../../../packages/core/src/transport-invoke.js";

export const JOURNAL_RECORD_TAIL_CAP = 200;
export const REACT_JOURNAL_COMMANDS = Object.freeze([
	"tend_journal_get",
	"tend_journal_subscribe",
	"tend_journal_unsubscribe",
]);

/**
 * Keep the recent valid Journal records React needs to classify attention.
 * The Journal remains the durable source; this is only a bounded view tail.
 */
export function appendRecentJournalRecords(current, records, cap = JOURNAL_RECORD_TAIL_CAP) {
	const valid = (Array.isArray(records) ? records : []).filter(
		(record) => record && typeof record === "object",
	);
	return [...(Array.isArray(current) ? current : []), ...valid].slice(-cap);
}

/** Adapt Tend's `{ ok, data | error }` command envelope to feed-channel data. */
export function unwrapFeedResult(invokeTend) {
	return async (command, request) => {
		const result = await invokeTend(command, request);
		if (result?.ok) return result.data;
		const code = result?.code ?? "FEED_ERROR";
		const message = result?.message ?? command;
		throw new Error(`${code}: ${message}`);
	};
}

export function journalFeedMode(profile, scope = globalThis) {
	if (profile?.kind === "ssh") return "remote";
	if (typeof scope?.window?.__TAURI__?.core?.invoke === "function") return "desktop";
	if (scope?.window?.__TEND_SERVE__) return "serve";
	return null;
}

/**
 * Compose Tend's canonical Journal channel/source/reducer for a React owner.
 * All effects are injected so the lifecycle is deterministic under tests.
 */
export function createJournalFeedController(options) {
	const {
		mode,
		invokeTend,
		initialBoard,
		getBoard,
		onBoard,
		onRecords,
		reloadBoard,
		onError = () => {},
		serve,
		subscribe,
		openStream,
		pollIntervalMs = mode === "remote" ? 12_000 : 5_000,
		retryBaseMs = 500,
		retryMaxMs = 10_000,
		setTimer = defaultSetTimer,
		clearTimer = clearTimeout,
	} = options;

	let active = false;
	let board = initialBoard;
	let source;
	let sourceStarted = false;
	let stopTail;
	let attachInFlight;
	let tailGeneration = 0;
	let deliveryChain = Promise.resolve();
	let reloadTimer;
	let retryTimer;
	let retryAttempt = 0;
	let boardRevision = 0;

	const channel = createFeedChannel({
		mode,
		invoke: unwrapFeedResult(invokeTend),
		subscribe,
		openStream,
		serve,
	});

	function report(error) {
		if (active) onError(error instanceof Error ? error : new Error(String(error)));
	}

	function scheduleReload() {
		if (reloadTimer !== undefined) clearTimer(reloadTimer);
		reloadTimer = setTimer(async () => {
			reloadTimer = undefined;
			if (!active) return;
			const startedAtRevision = boardRevision;
			try {
				const fresh = await reloadBoard();
				if (fresh && active) {
					if (boardRevision !== startedAtRevision) {
						scheduleReload();
						return;
					}
					board = fresh;
					onBoard(fresh);
				}
			} catch (error) {
				report(error);
			}
		}, 300);
	}

	function handleRecords(records) {
		onRecords(records);
		const liveBoard = typeof getBoard === "function" ? getBoard() : undefined;
		const previous = liveBoard ?? board;
		const result = applyJournalRecords(previous, records);
		board = result.state;
		boardRevision += 1;
		if (result.state !== previous) onBoard(result.state);
		if (result.needsReload) scheduleReload();
	}

	function detachTail() {
		tailGeneration += 1;
		const cleanup = stopTail;
		stopTail = undefined;
		try {
			cleanup?.();
		} catch {
			/* Listener teardown is best-effort. */
		}
	}

	function enqueueDelivery(payload, generation) {
		const deliver = async () => {
			if (!active || !source || generation !== tailGeneration) return;
			try {
				const outcome = await source.deliver(payload);
				if (outcome?.gap && active) await attachTail();
			} catch (error) {
				report(error);
				scheduleRetry();
			}
		};
		deliveryChain = deliveryChain.then(deliver, deliver);
		return deliveryChain;
	}

	async function attachTail() {
		if (!active || !channel.subscribeTail || !source || stopTail) return;
		if (attachInFlight) return attachInFlight;
		const generation = tailGeneration + 1;
		tailGeneration = generation;
		const pending = channel.subscribeTail(source.cursor(), (payload) => enqueueDelivery(payload, generation));
		attachInFlight = pending;
		try {
			const cleanup = await pending;
			if (!active || generation !== tailGeneration) cleanup?.();
			else stopTail = cleanup;
		} finally {
			if (attachInFlight === pending) attachInFlight = undefined;
		}
	}

	function handleGap() {
		detachTail();
	}

	function scheduleRetry() {
		if (!active || retryTimer !== undefined) return;
		const delay = Math.min(retryBaseMs * 2 ** retryAttempt, retryMaxMs);
		retryAttempt += 1;
		retryTimer = setTimer(async () => {
			retryTimer = undefined;
			if (!active || !source) return;
			try {
				if (!sourceStarted) {
					await source.start();
					sourceStarted = true;
				} else {
					await source.catchUp();
				}
				await attachTail();
				retryAttempt = 0;
			} catch (error) {
				report(error);
				scheduleRetry();
			}
		}, delay);
	}

	async function start() {
		if (active) return;
		active = true;
		const currentSource = createFeedSource({
			mode: channel.mode,
			snapshot: channel.snapshot,
			fetch: channel.fetch,
			onRecords: handleRecords,
			onGap: handleGap,
			pollIntervalMs,
			setTimer,
			clearTimer,
		});
		source = currentSource;
		try {
			await currentSource.start();
			sourceStarted = true;
			await attachTail();
			retryAttempt = 0;
		} catch (error) {
			report(error);
			scheduleRetry();
		}
	}

	function stop() {
		active = false;
		source?.stop();
		sourceStarted = false;
		source = undefined;
		// This closes the JS listener/SSE connection and, in desktop mode, invokes
		// the generation-scoped native unsubscribe owned by feed-channel.
		detachTail();
		for (const timer of [reloadTimer, retryTimer]) {
			if (timer !== undefined) clearTimer(timer);
		}
		reloadTimer = undefined;
		retryTimer = undefined;
	}

	return { start, stop };
}

/** @param {(error: Error) => void} [onError] */
export function openJournalEventStream(scope, url, onData, onError = () => {}) {
	const EventSourceConstructor = scope?.EventSource;
	if (typeof EventSourceConstructor !== "function") throw new Error("EventSource is not available");
	const stream = new EventSourceConstructor(url);
	let active = true;
	stream.addEventListener(JOURNAL_RECORDS_EVENT, (event) => {
		if (active) onData(event.data);
	});
	stream.onmessage = (event) => {
		if (active) onData(event.data);
	};
	stream.onerror = () => {
		if (active) onError(new Error("Journal stream disconnected"));
	};
	return () => {
		active = false;
		stream.close();
	};
}

function defaultSetTimer(callback, delay) {
	const timer = setTimeout(callback, delay);
	if (typeof timer?.unref === "function") timer.unref();
	return timer;
}
