import { stationIoFixture } from "../testing/station-io";
import { expect, test } from "bun:test";

import type { ManagedCommandRunner } from "./managed-command";
import { createWorkflowProfile } from "./workflow-profile";

const conversation = [{ role: "user", parts: [{ kind: "text", text: "Plan the data import preview." }] }];
const settings = { machine: "local", repositories: [], gcloudAuth: false, tunnels: false };

test.each(["", " \t\n "])("a blank naming model (%j) names from the conversation without starting a command", async (namingModel) => {
	let commands = 0;
	const runner: ManagedCommandRunner = {
		run: async () => {
			commands += 1;
			throw new Error("A blank naming model must not start pi.");
		},
	};
	const namer = createWorkflowProfile({ ...settings, namingModel }, stationIoFixture().io).models.naming(runner);

	expect(await namer.name({ goal: "interactive", items: conversation })).toBe("user: Plan the data import preview");
	expect(commands).toBe(0);
	expect(createWorkflowProfile({ ...settings, namingModel }, stationIoFixture().io).models.naming()).toBeDefined();
});

test("an explicit naming model uses pi through the configured command runner", async () => {
	const commands: string[][] = [];
	const runner: ManagedCommandRunner = {
		run: async (argv) => {
			commands.push([...argv]);
			return { exitCode: 0, stdout: "Data Import Preview\n", stderr: "" };
		},
	};
	const model = "litellm/openai/us/gpt-5.6-luna";
	const namer = createWorkflowProfile({ ...settings, namingModel: model }, stationIoFixture().io).models.naming(runner);

	expect(await namer.name({ goal: "interactive", items: conversation })).toBe("Data Import Preview");
	expect(commands).toHaveLength(1);
	expect(commands[0]?.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
	expect(commands[0]?.[4]).toBe(model);
});
