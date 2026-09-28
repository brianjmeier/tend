import { useState } from "react";
import {
	IntakeChoice,
	IntakeField,
	IntakeGrid,
	IntakeInput,
	type IntakePrefill,
	IntakeText,
	Loader,
	RegionIntake,
	type RegionProps,
	StateDot,
	useContextView,
} from "tend/kit";

import type { WorkerRegion } from "./controller";

/** The row the sent goal keeps while its spawn is in flight (h8): pulsing
 *  dot · the goal · 'starting', until a row with that goal arrives or the
 *  action refuses (ledger 138 a). */
export function StartingRow({ goal }: { readonly goal: string }) {
	return (
		<div
			aria-busy="true"
			data-starting={goal}
			className="grid h-[38px] grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-[10px] border-b border-line pl-3 pr-2"
		>
			<StateDot state="working" />
			<span className="truncate text-row-title font-medium text-ink">{goal}</span>
			{/* The spawn in flight wears the leaf beside its word (kit Loader). */}
			<span className="flex items-center gap-2 text-note text-muted">
				<Loader size="sm" label="starting" />
				starting
			</span>
		</div>
	);
}

export function NewWorker({
	dispatch,
	onSent,
	openRequest,
}: {
	readonly dispatch: RegionProps["dispatch"];
	/** The goal just sent — the page keeps it as a starting row. */
	readonly onSent: (goal: string) => void;
	/** The empty state's + press bumps it (ledger 140). */
	readonly openRequest: number;
}) {
	const context = useContextView();
	const region = context.draw as WorkerRegion | null;
	const repositories = region?.repositories ?? [];
	const where = region?.machine ?? "the context's machine";
	const [goal, setGoal] = useState("");
	const [model, setModel] = useState("");
	const [repository, setRepository] = useState<string>(region?.defaultRepository ?? (repositories.length === 1 ? repositories[0]! : ""));
	const [mode, setMode] = useState<"conversation" | "isolated" | "shared">(repositories.length === 0 ? "conversation" : "isolated");
	/* Delegate… from a shape (h4): the goal is the box's text and the shape
	   links at spawn — the daemon's SpawnLink rides the action's input. */
	const [link, setLink] = useState<IntakePrefill["link"]>();
	const onRequest = (prefill: IntakePrefill | undefined) => {
		if (prefill?.prompt !== undefined) setGoal(prefill.prompt);
		setLink(prefill?.link);
	};
	return (
		<RegionIntake
			label="New worker"
			submitLabel="Start worker"
			submitIcon="bolt"
			canSubmit={goal.trim().length > 0 && (mode === "conversation" || repository !== "")}
			openRequest={openRequest}
			onRequest={onRequest}
			onSubmit={() => {
				const sent = goal.trim();
				const modelRoute = model.trim();
				return dispatch("delegate", {
					role: "frontline",
					goal: sent,
					workspace: mode === "conversation" ? { mode: "conversation" } : { mode, repository, branch: "main" },
					...(modelRoute.length === 0 ? {} : { model: modelRoute }),
					...(link === undefined ? {} : { link }),
				}).then(() => {
					setGoal("");
					setModel("");
					setLink(undefined);
					onSent(sent);
				});
			}}
		>
			<IntakeField label="Goal">
				<IntakeText value={goal} autoFocus onInput={setGoal} />
			</IntakeField>
			<IntakeGrid>
				<IntakeField label="Workspace">
					<IntakeChoice
						value={mode === "conversation" ? "Conversation · no checkout" : mode === "isolated" ? "Main · fresh clone" : "Main · shared checkout"}
						options={[
							{ label: "Conversation · no checkout", value: "conversation" },
							...(repositories.length === 0 ? [] : [
								{ label: "Main · fresh clone", value: "isolated" },
								{ label: "Main · shared checkout", value: "shared" },
							]),
						]}
						onChoose={(value) => setMode(value === "shared" || value === "isolated" ? value : "conversation")}
					/>
				</IntakeField>
				{mode === "conversation" ? null : <IntakeField label="Repository">
				<IntakeChoice
					value={repository || "Choose repository"}
					icon="git"
					options={repositories.map((name) => ({ label: name, value: name }))}
					onChoose={setRepository}
				/>
				</IntakeField>}
				<IntakeField label="Model">
					<IntakeInput
						value={model}
						placeholder="provider/model · blank uses selected program default"
						mono
						onInput={setModel}
					/>
				</IntakeField>
				<IntakeField label="Where">
					<IntakeChoice value={where} options={[{ label: where, value: where }]} onChoose={() => {}} />
				</IntakeField>
			</IntakeGrid>
		</RegionIntake>
	);
}
