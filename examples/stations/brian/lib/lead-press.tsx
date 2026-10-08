import { useState } from "react";
import { Press, type RegionStage } from "tend/kit";

import { messageOf } from "./errors";

type Dispatch = (action: string, input: object) => Promise<unknown>;

const sessionIdOf = (answer: unknown): string | null => {
	const sessionId = (answer as { sessionId?: unknown } | null)?.sessionId;
	return typeof sessionId === "string" ? sessionId : null;
};

export function LeadPress({ dispatch, stage, label, title }: { readonly dispatch: Dispatch; readonly stage: RegionStage; readonly label: string; readonly title: string }) {
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const open = async () => {
		setBusy(true);
		setFailure(null);
		try {
			const sessionId = sessionIdOf(await dispatch("lead", {}));
			if (sessionId !== null) stage.openSession?.(sessionId, "beside");
		} catch (error) {
			setFailure(messageOf(error));
		} finally {
			setBusy(false);
		}
	};
	return (
		<span data-lead="" className="inline-flex items-center gap-2 whitespace-nowrap">
			<Press kind="quiet" size="sm" icon="sparkles" busy={busy} title={title} onClick={() => void open()}>
				{label}
			</Press>
			{failure === null ? null : <span role="alert" className="text-note text-red">{failure}</span>}
		</span>
	);
}
