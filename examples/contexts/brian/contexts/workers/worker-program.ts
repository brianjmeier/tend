import { local, ssh } from "tend";

import { withBoardGuidance } from "./board-guidance";
import { withGcloudAuth } from "./gcloud-guidance";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { withMonitorGuidance } from "./monitor-guidance";
import { withTendGuidance } from "./tend-guidance";
import { withWorkflowGuidance } from "./workflow-guidance";

/** The profile's machine with the Worker's program taught its skills, and the gcloud extension when the station's sign-in switch is on; a machine with no agent is left as it is. */
export const guidedMachine = (profile: WorkflowProfile) => {
	const base = profile.execution.machine();
	if (!base.agent) return base;
	const taught = withTendGuidance(withWorkflowGuidance(withMonitorGuidance(withBoardGuidance(base.agent))));
	const agent = profile.providers.gcloudAuth ? withGcloudAuth(taught) : taught;
	if (base.transport === "local") return local({ terminal: base.terminal, agent });
	return ssh({ host: base.host, terminal: base.terminal, agent });
};
