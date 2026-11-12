import type { Ask } from "./lib/asks";
import type { ScheduledSend } from "./lib/scheduled-sends";
import type { SavedCodeFacts } from "./code-facts";
import type { MonitorFacts } from "./monitors/monitor-facts";
import type { WorkersProjection } from "./lib/worker-delegation";
import type { FolderRecord } from "./folders/worker-folders";
import type { WorkersFiled } from "./worker-filing";

export type {
	WorkerCard,
	WorkerGroup,
	WorkerState,
	WorkerSummary,
	WorkersProjection,
	WorkspaceChoice,
} from "./lib/worker-delegation";
export type { WorkerRole } from "./lib/worker-roster";

export type WorkersDraw = WorkersProjection & {
	login?: string;
	monitors?: MonitorFacts;
	saved?: SavedCodeFacts;
	handoffs?: Readonly<Record<string, string>>;
};

export type WorkerRegion = WorkersDraw & Partial<WorkersFiled> & {
	folders?: FolderRecord;
	asks?: readonly Ask[];
	repositories?: readonly string[];
	defaultRepository?: string;
	machine?: string;
	scheduledSends?: readonly ScheduledSend[];
	backlog: string;
};
