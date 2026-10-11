import type { DeskProps } from "tend/kit";

import type { WorkerCard, WorkerRegion } from "./controller";
import { PiConversationTool, PiConversationToolBody } from "./conversation-pi";
import { NEW_WORKER_DESK, NewWorkerDesk } from "./new-worker";

export function Desk(props: DeskProps<WorkerRegion, WorkerCard>) {
	return props.staged === NEW_WORKER_DESK ? <NewWorkerDesk {...props} /> : null;
}

export const conversation = { Tool: PiConversationTool, ToolBody: PiConversationToolBody }
