import { local, ssh, skillNameOf, type AgentProgram, type Skills } from "tend";
import { agentProgramsFor, withSkills } from "tend/agents";

import type { WorkflowProfile } from "./lib/workflow-profile";
import { collaborationGuidance } from "./collaboration-guidance";
import { monitorGuidance, piMonitorGuidance } from "./monitor-guidance";
import { ogimapGuidance, type OgimapMode } from "./ogimap/guidance";
import { gcloudGuidance } from "./gcloud-guidance";
import { pantryGuidance } from "./pantry-guidance";
import { prGuidance } from "./pr-guidance";
import { projectGuidance } from "./project-guidance";
import { withPathFront } from "./supabase-shim";
import { stationChangeGuidance } from "./station-change-guidance";

const skillsNamed = (sources: readonly string[]): Skills =>
	Object.fromEntries(sources.map((source) => {
		const name = skillNameOf(source);
		if (name === undefined) throw new Error("A Workers skill needs a name in its frontmatter.");
		return [name, source];
	}));

export const workerSkillsOf = (providers: Pick<WorkflowProfile["providers"], "pantry" | "gcloudAuth" | "ogimap">, backlog: string, program: string): Skills => {
	const map = ogimapGuidance(providers.ogimap);
	return skillsNamed([program === "pi" ? piMonitorGuidance : monitorGuidance, collaborationGuidance, stationChangeGuidance, prGuidance, projectGuidance(backlog), ...(providers.pantry ? [pantryGuidance] : []), ...(providers.gcloudAuth ? [gcloudGuidance] : []), ...(map === null ? [] : [map])]);
};

export const guidedMachine = (profile: WorkflowProfile) => {
	const base = profile.execution.authoring.machine(true);
	if (!base.agent) return base;
	const { providers } = profile;
	const backlog = profile.state.stationId("backlog");
	const taught = (program: AgentProgram): AgentProgram => {
		const skilled = withSkills(program, workerSkillsOf(providers, backlog, program.id));
		return providers.pantry ? withPathFront(skilled) : skilled;
	};
	const agent = taught(base.agent);
	const agents = agentProgramsFor(base).filter((program) => program.id !== agent.id).map(taught);
	if (base.transport === "local") return local({ terminal: base.terminal, agent, agents });
	return ssh({ host: base.host, terminal: base.terminal, agent, agents });
};
