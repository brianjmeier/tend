import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { MachineDeclaration } from "tend";

const NODE_VERBS = ["next", "leave", "delegate"] as const;

const SHIPPED_TERMINALS: Readonly<Record<string, string>> = { zellij: "zellij()", tmux: "tmux()" };

const machineSource = (machine: MachineDeclaration): string => {
	const terminal = SHIPPED_TERMINALS[machine.terminal.id];
	if (terminal === undefined) throw new Error(`Workers runs on the authored terminal "${machine.terminal.id}", which a generated workflow node cannot import; workflows need a terminal Tend ships (zellij or tmux).`);
	return machine.transport === "local" ? `local({ terminal: ${terminal} })` : `ssh({ host: ${JSON.stringify(machine.host)}, terminal: ${terminal} })`;
};

type NodeTree = { readonly stationId: string; readonly title: string; readonly home: string };

export const nodeTreeSource = (node: NodeTree, machine: MachineDeclaration): string => {
	const operations = NODE_VERBS.map((verb) => `actions.${node.home}.${verb}`);
	return [
		`import { defineStation, ${machine.transport} } from "tend";`,
		`import { ${machine.terminal.id} } from "tend/terminals";`,
		"",
		"export default defineStation({",
		`\tid: ${JSON.stringify(node.stationId)},`,
		`\ttitle: ${JSON.stringify(node.title)},`,
		'\ticon: "shapes",',
		`\tmachine: ${machineSource(machine)},`,
		"\tsessionCapabilities: {",
		`\t\tforSession: () => [{ resources: ["@action"], operations: ${JSON.stringify(operations)} }],`,
		"\t},",
		"});",
		"",
	].join("\n");
};

export const writeNodeTree = (directory: string, node: NodeTree, machine: MachineDeclaration): void => {
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, "tend.station.ts"), nodeTreeSource(node, machine));
};
