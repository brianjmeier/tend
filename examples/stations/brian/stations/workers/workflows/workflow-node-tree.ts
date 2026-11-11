import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { WorkflowMachineAuthoring } from "../lib/workflow-machine-authoring";
import { MONITOR_ACTIONS, prSessionActions } from "../lib/worker-capabilities";

const NODE_VERBS = ["next", "leave", "delegate", "database", "releaseDatabase", ...MONITOR_ACTIONS] as const;

type NodeTree = { readonly stationId: string; readonly title: string; readonly home: string; readonly prs: string };
type NodeMachineSource = ReturnType<WorkflowMachineAuthoring["materializeNodeMachine"]>;

export const nodeTreeSource = (node: NodeTree, machine: NodeMachineSource): string => {
	const operations = [...NODE_VERBS.map((verb) => `actions.${node.home}.${verb}`), ...prSessionActions(node.prs)];
	return [
		'import { defineStation } from "tend";',
		...machine.imports,
		"",
		"export default defineStation({",
		`\tid: ${JSON.stringify(node.stationId)},`,
		`\ttitle: ${JSON.stringify(node.title)},`,
		'\ticon: "shapes",',
		'\tstarterBoard: "blank",',
		'\tchildRoles: [],',
		`\tmachine: ${machine.expression},`,
		"\tsessionCapabilities: {",
		`\t\tforSession: () => [{ resources: ["@action"], operations: ${JSON.stringify(operations)} }],`,
		"\t},",
		"});",
		"",
	].join("\n");
};

export const writeNodeTree = (directory: string, node: NodeTree, authoring: WorkflowMachineAuthoring): void => {
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, "tend.station.ts"), nodeTreeSource(node, authoring.materializeNodeMachine(directory)));
};
