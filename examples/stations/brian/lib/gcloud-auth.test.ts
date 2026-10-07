import { spawn } from "node:child_process";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { secretAskOf } from "tend";
import { GCLOUD_AUTH_EXTENSION_SOURCE } from "./gcloud-auth";

const FAKE_GCLOUD = `#!/bin/sh
printf '%s\\n' "$*" >> "$GCLOUD_CALLS"
case "$*" in
  *revoke*) echo "Revoked credentials."; exit 0 ;;
esac
if [ "$GCLOUD_ON_GCE" = "1" ]; then
  echo "You are running on a Google Compute Engine virtual machine." >&2
  echo "Your credentials may be visible to others with access to this" >&2
  echo "virtual machine. Are you sure you want to authenticate with" >&2
  echo "your personal account?" >&2
  echo "" >&2
  printf 'Do you want to continue (Y/n)?  ' >&2
  read continue
  printf '%s\\n' "$continue" >> "$GCLOUD_CONTINUES"
  [ "$continue" = "Y" ] || exit 1
fi
echo "Go to the following link in your browser, and complete the sign-in prompts:" >&2
echo "" >&2
if [ "$GCLOUD_SPLIT_ADDRESS" = "1" ]; then
  printf '    https://accounts.google.com/o/oauth2/' >&2
  sleep 0.03
  echo 'auth?client_id=fake&redirect_uri=x' >&2
else
  echo "    https://accounts.google.com/o/oauth2/auth?client_id=fake&redirect_uri=x" >&2
fi
echo "" >&2
printf 'Once finished, enter the verification code provided in your browser: ' >&2
read code
printf '%s\\n' "$code" >> "$GCLOUD_CODES"
if [ "$code" = "good-code" ]; then
  echo "You are now logged in as [brian@example.com]."
  exit 0
fi
echo "ERROR: (gcloud.auth.login) invalid_grant: Bad Request" >&2
exit 1
`;

type Tool = {
	name: string;
	description: string;
	promptGuidelines?: string[];
	parameters: { properties: Record<string, unknown>; required: string[] };
	execute: (id: string, params: Record<string, unknown>, signal: undefined, onUpdate: undefined, ctx: unknown) => Promise<{ content: { text: string }[] }>;
};

const ui = (script: { confirm?: boolean[]; input?: (string | undefined)[] }) => {
	const asked: { method: string; title: string; second: string }[] = [];
	const confirms = [...(script.confirm ?? [])];
	const inputs = [...(script.input ?? [])];
	return {
		asked,
		ctx: {
			hasUI: true,
			ui: {
				confirm: async (title: string, message: string) => {
					asked.push({ method: "confirm", title, second: message });
					return confirms.shift() ?? false;
				},
				input: async (title: string, placeholder: string) => {
					asked.push({ method: "input", title, second: placeholder });
					return inputs.shift();
				},
			},
		},
	};
};

let directory: string;
let tools: Record<string, Tool>;
let calls: string;
let codes: string;

const read = (path: string): string[] => {
	try {
		return require("node:fs").readFileSync(path, "utf8").trim().split("\n").filter((line: string) => line !== "");
	} catch {
		return [];
	}
};

