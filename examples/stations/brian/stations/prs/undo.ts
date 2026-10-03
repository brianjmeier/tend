
import { useEffect, useRef, useState } from "react";
import { type Stand, useTimers } from "tend/kit";

export const UNDO_MS = 5_000;

export type Counting = { readonly id: string; readonly stand: Stand };

export function useUndoable(): { readonly counting: Counting | null; readonly start: (id: string, act: () => void) => void; readonly undo: () => void } {
	const timers = useTimers();
	const [counting, setCounting] = useState<Counting | null>(null);
	const handle = useRef<unknown>(null);
	const stop = () => {
		if (handle.current !== null) timers.clearTimeout(handle.current);
		handle.current = null;
	};
	useEffect(() => stop, [timers]);
	return {
		counting,
		start: (id, act) => {
			if (handle.current !== null) return;
			setCounting({ id, stand: { startedAt: timers.now(), ms: UNDO_MS } });
			handle.current = timers.setTimeout(() => {
				handle.current = null;
				setCounting(null);
				act();
			}, UNDO_MS);
		},
		undo: () => {
			stop();
			setCounting(null);
		},
	};
}
