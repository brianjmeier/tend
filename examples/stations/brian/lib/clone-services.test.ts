/**
 * What a Worker started in its clone ends with it. A `supabase start` or a
 * `docker compose up` in the checkout runs outside the Worker's process
 * group, so archive never reached it: seven stacks of a dozen containers
 * outlived their Workers on the devbox, and Docker re-created their mount
 * points as root after the clone was gone. A project label is not an
 * owner, though — Supabase's `project_id` and Compose's default name
 * (`checkout`) repeat across clones — so a stack goes whole only when
 * nothing of it reaches into another place the person works in.
 */

import { describe, expect, test } from "bun:test";

import type { ManagedCommandOptions, ManagedCommandRunner } from "./managed-command";
import { dropServiceData, stopServicesIn } from "./clone-services";

/** An archive whose clone goes: stop, then drop what is the clone's alone. */
const releaseServicesIn = async (runner: ManagedCommandRunner, directory: string, home: string): Promise<string[]> => {
	const { stopped, dataOf } = await stopServicesIn(runner, directory, home);
	await dropServiceData(runner, dataOf);
	return stopped;
};

const HOME = "/home/brian";
const SLOT = `${HOME}/.local/state/tend/workers/workspaces/slot-a`;
const OTHER = `${HOME}/.local/state/tend/workers/workspaces/slot-b`;

type Container = { id: string; binds?: string[]; volumes?: string[]; labels?: Record<string, string> };

const docker = (containers: Container[], resources: Record<string, string[]> = {}, inspectExit = 0) => {
	const calls: string[][] = [];
	const standing = new Set(containers.map((each) => each.id));
	const runner: ManagedCommandRunner = {
		run: async (argv: readonly string[], _options?: ManagedCommandOptions) => {
			calls.push([...argv]);
			const [, verb, ...rest] = argv;
			if (verb === "ps") return { exitCode: 0, stdout: containers.map((each) => each.id).join("\n"), stderr: "" };
			if (verb === "inspect") {
				const asked = containers.filter((each) => rest.includes(each.id) && standing.has(each.id));
				return {
					exitCode: inspectExit,
					stdout: JSON.stringify(asked.map((each) => ({
						Id: each.id,
						Mounts: [...(each.binds ?? []).map((Source) => ({ Type: "bind", Source })), ...(each.volumes ?? []).map((Name) => ({ Type: "volume", Name, Source: `/var/lib/docker/volumes/${Name}/_data` }))],
						Config: { Labels: each.labels ?? null },
					}))),
					stderr: inspectExit === 0 ? "" : "Error: No such object: gone",
				};
			}
			if (verb === "rm") for (const id of rest.filter((word) => word !== "-f")) standing.delete(id);
			if ((verb === "volume" || verb === "network") && rest[0] === "ls") {
				const filter = rest[rest.indexOf("--filter") + 1]!;
				return { exitCode: 0, stdout: (resources[`${verb} ${filter}`] ?? []).join("\n"), stderr: "" };
			}
			return { exitCode: 0, stdout: "", stderr: "" };
		},
	};
	return { runner, calls, removals: () => calls.filter((call) => call.includes("rm")).map((call) => call.join(" ")) };
};

const supabase = (id: string) => ({ "com.docker.compose.project": id, "com.supabase.cli.project": id });
const resourcesOf = (id: string) => ({
	[`volume label=com.supabase.cli.project=${id}`]: [`supabase_db_${id}`],
	[`network label=com.supabase.cli.project=${id}`]: [`supabase_network_${id}`],
});

