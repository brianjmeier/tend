/**
 * What a Worker started in its clone ends with it. A `supabase start` or a
 * `docker compose up` in the checkout runs outside the Worker's process
 * group, so archive never reached it: seven stacks of a dozen containers
 * outlived their Workers on the devbox, and Docker re-created their mount
 * points as root after the clone was gone.
 */

import { describe, expect, test } from "bun:test";

import type { ManagedCommandOptions, ManagedCommandRunner } from "./managed-command";
import { releaseServicesIn } from "./clone-services";

const SLOT = "/state/workers/workspaces/slot-a";

type Container = { id: string; mounts: string[]; labels?: Record<string, string> };

const docker = (containers: Container[], resources: Record<string, string[]> = {}) => {
	const calls: string[][] = [];
	const runner: ManagedCommandRunner = {
		run: async (argv: readonly string[], _options?: ManagedCommandOptions) => {
			calls.push([...argv]);
			const [, verb, ...rest] = argv;
			if (verb === "ps") return { exitCode: 0, stdout: containers.map((each) => each.id).join("\n"), stderr: "" };
			if (verb === "inspect") {
				const asked = containers.filter((each) => rest.includes(each.id));
				return { exitCode: 0, stdout: JSON.stringify(asked.map((each) => ({ Id: each.id, Mounts: each.mounts.map((Source) => ({ Source })), Config: { Labels: each.labels ?? null } }))), stderr: "" };
			}
			if ((verb === "volume" || verb === "network") && rest[0] === "ls") {
				const filter = rest[rest.indexOf("--filter") + 1]!;
				return { exitCode: 0, stdout: (resources[`${verb} ${filter}`] ?? []).join("\n"), stderr: "" };
			}
			return { exitCode: 0, stdout: "", stderr: "" };
		},
	};
	return { runner, calls, removals: () => calls.filter((call) => call.includes("rm")).map((call) => call.join(" ")) };
};

describe("releasing what runs in a clone", () => {
	test("takes down every project that mounts something inside the clone — its containers, volumes and network — and nothing else", async () => {
		const project = { "com.docker.compose.project": "the5432", "com.supabase.cli.project": "the5432" };
		const d = docker(
			[
				{ id: "db", mounts: [], labels: project },
				{ id: "studio", mounts: [`${SLOT}/checkout/supabase/snippets`], labels: project },
				{ id: "other", mounts: ["/state/workers/workspaces/slot-b/checkout/supabase/snippets"], labels: { "com.docker.compose.project": "live" } },
				{ id: "loose", mounts: [`${SLOT}/checkout/docker/nginx.conf`] },
			],
			{
				"volume label=com.docker.compose.project=the5432": [],
				"volume label=com.supabase.cli.project=the5432": ["supabase_db_the5432", "supabase_storage_the5432"],
				"network label=com.docker.compose.project=the5432": [],
				"network label=com.supabase.cli.project=the5432": ["supabase_network_the5432"],
			},
		);
		expect(await releaseServicesIn(d.runner, SLOT)).toEqual(["the5432", "loose"]);
		expect(d.removals()).toEqual([
			"docker rm -f db studio",
			"docker volume rm supabase_db_the5432 supabase_storage_the5432",
			"docker network rm supabase_network_the5432",
			"docker rm -f loose",
		]);
	});

	test("a slot whose name prefixes another's is not the other slot", async () => {
		const d = docker([{ id: "twin", mounts: [`${SLOT}-2/checkout/supabase`], labels: { "com.docker.compose.project": "twin" } }]);
		expect(await releaseServicesIn(d.runner, SLOT)).toEqual([]);
		expect(d.removals()).toEqual([]);
	});

	test("with no containers, or no docker at all, there is nothing to release", async () => {
		expect(await releaseServicesIn(docker([]).runner, SLOT)).toEqual([]);
		const absent: ManagedCommandRunner = { run: async () => { throw new Error("docker: command not found"); } };
		expect(await releaseServicesIn(absent, SLOT)).toEqual([]);
	});
});
