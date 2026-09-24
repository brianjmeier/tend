import { useState } from "react";
import { EmptyState, IntakeField, IntakeInput, type IntakePrefill, Plate, Press, RegionIntake, type RegionProps, Row, useNow } from "tend/kit";

/* AG-03 proof: the Chats station's page — its + is an intake (one field,
   the conversation's name), so the start picker Tend adds to every intake
   stands in it; the rows are the conversations, one line each. Delegate…
   from a box on one of its conversations' boards opens the same intake
   with the box's words as the name and the shape linked at spawn. */

export const present = () => ({
	boardIntake: ({ session, board, shape }: { session: string; board: string; shape: { id: string; text?: string } }) => ({
		prompt: shape.text ?? "",
		link: { session, board, shape: shape.id },
	}),
});

const ageOf = (iso: string | null, now: number): string => {
	if (iso === null) return "";
	const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
	return minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 60)}h`;
};

export default function ChatsView({ sessions, dispatch, stage }: RegionProps) {
	const now = useNow();
	const [name, setName] = useState("");
	const [link, setLink] = useState<IntakePrefill["link"]>();
	const [openRequest, setOpenRequest] = useState(0);
	const onRequest = (prefill: IntakePrefill | undefined) => {
		if (prefill?.prompt !== undefined) setName(prefill.prompt);
		setLink(prefill?.link);
	};
	return (
		<>
			<RegionIntake
				label="New conversation"
				submitLabel="Start"
				submitIcon="bolt"
				openRequest={openRequest}
				onRequest={onRequest}
				onSubmit={() =>
					dispatch("new-conversation", { name, ...(link === undefined ? {} : { link }) }).then(() => {
						setName("");
						setLink(undefined);
					})
				}
			>
				<IntakeField label="Name">
					<IntakeInput value={name} placeholder="Chat" autoFocus onInput={setName} />
				</IntakeField>
			</RegionIntake>
			{sessions.length === 0 ? (
				<EmptyState
					icon="bolt"
					verb={
						<Press kind="primary" size="sm" icon="plus" onClick={() => setOpenRequest((held) => held + 1)}>
							New conversation
						</Press>
					}
				>
					No conversations yet
				</EmptyState>
			) : (
				<div className="px-2 pb-2">
					<Plate label="Conversations" count={sessions.length} className="sticky top-0 z-[1] bg-surface" />
					{sessions.map((session) => (
						<Row
							key={session.id}
							name={session.displayName.length > 0 ? session.displayName : session.id}
							state={session.alive ? "settled" : "resting"}
							word={session.alive ? "settled" : "resting"}
							age={ageOf(session.createdAt ?? null, now)}
							chips={[session.conversation?.program ?? session.machine]}
							onOpen={() => stage.openSession?.(session.id, "replace")}
							onOpenBeside={() => stage.openSession?.(session.id, "beside")}
						/>
					))}
				</div>
			)}
		</>
	);
}
