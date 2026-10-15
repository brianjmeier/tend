import { CodeModeTool, type DeskProps } from "tend/kit";

import type { WorkerCard, WorkerRegion } from "./controller";
import { ConversationToolBody } from "./conversation-tools";
import { NEW_WORKER_DESK, NewWorkerDesk } from "./new-worker";

export function Desk(props: DeskProps<WorkerRegion, WorkerCard>) {
	return props.staged === NEW_WORKER_DESK ? <NewWorkerDesk {...props} /> : null;
}

export const conversation = { Tool: CodeModeTool, ToolBody: ConversationToolBody }
