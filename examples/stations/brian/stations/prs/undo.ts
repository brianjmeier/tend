import { useEffect, useRef } from "react";
import { type Controls, type Stand, useTimers } from "tend/kit";

export const UNDO_MS = 5_000;

export type Undoable = { readonly id: string; readonly key: string };

export type Counting = Undoable & { readonly stand: Stand };

export const countingOf = (controls: Controls, undoables: readonly Undoable[]): Counting | null =>
	undoables.flatMap((undoable) => {
		const stand = controls.state(undoable.key).holding;
		return stand === undefined ? [] : [{ ...undoable, stand }];
	})[0] ?? null;

export function useUndoable(controls: Controls, undoables: readonly Undoable[]): { readonly counting: Counting | null; readonly start: (key: string, action: string, input: object) => void; readonly undo: () => void } {
	const timers = useTimers();
	const counting = countingOf(controls, undoables);
	const leaving = useRef({ send: controls.send, undoables });
	leaving.current = { send: controls.send, undoables };
	useEffect(() => () => {
		for (const undoable of leaving.current.undoables) leaving.current.send(undoable.key);
	}, []);
	return {
		counting,
		start: (key, action, input) => {
			if (counting === null) controls.hold(key, action, input, timers, UNDO_MS);
		},
		undo: () => {
			if (counting !== null) controls.undo(counting.key);
		},
	};
}
