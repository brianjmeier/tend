// undo.ts — one click that waits: a hard-to-reverse act stands UNDO_SECONDS with Undo before it runs, on the timers the tree stands over it. Imports nothing of the station.

import { createContext, useContext, useEffect, useRef, useState } from "react";

export type Timers = { readonly setTimeout: (run: () => void, ms: number) => unknown; readonly clearTimeout: (handle: unknown) => void };

const WINDOW_TIMERS: Timers = {
	setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
	clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** The window's timers, unless a test stands its own manual ones over the tree. */
export const TimersContext = createContext<Timers>(WINDOW_TIMERS);

export const UNDO_SECONDS = 5;
const SECOND_MS = 1_000;

/** The act waiting to run, and how many seconds it has left. */
export type Counting = { readonly id: string; readonly left: number };

/** `start` counts an act down and runs it once at zero; `undo` lets it go unrun. Only one act counts at a time; leaving the desk lets it go too. */
export function useUndoable(): { readonly counting: Counting | null; readonly start: (id: string, act: () => void) => void; readonly undo: () => void } {
	const timers = useContext(TimersContext);
	const [counting, setCounting] = useState<Counting | null>(null);
	const handle = useRef<unknown>(null);
	const act = useRef<() => void>(() => {});
	const stop = () => {
		if (handle.current !== null) timers.clearTimeout(handle.current);
		handle.current = null;
	};
	useEffect(() => stop, [timers]);
	const tick = (id: string, left: number) => {
		handle.current = timers.setTimeout(() => {
			handle.current = null;
			if (left > 1) {
				setCounting({ id, left: left - 1 });
				tick(id, left - 1);
				return;
			}
			setCounting(null);
			act.current();
		}, SECOND_MS);
	};
	return {
		counting,
		start: (id, run) => {
			if (handle.current !== null) return;
			act.current = run;
			setCounting({ id, left: UNDO_SECONDS });
			tick(id, UNDO_SECONDS);
		},
		undo: () => {
			stop();
			setCounting(null);
		},
	};
}
