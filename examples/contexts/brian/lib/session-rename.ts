/**
 * A row's inline rename, as every page that lists sessions runs it: the
 * row being renamed and the words typed so far, the `editing` the kit's
 * row takes while it is that row, and the commit that hands the trimmed
 * name to the shell's `rename` affordance — or quietly does nothing for an
 * empty name, a session that left the board or a runtime with no hands.
 * Shells and Workers each spelled these eight lines for themselves.
 */

import { useState } from "react";
import { useSessionAffordances, type TendBoardSession } from "tend/kit";

import { quietly } from "./errors";

/** What the kit's row takes to draw its name as a field. */
export type RowEditing = {
	readonly value: string;
	readonly onInput: (value: string) => void;
	readonly onCommit: () => void;
	readonly onCancel: () => void;
};

export function useSessionRename(sessions: readonly TendBoardSession[]) {
	const affordances = useSessionAffordances();
	const [renaming, setRenaming] = useState<{ readonly id: string; readonly value: string } | null>(null);
	const commit = () => {
		if (renaming === null) return;
		const session = sessions.find((candidate) => candidate.id === renaming.id);
		const name = renaming.value.trim();
		setRenaming(null);
		if (session === undefined || affordances === undefined || name.length === 0) return;
		void quietly(affordances.rename(session, name));
	};
	return {
		/** The session being renamed, or null while none is. */
		renamingId: renaming === null ? null : renaming.id,
		/** Start renaming a session, the field holding its name as it stands. */
		begin: (id: string, value: string) => setRenaming({ id, value }),
		/** The row's `editing` while it is the one being renamed. */
		editingOf: (id: string): RowEditing | undefined =>
			renaming === null || renaming.id !== id
				? undefined
				: {
						value: renaming.value,
						onInput: (value: string) => setRenaming({ id, value }),
						onCommit: commit,
						onCancel: () => setRenaming(null),
					},
	};
}
