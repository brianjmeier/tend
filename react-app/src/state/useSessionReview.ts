import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
	createReviewState,
	loadReviewSnapshot,
	reduceReviewState,
} from "./sessionReview.js";

type TendIpcResult<T = unknown> =
	| { ok: true; data: T }
	| { ok: false; code?: string; message?: string; data?: unknown };

type InvokeTend = (command: string, request: Record<string, unknown>) => Promise<unknown>;

export function useSessionReview(sessionId: string, invokeTend: InvokeTend, enabled = true) {
	const [review, dispatch] = useReducer(reduceReviewState, sessionId, createReviewState);
	const [refreshRevision, setRefreshRevision] = useState(0);
	const requestIdRef = useRef(0);

	useEffect(() => {
		dispatch({ type: "session-changed", sessionId });
	}, [sessionId]);

	useEffect(() => {
		if (!enabled) return;
		let cancelled = false;
		const requestId = ++requestIdRef.current;
		dispatch({ type: "load-started", sessionId, requestId });
		void loadReviewSnapshot(invokeTend, sessionId)
			.then((value: unknown) => {
				if (cancelled) return;
				const response = value as TendIpcResult;
				if (response.ok) {
					dispatch({ type: "load-succeeded", sessionId, requestId, response });
					return;
				}
				dispatch({
					type: "load-failed",
					sessionId,
					requestId,
					message: response.message ?? response.code ?? "Review snapshot failed.",
				});
			})
			.catch((error: unknown) => {
				if (cancelled) return;
				dispatch({
					type: "load-failed",
					sessionId,
					requestId,
					message: error instanceof Error ? error.message : String(error),
				});
			});
		return () => {
			cancelled = true;
		};
	}, [enabled, invokeTend, refreshRevision, sessionId]);

	const activeSource = useMemo(
		() => review.sources.find((source: { id?: string }) => source.id === review.activeSourceId) ?? review.sources[0] ?? null,
		[review.activeSourceId, review.sources],
	);

	const refresh = useCallback(() => {
		setRefreshRevision((value) => value + 1);
	}, []);

	const selectSource = useCallback((sourceId: string) => {
		dispatch({ type: "source-selected", sessionId, sourceId });
	}, [sessionId]);

	return { activeSource, refresh, review, selectSource };
}
