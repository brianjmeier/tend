
import { useState } from "react";
import { useSessionAffordances, type TendBoardSession } from "tend/kit";

import { quietly } from "./errors";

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
		renamingId: renaming === null ? null : renaming.id,
		begin: (id: string, value: string) => setRenaming({ id, value }),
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
