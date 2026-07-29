import { describe, expect, test } from "bun:test";

import {
	buildPiPersonalSubscriptionLaunch,
	createPiPersonalSubscriptionContextBuilderAdapter,
	LLM_CREDENTIAL_ENVIRONMENT_VARIABLES,
} from "./profile";

describe("Pi personal-subscription profile", () => {
	test("builds a shell-free launch that keeps user extensions and adds Tend explicitly", () => {
		const launch = buildPiPersonalSubscriptionLaunch({
			sessionId: "session/42",
			sessionRoot: "/var/tend/pi-sessions",
			initialPrompt: "Investigate the failing test.",
			themes: {
				light: "/profiles/tend/tend-paper.json",
				dark: "/profiles/tend/tend-paper-dark.json",
			},
			extensions: {
				tend: "/profiles/tend/pi-extension.ts",
			},
		});

		expect(launch.executable).toBe("/usr/bin/env");
		expect(launch.args.slice(0, LLM_CREDENTIAL_ENVIRONMENT_VARIABLES.length * 2)).toEqual(
			LLM_CREDENTIAL_ENVIRONMENT_VARIABLES.flatMap((name) => ["-u", name]),
		);
		expect(launch.args).toContain("PI_MODEL_PROFILE=personal-subscription");
		const systemPrompt = launch.args[launch.args.indexOf("--append-system-prompt") + 1];
		expect(systemPrompt).toContain("Tend teammate");
		expect(launch.args).toContain("openai-codex/gpt-5.4");
		expect(launch.args).toContain("high");
		expect(launch.args).not.toContain("--no-extensions");
		expect(launch.args).not.toContain("--no-themes");
		expect(launch.args).toContain("/var/tend/pi-sessions/id-session%2F42");
		expect(launch.args).toEqual(
			expect.arrayContaining([
				"--extension",
				"/profiles/tend/pi-extension.ts",
				"--theme",
				"/profiles/tend/tend-paper.json",
				"--theme",
				"/profiles/tend/tend-paper-dark.json",
			]),
		);
		expect(systemPrompt).toContain(
			"Perform assigned work in this session",
		);
		expect(systemPrompt).toContain(
			"only when the user explicitly asks",
		);
		expect(systemPrompt).toContain(
			"a context's session-creation command",
		);
		expect(launch.args.at(-1)).toContain("Investigate the failing test.");
		expect(JSON.stringify(launch)).not.toMatch(/Worker|pull request|\bPR\b/);
	});

	test("scrubs provider, Vertex, Google, Azure, and AWS credential variables", () => {
		expect(LLM_CREDENTIAL_ENVIRONMENT_VARIABLES).toEqual(
			expect.arrayContaining([
				"OPENAI_API_KEY",
				"ANTHROPIC_API_KEY",
				"GEMINI_API_KEY",
				"GOOGLE_APPLICATION_CREDENTIALS",
				"GOOGLE_CLOUD_PROJECT",
				"VERTEX_AI_PROJECT",
				"VERTEX_API_KEY",
				"AZURE_OPENAI_API_KEY",
				"AWS_ACCESS_KEY_ID",
				"AWS_SECRET_ACCESS_KEY",
				"AWS_SESSION_TOKEN",
			]),
		);
	});

	test("does not inject an agent prompt when the caller requests an interactive session", () => {
		const launch = buildPiPersonalSubscriptionLaunch({
			sessionId: "manual-worker",
			sessionRoot: "/var/tend/pi-sessions",
			extensions: { tend: "/profiles/tend/pi-extension.ts" },
		});
		const sessionDirectoryIndex = launch.args.indexOf("--session-dir");
		const systemPrompt = launch.args[launch.args.indexOf("--append-system-prompt") + 1];

		expect(launch.args.slice(sessionDirectoryIndex + 1)).toEqual([
			"/var/tend/pi-sessions/id-manual-worker",
		]);
		expect(systemPrompt).toContain("Tend teammate");
	});

	test("keeps dot session identities inside the configured history root", () => {
		const extensions = {
			tend: "/profiles/tend/pi-extension.ts",
		};
		for (const sessionId of [".", ".."] as const) {
			const launch = buildPiPersonalSubscriptionLaunch({
				sessionId,
				sessionRoot: "/var/tend/pi-sessions",
				extensions,
			});
			const sessionDirectory = launch.args[launch.args.indexOf("--session-dir") + 1];
			expect(sessionDirectory).toBe(`/var/tend/pi-sessions/id-${sessionId}`);
		}
	});

	test("provides the production Context Builder through the same personal profile", () => {
		// The adapter is told its session root — the daemon sidecar derives it
		// from the registry path — so the test owns the root outright.
		const launch = createPiPersonalSubscriptionContextBuilderAdapter({
			sessionRoot: "/stub/state/context-builder/sessions",
		}).launch({
			initialPrompt: "Build a context.",
		});

		expect(launch.executable).toBe("/usr/bin/env");
		expect(launch.args).toContain("openai-codex/gpt-5.4");
		expect(launch.args).toContain(
			`${process.env.HOME}/.config/tend/profiles/pi-personal-subscription/pi-extension.ts`,
		);
		expect(launch.args).toContain(
			`${process.env.HOME}/.config/tend/profiles/pi-personal-subscription/tend-paper.json`,
		);
		expect(launch.args).toContain(
			`${process.env.HOME}/.config/tend/profiles/pi-personal-subscription/tend-paper-dark.json`,
		);
		expect(launch.args.at(-1)).toContain("Build a context.");
		expect(launch.args[launch.args.indexOf("--session-dir") + 1]).toBe(
			"/stub/state/context-builder/sessions/id-context-builder",
		);
	});
});
