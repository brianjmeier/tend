import type { DeskProps } from "tend/kit";

import type { WorkerCard, WorkerRegion } from "./controller";
import { CodePage, slotOfCodePage } from "./code-page";
import { ConversationToolBody } from "./conversation-tools";
import { NEW_WORKER_DESK, NewWorkerDesk } from "./new-worker";

export function Desk(props: DeskProps<WorkerRegion, WorkerCard>) {
	if (props.staged === NEW_WORKER_DESK) return <NewWorkerDesk {...props} />;
	return slotOfCodePage(props.staged) === null ? null : <CodePage {...props} />;
}

export const conversation = { ToolBody: ConversationToolBody }