describe("releasing what runs in a clone", () => {
	test("a stack the clone started goes whole — its containers, volumes and network — and system mounts like the docker socket do not make it anyone else's", async () => {
		const d = docker(
			[
				{ id: "db", volumes: ["supabase_db_the5432"], labels: supabase("the5432") },
				{ id: "studio", binds: [`${SLOT}/checkout/supabase/snippets`], labels: supabase("the5432") },
				{ id: "vector", binds: ["/var/run/docker.sock"], labels: supabase("the5432") },
				{ id: "other", binds: [`${OTHER}/checkout/supabase/snippets`], labels: supabase("live") },
				{ id: "loose", binds: [`${SLOT}/checkout/docker/nginx.conf`] },
			],
			resourcesOf("the5432"),
		);
		expect(await releaseServicesIn(d.runner, SLOT, HOME)).toEqual(["the5432", "loose"]);
		expect(d.removals()).toEqual([
			"docker rm -f db studio vector",
			"docker rm -f loose",
			"docker volume rm supabase_db_the5432",
			"docker network rm supabase_network_the5432",
		]);
	});

	test("a stack another clone or Brian's own checkout started keeps running: only this clone's containers go, and the stack's volumes stay while any of it stands", async () => {
		const d = docker(
			[
				{ id: "db", volumes: ["supabase_db_theo"], labels: supabase("theo") },
				{ id: "studio", binds: [`${HOME}/dev/theo/supabase/snippets`], labels: supabase("theo") },
				{ id: "functions", binds: [`${SLOT}/checkout/supabase/functions`], labels: supabase("theo") },
			],
			resourcesOf("theo"),
		);
		expect(await releaseServicesIn(d.runner, SLOT, HOME)).toEqual(["functions"]);
		expect(d.removals()).toEqual(["docker rm -f functions"]);
	});

	test("two clones' `docker compose up` share the project name `checkout`: archiving one leaves the other's containers, volumes and network", async () => {
		const compose = { "com.docker.compose.project": "checkout" };
		const d = docker(
			[
				{ id: "web-a", binds: [`${SLOT}/checkout/web`], labels: compose },
				{ id: "web-b", binds: [`${OTHER}/checkout/web`], labels: compose },
			],
			{ "volume label=com.docker.compose.project=checkout": ["checkout_data"], "network label=com.docker.compose.project=checkout": ["checkout_default"] },
		);
		expect(await releaseServicesIn(d.runner, SLOT, HOME)).toEqual(["web-a"]);
		expect(d.removals()).toEqual(["docker rm -f web-a"]);
	});

	test("a slot whose name prefixes another's is not the other slot", async () => {
		const d = docker([{ id: "twin", binds: [`${SLOT}-2/checkout/supabase`], labels: supabase("twin") }]);
		expect(await releaseServicesIn(d.runner, SLOT, HOME)).toEqual([]);
		expect(d.removals()).toEqual([]);
	});

	test("a container that exits between the listing and the inspect does not refuse the archive", async () => {
		const d = docker([{ id: "studio", binds: [`${SLOT}/checkout/supabase/snippets`], labels: supabase("the5432") }], resourcesOf("the5432"), 1);
		expect(await releaseServicesIn(d.runner, SLOT, HOME)).toEqual(["the5432"]);
	});

	test("stopped for an archive whose clone is kept, a stack's containers go and its data stays, named so a later delete can drop it", async () => {
		const d = docker(
			[
				{ id: "db", volumes: ["supabase_db_the5432"], labels: supabase("the5432") },
				{ id: "studio", binds: [`${SLOT}/checkout/supabase/snippets`], labels: supabase("the5432") },
			],
			resourcesOf("the5432"),
		);
		expect(await stopServicesIn(d.runner, SLOT, HOME)).toEqual({ stopped: ["the5432"], dataOf: ["the5432"] });
		expect(d.removals()).toEqual(["docker rm -f db studio"]);
		await dropServiceData(d.runner, ["the5432"]);
		expect(d.removals()).toEqual(["docker rm -f db studio", "docker volume rm supabase_db_the5432", "docker network rm supabase_network_the5432"]);
	});

	test("a stack still partly standing elsewhere names no data of its own", async () => {
		const d = docker(
			[
				{ id: "studio", binds: [`${HOME}/dev/theo/supabase/snippets`], labels: supabase("theo") },
				{ id: "functions", binds: [`${SLOT}/checkout/supabase/functions`], labels: supabase("theo") },
			],
			resourcesOf("theo"),
		);
		expect(await stopServicesIn(d.runner, SLOT, HOME)).toEqual({ stopped: ["functions"], dataOf: [] });
	});

	test("with no containers, or no docker at all, there is nothing to release", async () => {
		expect(await releaseServicesIn(docker([]).runner, SLOT, HOME)).toEqual([]);
		const absent: ManagedCommandRunner = { run: async () => { throw new Error("docker: command not found"); } };
		expect(await releaseServicesIn(absent, SLOT, HOME)).toEqual([]);
	});
});
