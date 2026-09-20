import { useState } from "react";
import {
	IntakeChoice,
	IntakeField,
	IntakeGrid,
	type IntakePrefill,
	IntakeText,
	Loader,
	RegionIntake,
	type RegionProps,
	StateDot,
	useContextView,
} from "tend/kit";

import { workerIntakeProfile } from "./intake-profile";

/** The repositories the delegate action accepts (its schema's enum; the
 *  list itself lives in a file the view bundle may not reach — ledger). */
const intakeProfile = workerIntakeProfile();
const REPOSITORIES = intakeProfile.repositories;
const defaultRepository = intakeProfile.repository;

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
	const modelLabel = context.defaults?.model?.modelId ?? "default";
	const where = intakeProfile.machine ?? "the context's machine";
	const [goal, setGoal] = useState("");
	const [repository, setRepository] = useState<string>(defaultRepository);
	const [mode, setMode] = useState<"isolated" | "shared">("isolated");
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
			canSubmit={goal.trim().length > 0}
			openRequest={openRequest}
			onRequest={onRequest}
			onSubmit={() => {
				const sent = goal.trim();
				return dispatch("delegate", {
					role: "frontline",
					goal: sent,
					workspace: { mode, repository, branch: "main" },
					...(link === undefined ? {} : { link }),
				}).then(() => {
					setGoal("");
					setLink(undefined);
					onSent(sent);
				});
			}}
		>
			<IntakeField label="Goal">
				<IntakeText value={goal} autoFocus onInput={setGoal} />
			</IntakeField>
			<IntakeGrid>
				<IntakeField label="Repository">
					<IntakeChoice
						value={repository}
						icon="git"
						options={REPOSITORIES.map((name) => ({ label: name, value: name }))}
						onChoose={setRepository}
					/>
				</IntakeField>
				<IntakeField label="Branch">
					<IntakeChoice
						value={mode === "isolated" ? "main · fresh clone" : "main · shared checkout"}
						options={[
							{ label: "main · fresh clone", value: "isolated" },
							{ label: "main · shared checkout", value: "shared" },
						]}
						onChoose={(value) => setMode(value === "shared" ? "shared" : "isolated")}
					/>
				</IntakeField>
				<IntakeField label="Model">
					<IntakeChoice value={modelLabel} options={[{ label: modelLabel, value: modelLabel }]} onChoose={() => {}} />
				</IntakeField>
				<IntakeField label="Where">
					<IntakeChoice value={where} options={[{ label: where, value: where }]} onChoose={() => {}} />
				</IntakeField>
			</IntakeGrid>
		</RegionIntake>
	);
}
