import { useState } from "react";
import { Banner, Chip, EmptyState, Plate, Press, type RegionProps } from "tend/kit";

import type { OgidocDraw, SessionRow } from "./controller";
import { messageOf } from "./lib/errors";

const NOT_YET_DRAWN: OgidocDraw = { sessions: [] };

type Pressing = (action: string, input: Record<string, unknown>, key: string) => void;

const Session = ({ session, busy, press }: { session: SessionRow; busy: string | null; press: Pressing }) => {
	const idle = busy === null;
	const name = { name: session.name };
	return (
		<div className="px-2 py-1 flex flex-col gap-1">
			<div className="flex items-center gap-2">
				<Chip mono>{session.name}</Chip>
				<span className="text-note truncate">{session.turn}</span>
				<span className="flex-1" />
				{session.stopped ? (
					<Press kind="primary" size="sm" disabled={!idle} onClick={() => press("startAgain", name, `${session.name}:again`)}>Start again</Press>
				) : (
					<>
						<Press kind="primary" size="sm" disabled={!idle || session.working || session.done} onClick={() => press("handToAgent", name, `${session.name}:pass`)}>Hand to the agent</Press>
						<Press kind="quiet" size="sm" disabled={!idle || !session.canUndo} onClick={() => press("undo", name, `${session.name}:undo`)}>Undo last turn</Press>
						<Press kind="quiet" size="sm" disabled={!idle || !session.done} onClick={() => press("finish", name, `${session.name}:finish`)}>Finish</Press>
						<Press kind="quiet" size="sm" disabled={!idle || session.working} onClick={() => press("stop", name, `${session.name}:stop`)}>Stop</Press>
					</>
				)}
			</div>
			{session.stopped ? null : session.choices.map((choice) => (
				<div key={choice.id} className="flex items-center gap-2 pl-4 text-note">
					<span className="text-muted">Choice {choice.id}</span>
					{choice.options.map((option, index) => (
						<Press key={index} kind={index === choice.current ? "primary" : "quiet"} size="sm" disabled={!idle || session.working} onClick={() => press(index === choice.current ? "settle" : "choose", index === choice.current ? { ...name, choice: choice.id } : { ...name, choice: choice.id, option: index + 1 }, `${session.name}:${choice.id}`)}>
							{index === choice.current ? `Keep: ${option}` : option}
						</Press>
					))}
				</div>
			))}
			<span className="text-note text-muted truncate">{session.repo}</span>
		</div>
	);
};

export default function OgidocView({ draw, dispatch }: RegionProps<OgidocDraw>) {
	const [busy, setBusy] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const press: Pressing = (action, input, key) => {
		setBusy(key);
		setFailure(null);
		void dispatch(action, input).catch((refused: unknown) => setFailure(messageOf(refused))).finally(() => setBusy(null));
	};
	const { sessions } = draw ?? NOT_YET_DRAWN;
	return (
		<div className="px-2 pb-2 flex flex-col gap-2">
			{failure === null ? null : <Banner tone="lost">{failure}</Banner>}
			{sessions.length === 0 ? (
				<EmptyState icon="pencil">No Ogidoc session. Start one from a conversation with Start an Ogidoc session.</EmptyState>
			) : (
				<div>
					<Plate label="Sessions" count={sessions.length} />
					{sessions.map((session) => <Session key={session.name} session={session} busy={busy} press={press} />)}
				</div>
			)}
		</div>
	);
}
