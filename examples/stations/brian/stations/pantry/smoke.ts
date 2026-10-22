import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { monorepo } from "./lib/database-adapters/monorepo";
import { linesOf } from "./lib/text";
import { realStationIo } from "./lib/station-io";
import { NEEDS, apiOf, type DatabaseConnect, type Need } from "./lib/pantry-protocol";
import { createSupabaseDriver, NEED_OF, PROJECT_LABEL, prepareWorkdir, preflightOf, supabaseDigest } from "./kinds/supabase";

const USAGE = "bun run stations/pantry/smoke.ts <checkout>/supabase [--cli <supabase>] [--during <command run in the checkout on the auth database>]";
const FIRST_BLOCK = 40;
const SAMPLE_MS = 5_000;
const MIB = 1024 ** 2;
const BINARY: Record<string, number> = { B: 1, KiB: 1024, MiB: MIB, GiB: 1024 ** 3 };

const io = realStationIo(process.env);
const runner = io.commands({ manage: async (start) => start().result });

const argument = (name: string): string | null => {
	const at = process.argv.indexOf(name);
	return at === -1 ? null : process.argv[at + 1] ?? null;
};

const source = process.argv[2];
if (source === undefined || source.startsWith("--")) throw new Error(USAGE);
const cli = argument("--cli") ?? "supabase";
const during = argument("--during");
const driver = createSupabaseDriver(runner, { cli, wait: io.wait });

const timed = async <T>(work: () => Promise<T>): Promise<{ value: T; seconds: number }> => {
	const started = io.clock.now();
	const value = await work();
	return { value, seconds: (io.clock.now() - started) / 1000 };
};

const memoryOf = async (project: string): Promise<number> => {
	const ids = linesOf((await runner.run(["docker", "ps", "-q", "--filter", `label=${PROJECT_LABEL}=${project}`])).stdout);
	if (ids.length === 0) return 0;
	const stats = linesOf((await runner.run(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", ...ids], { timeoutMs: 60_000 })).stdout);
	return stats.reduce((sum, line) => {
		const used = /^([\d.]+)\s*([KMG]?i?B)/.exec(line.trim());
		return used === null ? sum : sum + Number(used[1]) * (BINARY[used[2]!] ?? 1);
	}, 0);
};

const healthOf = async (connect: DatabaseConnect): Promise<string> => {
	if (connect.needs === "db") return "db only";
	const headers = { apikey: connect.anonKey };
	const [auth, rest] = await Promise.all([fetch(`${connect.apiUrl}/auth/v1/health`, { headers }), fetch(`${connect.apiUrl}/rest/v1/`, { headers })]);
	return `/auth/v1/health ${auth.status}, /rest/v1/ ${rest.status}`;
};

const templatesOf = (config: string): string[] =>
	[...config.matchAll(/^\s*\[auth\.email\.template\.([a-z_]+)\][^[]*?^\s*content_path\s*=/gm)].map((match) => match[1]!);

const servedTemplates = async (project: string, connect: DatabaseConnect): Promise<string> => {
	if (connect.needs === "db") return "no templates";
	const templates = templatesOf(await readFile(join(source!, "config.toml"), "utf8"));
	const answers = await Promise.all(templates.map(async (name) => ({ name, answer: await runner.run(["docker", "exec", `supabase_kong_${project}`, "wget", "-q", "-O", "/dev/null", `http://127.0.0.1:8088/email/${name}.html`]) })));
	const refused = answers.filter(({ answer }) => answer.exitCode !== 0);
	if (refused.length > 0) throw new Error(`Kong did not serve the email templates GoTrue reads: ${refused.map(({ name, answer }) => `/email/${name}.html ${answer.stderr.trim()}`).join(", ")}`);
	return `${answers.length} email templates served`;
};

const root = await mkdtemp(join(tmpdir(), "pantry-smoke-"));
const projects: { workdir: string; project: string }[] = [];
try {
	const problem = await preflightOf(source);
	if (problem !== null) throw new Error(problem);
	const version = (await driver.cliVersion()).trim();
	const golden = { workdir: join(root, "golden"), project: "pantry-smoke-golden" };
	projects.push(golden);
	await prepareWorkdir(source, golden.workdir, golden.project, FIRST_BLOCK);
	const built = await timed(() => driver.buildGolden(golden.workdir, golden.project));
	console.log(`golden of ${(await supabaseDigest(source)).slice(0, 12)} on CLI ${version}: built in ${built.seconds.toFixed(1)} s, image ${built.value.image}`);
	for (const [index, needs] of NEEDS.entries()) {
		const lease = { workdir: join(root, needs), project: `pantry-smoke-${needs}` };
		projects.push(lease);
		await prepareWorkdir(source, lease.workdir, lease.project, FIRST_BLOCK + 1 + index);
		const cloned = await timed(() => driver.cloneVolume({ project: golden.project, image: built.value.image }, lease.project));
		const started = await timed(() => driver.bringUp(lease.workdir, lease.project, { needs }));
		const idle = await memoryOf(lease.project);
		console.log(`${needs}: copy ${cloned.seconds.toFixed(1)} s, start ${started.seconds.toFixed(1)} s, idle ${(idle / MIB).toFixed(0)} MiB (asks ${(NEED_OF[needs].bytes / MIB).toFixed(0)} MiB), ${await healthOf(started.value)}, API ${apiOf(started.value) ?? "none"}`);
		if (needs === "auth") console.log(`${needs}: ${await servedTemplates(lease.project, started.value)}`);
		if (needs === "auth" && during !== null) await measuredDuring(lease.project, started.value, needs);
	}
} finally {
	for (const { workdir, project } of projects.reverse()) await driver.stop(workdir, project, { keepData: false }).catch((error: unknown) => console.error(`could not stop ${project}: ${String(error)}`));
	await rm(root, { recursive: true, force: true });
	console.log(`removed ${projects.length} smoke stacks and ${root}`);
}

async function measuredDuring(project: string, connect: DatabaseConnect, needs: Need): Promise<void> {
	const env = Object.fromEntries(monorepo.values(connect));
	const child = Bun.spawn(["sh", "-c", during!], { cwd: dirname(source!), env: { ...process.env, ...env }, stdout: "inherit", stderr: "inherit" });
	let peak = 0;
	let exited = false;
	const exit = child.exited.then((code) => { exited = true; return code; });
	while (!exited) {
		peak = Math.max(peak, await memoryOf(project));
		await Promise.race([exit, io.wait(SAMPLE_MS)]);
	}
	console.log(`${needs} during "${during}": exit ${await exit}, peak ${(peak / MIB).toFixed(0)} MiB (asks ${(NEED_OF[needs].bytes / MIB).toFixed(0)} MiB)`);
}