beforeAll(async () => {
	directory = mkdtempSync(join(tmpdir(), "tend-gcloud-auth-"));
	const bin = join(directory, "bin");
	require("node:fs").mkdirSync(bin);
	writeFileSync(join(bin, "gcloud"), FAKE_GCLOUD);
	chmodSync(join(bin, "gcloud"), 0o755);
	calls = join(directory, "calls");
	codes = join(directory, "codes");
	const environment = { PATH: `${bin}:/usr/bin:/bin`, GCLOUD_CALLS: calls, GCLOUD_CODES: codes };
	const source = join(directory, "gcloud-auth.ts");
	writeFileSync(source, GCLOUD_AUTH_EXTENSION_SOURCE);
	const extension = (await import(source)).registerGcloudAuth as (pi: { registerTool: (tool: Tool) => void }, io: { spawn: typeof spawn; environment: Readonly<Record<string, string>> }) => void;
	tools = {};
	extension({ registerTool: (tool) => { tools[tool.name] = tool; } }, { spawn, environment });
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

const reset = () => {
	rmSync(calls, { force: true });
	rmSync(codes, { force: true });
};

describe("the gcloud sign-in extension", () => {
	test("registers the two ask_ tools, the scope on the sign-in and the guidelines that make the agent name it", () => {
		expect(Object.keys(tools).sort()).toEqual(["ask_gcloud_auth", "ask_gcloud_revoke"]);
		const auth = tools.ask_gcloud_auth!;
		expect(auth.parameters.required).toEqual(["mode", "scope"]);
		expect(auth.promptGuidelines?.join("\n")).toMatch(/scope.*promise/i);
		expect(auth.promptGuidelines?.join("\n")).toMatch(/ask_gcloud_revoke/);
		expect(tools.ask_gcloud_revoke!.parameters.required).toEqual(["mode"]);
	});

	test("deny: the agent is told in one sentence, and gcloud never runs", async () => {
		reset();
		const { ctx, asked } = ui({ confirm: [false] });
		const result = await tools.ask_gcloud_auth!.execute("c1", { mode: "login", scope: "read gs://acme-staging-uploads in acme-staging; no writes" }, undefined, undefined, ctx);
		expect(result.content[0]!.text).toMatch(/denied/);
		expect(asked).toHaveLength(1);
		expect(asked[0]!.second).toContain("Scope: read gs://acme-staging-uploads");
		expect(read(calls)).toEqual([]);
	});

	test("allow: gcloud starts without a browser, the secret ask wears its address, the code goes to gcloud alone, the agent hears who is signed in", async () => {
		reset();
		const { ctx, asked } = ui({ confirm: [true], input: ["good-code"] });
		const result = await tools.ask_gcloud_auth!.execute("c2", { mode: "login", scope: "read gs://acme-staging-uploads in acme-staging; no writes" }, undefined, undefined, ctx);
		expect(read(calls)).toEqual(["auth login --no-launch-browser"]);
		const secret = asked[1]!;
		expect(secret.method).toBe("input");
		expect(secretAskOf(secret.second)).toEqual({ open: "https://accounts.google.com/o/oauth2/auth?client_id=fake&redirect_uri=x" });
		expect(read(codes)).toEqual(["good-code"]);
		const text = result.content[0]!.text;
		expect(text).toMatch(/^Authenticated \(login\) as brian@example\.com\./);
		expect(text).toContain("ask_gcloud_revoke");
		expect(text).not.toContain("good-code");
	});

	test("application-default rides the same dance with its own arguments", async () => {
		reset();
		const { ctx } = ui({ confirm: [true], input: ["good-code"] });
		const result = await tools.ask_gcloud_auth!.execute("c3", { mode: "application-default", scope: "run the ingest script against project acme-staging, read-only" }, undefined, undefined, ctx);
		expect(read(calls)).toEqual(["auth application-default login --no-launch-browser"]);
		expect(result.content[0]!.text).toMatch(/^Authenticated \(application-default\)/);
	});

	test("a sign-in URL split across process output chunks is handed to Tend only when complete", async () => {
		const splitTools: Record<string, Tool> = {};
		const { registerGcloudAuth } = await import(join(directory, "gcloud-auth.ts"));
		registerGcloudAuth({ registerTool: (tool: Tool) => { splitTools[tool.name] = tool; } }, {
			spawn,
			environment: { PATH: `${join(directory, "bin")}:/usr/bin:/bin`, GCLOUD_CALLS: calls, GCLOUD_CODES: codes, GCLOUD_SPLIT_ADDRESS: "1" },
		});
		const { ctx, asked } = ui({ confirm: [true], input: ["good-code"] });
		await splitTools.ask_gcloud_auth!.execute("split", { mode: "login", scope: "read objects in project acme-staging; no writes" }, undefined, undefined, ctx);
		expect(secretAskOf(asked[1]!.second)?.open).toBe("https://accounts.google.com/o/oauth2/auth?client_id=fake&redirect_uri=x");
	});

	test("on a Compute Engine machine gcloud's continue question is answered, so the address still reaches Tend", async () => {
		reset();
		const continues = join(directory, "continues");
		const gceTools: Record<string, Tool> = {};
		const { registerGcloudAuth } = await import(join(directory, "gcloud-auth.ts"));
		registerGcloudAuth({ registerTool: (tool: Tool) => { gceTools[tool.name] = tool; } }, {
			spawn,
			environment: { PATH: `${join(directory, "bin")}:/usr/bin:/bin`, GCLOUD_CALLS: calls, GCLOUD_CODES: codes, GCLOUD_ON_GCE: "1", GCLOUD_CONTINUES: continues },
		});
		const { ctx, asked } = ui({ confirm: [true], input: ["good-code"] });
		const result = await gceTools.ask_gcloud_auth!.execute("gce", { mode: "login", scope: "read objects in project acme-staging; no writes" }, undefined, undefined, ctx);
		expect(read(continues)).toEqual(["Y"]);
		expect(secretAskOf(asked[1]!.second)?.open).toBe("https://accounts.google.com/o/oauth2/auth?client_id=fake&redirect_uri=x");
		expect(read(codes)).toEqual(["good-code"]);
		expect(result.content[0]!.text).toMatch(/^Authenticated \(login\) as brian@example\.com\./);
	});

	test("a refused code asks whether to try again: yes starts gcloud over, no stops — never authenticated by mistake", async () => {
		reset();
		const again = ui({ confirm: [true, true], input: ["bad-code", "good-code"] });
		const retried = await tools.ask_gcloud_auth!.execute("c4", { mode: "login", scope: "list the buckets of project acme-staging; nothing else" }, undefined, undefined, again.ctx);
		expect(read(calls)).toEqual(["auth login --no-launch-browser", "auth login --no-launch-browser"]);
		expect(read(codes)).toEqual(["bad-code", "good-code"]);
		expect(again.asked.map((ask) => ask.method)).toEqual(["confirm", "input", "confirm", "input"]);
		expect(again.asked[2]!.second).toContain("invalid_grant");
		expect(retried.content[0]!.text).toMatch(/^Authenticated/);

		reset();
		const stopped = ui({ confirm: [true, false], input: ["bad-code"] });
		const result = await tools.ask_gcloud_auth!.execute("c5", { mode: "login", scope: "list the buckets of project acme-staging; nothing else" }, undefined, undefined, stopped.ctx);
		expect(result.content[0]!.text).toMatch(/^Not authenticated/);
		expect(result.content[0]!.text).not.toContain("bad-code");
	});

	test("a cancelled code field stops the sign-in; without a UI nobody can answer", async () => {
		reset();
		const cancelled = ui({ confirm: [true], input: [undefined] });
		const result = await tools.ask_gcloud_auth!.execute("c6", { mode: "login", scope: "list the buckets of project acme-staging; nothing else" }, undefined, undefined, cancelled.ctx);
		expect(result.content[0]!.text).toMatch(/^Not authenticated: the sign-in was cancelled/);
		expect(read(codes)).toEqual([]);

		const noUi = await tools.ask_gcloud_auth!.execute("c7", { mode: "login", scope: "list the buckets of project acme-staging; nothing else" }, undefined, undefined, { hasUI: false, ui: {} });
		expect(noUi.content[0]!.text).toMatch(/^Not authenticated/);
	});

	test("revoke confirms, then runs the mode's revoke; a kept credential says so", async () => {
		reset();
		const yes = ui({ confirm: [true] });
		const revoked = await tools.ask_gcloud_revoke!.execute("c8", { mode: "application-default" }, undefined, undefined, yes.ctx);
		expect(read(calls)).toEqual(["auth application-default revoke --quiet"]);
		expect(revoked.content[0]!.text).toMatch(/^Revoked \(application-default\)/);

		reset();
		const no = ui({ confirm: [false] });
		const kept = await tools.ask_gcloud_revoke!.execute("c9", { mode: "login" }, undefined, undefined, no.ctx);
		expect(read(calls)).toEqual([]);
		expect(kept.content[0]!.text).toMatch(/still authenticated/);
	});
});
