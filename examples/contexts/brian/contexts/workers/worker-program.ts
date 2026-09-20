import { local, ssh } from "tend";

import { withBoardGuidance } from "./board-guidance";
import { withGcloudAuth } from "./gcloud-guidance";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { withMonitorGuidance } from "./monitor-guidance";
import { withTendGuidance } from "./tend-guidance";
import { withWorkflowGuidance } from "./workflow-guidance";

/** The profile's machine with the Worker's program taught its skills and the gcloud extension; a machine with no agent is left as it is. */
export const guidedMachine = (base: ReturnType<WorkflowProfile["execution"]["machine"]>) => {
	if (!base.agent) return base;
	const agent = withGcloudAuth(withTendGuidance(withWorkflowGuidance(withMonitorGuidance(withBoardGuidance(base.agent)))));
	if (base.transport === "local") return local({ terminal: base.terminal, agent });
	return ssh({ host: base.host, terminal: base.terminal, agent });
};
