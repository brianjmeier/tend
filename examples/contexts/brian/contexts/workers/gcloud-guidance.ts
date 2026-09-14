import type { AgentProgram } from "tend";

import { withExtension } from "./board-guidance";
import { GCLOUD_AUTH_EXTENSION_SOURCE } from "./lib/gcloud-auth";

/** The gcloud sign-in tools ride beside the skills: one launch file, one `--extension`. */
export const withGcloudAuth = (agent: AgentProgram): AgentProgram =>
	withExtension(agent, "brian-worker-gcloud-auth.ts", GCLOUD_AUTH_EXTENSION_SOURCE);
