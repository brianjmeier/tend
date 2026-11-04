import { stationIoFixture } from "../testing/station-io";
import { expect, test } from "bun:test";

import type { ManagedCommandRunner } from "./managed-command";
import { pricedAt } from "../testing/cheap-model";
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
	const profile = createWorkflowProfile({ ...settings, namingModel }, stationIoFixture().io);
	const namer = profile.models.naming(profile.models.cheap(runner, pricedAt([])));

	expect(await namer.name({ goal: "interactive", items: conversation })).toEqual({ title: "Plan the data import preview", settled: true, trouble: null });
	expect(commands).toBe(0);
	expect(createWorkflowProfile({ ...settings, namingModel }, stationIoFixture().io).models.naming()).toBeDefined();
});

test("an explicit naming model uses pi through the configured command runner", async () => {
	const commands: string[][] = [];
	const runner: ManagedCommandRunner = {
		run: async (argv) => {
			commands.push([...argv]);
			return { exitCode: 0, stdout: '{"action": "Preview the data import", "ticket": null, "clear": true}\n', stderr: "" };
		},
	};
	const model = "litellm/fireworks/global/deepseek-v4-1-flash";
	const profile = createWorkflowProfile({ ...settings, namingModel: model }, stationIoFixture().io);
	const namer = profile.models.naming(profile.models.cheap(runner, pricedAt([model])));

	expect(await namer.name({ goal: "interactive", items: conversation })).toEqual({ title: "Preview the data import", settled: true, trouble: null });
	expect(commands).toHaveLength(1);
	expect(commands[0]?.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
	expect(commands[0]?.[4]).toBe(model);
});

test("a naming model that answers with a bare title instead of JSON still names, and leaves the name open for a later hour", async () => {
	const runner: ManagedCommandRunner = { run: async () => ({ exitCode: 0, stdout: "Title: Data Import Preview.\n", stderr: "" }) };
	const model = "litellm/fireworks/global/deepseek-v4-1-flash";
	const profile = createWorkflowProfile({ ...settings, namingModel: model }, stationIoFixture().io);
	const namer = profile.models.naming(profile.models.cheap(runner, pricedAt([model])));

	expect(await namer.name({ goal: "interactive", items: conversation })).toEqual({ title: "Data Import Preview", settled: false, trouble: null });
});

test("a guided model in the workflow settings reaches the profile, its effort with it; none set leaves guided picks off", () => {
	expect(createWorkflowProfile({ ...settings, guidedModel: "cheap/flash", guidedThinkingLevel: "low" }, stationIoFixture().io).models.guided).toEqual({ model: "cheap/flash", thinkingLevel: "low" });
	expect(createWorkflowProfile({ ...settings, guidedModel: "cheap/flash" }, stationIoFixture().io).models.guided).toEqual({ model: "cheap/flash", thinkingLevel: null });
	expect(createWorkflowProfile(settings, stationIoFixture().io).models.guided).toBeNull();
	expect(createWorkflowProfile({ ...settings, guidedModel: " " }, stationIoFixture().io).models.guided).toBeNull();
});

test("every program a station launches carries the Caras export skill beside Tend's own", () => {
	const machine = createWorkflowProfile(settings, stationIoFixture().io).execution.authoring.machine(true);
	const programs = [machine.agent!, ...(machine.agents ?? [])];
	expect(programs.map((program) => program.id).sort()).toEqual(["claude-code", "codex", "opencode", "pi"]);
	for (const program of programs) expect(Object.keys(program.skills ?? {})).toEqual(expect.arrayContaining(["tend", "tend-pages", "caras-export"]));
});
