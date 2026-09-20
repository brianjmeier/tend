import { useState, type MouseEvent } from "react";
import {
	ageOf,
	Chip,
	EmptyState,
	IntakeField,
	Plate,
	Press,
	RegionIntake,
	type RegionProps,
	Row,
	useNow,
	useSessionAffordances,
} from "tend/kit";

import { quietly } from "./lib/errors";

/**
 * Shells on the Stage 2 kit (h5): every session is a terminal, one row each
 * (dot · name · word · age · hover verbs); 'Open shell' is an intake like
 * every other + — its action takes no fields, so the card shows the one
 * fact it acts on (the machine) and its press opens the shell.
 */

type ShellSession = RegionProps["sessions"][number];

const stateOf = (session: ShellSession) => (session.alive ? ("settled" as const) : ("resting" as const));

export default function ShellsView({ sessions, dispatch, stage }: RegionProps) {
	const now = useNow();
	const affordances = useSessionAffordances();
	const [renaming, setRenaming] = useState<{ readonly id: string; readonly value: string } | null>(null);
	/* The empty state's + opens the same intake (h8, ledger 140). */
	const [openRequest, setOpenRequest] = useState(0);
	const commitRename = () => {
		if (renaming === null) return;
		const session = sessions.find((candidate) => candidate.id === renaming.id);
		const name = renaming.value.trim();
		setRenaming(null);
		if (session === undefined || affordances === undefined || name.length === 0) return;
		void quietly(affordances.rename(session, name));
	};
	const editingOf = (session: ShellSession) =>
		renaming === null || renaming.id !== session.id
			? undefined
			: {
					value: renaming.value,
					onInput: (value: string) => setRenaming({ id: session.id, value }),
					onCommit: commitRename,
					onCancel: () => setRenaming(null),
				};
	return (
		<>
			<RegionIntake
				label="Open shell"
				submitLabel="Open shell"
				submitIcon="terminal"
				openRequest={openRequest}
				onSubmit={() => dispatch("open-shell", {})}
			>
				<IntakeField label="Machine">
					<span>
						<Chip>Devbox</Chip>
					</span>
				</IntakeField>
			</RegionIntake>
			{sessions.length === 0 ? (
				<EmptyState
					icon="terminal"
					verb={
						<Press kind="primary" size="sm" icon="plus" onClick={() => setOpenRequest((held) => held + 1)}>
							Open shell
						</Press>
					}
				>
					No shells open
				</EmptyState>
			) : (
				<div className="px-2 pb-2">
					<Plate label="Shells" count={sessions.length} className="sticky top-0 z-[1] bg-surface" />
					{sessions.map((session) => {
						const state = stateOf(session);
						return (
							<div
								key={session.id}
								onClickCapture={(event) => {
									if (!event.metaKey) return;
									event.stopPropagation();
									event.preventDefault();
									stage.openSession?.(session.id, "tab");
								}}
							>
								<Row
									name={session.displayName.length > 0 ? session.displayName : session.id}
									state={state}
									word={state}
									age={ageOf(session.createdAt ?? null, now)}
									chips={[session.machine]}
									{...(renaming?.id === session.id
										? {
												editing: {
													value: renaming.value,
													onInput: (value: string) => setRenaming({ id: session.id, value }),
													onCommit: commitRename,
													onCancel: () => setRenaming(null),
												},
											}
										: {})}
									onOpen={() => stage.openSession?.(session.id, "replace")}
									onRename={() => setRenaming({ id: session.id, value: session.displayName })}
									onOpenBeside={() => stage.openSession?.(session.id, "beside")}
									onMore={(event: MouseEvent<HTMLButtonElement>) =>
										stage.sessionMenu?.(session.id, { x: event.clientX, y: event.clientY })
									}
								/>
							</div>
						);
					})}
				</div>
			)}
		</>
	);
}

export const present = () => ({});
