#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REQUIRED_REMOTE_DEVBOX_FLOW_IDS = [
	"board-load",
	"working-context-start",
	"detach-reattach",
	"upload-send-refs",
	"remote-file-preview-diff",
];

const DEFAULT_REMOTE_STATE_DIR = "~/.pi/tend";
const DEFAULT_BRANCH = "main";
const BOOLEAN_FLAGS = new Set(["json", "strict", "write"]);
const FIELD_LABELS = {
	target: "SSH target",
	remoteStateDir: "Remote state dir",
	repoUrl: "Repo URL",
	localFile: "Local upload file",
};

export function buildSmokePlan(input = {}) {
	const config = normalizeConfig(input);
	const missingRequired = requiredFields(config)
		.filter((field) => !config[field])
		.map((field) => FIELD_LABELS[field] ?? field);

	return {
		generatedAt: new Date().toISOString(),
		evidenceDir: config.evidenceDir,
		config,
		missingRequired,
		readyForRemoteRun: missingRequired.length === 0,
		configSnippet: buildRendererConfigSnippet(config),
		flows: buildFlows({ config }),
	};
}

export function renderSmokePlanMarkdown(plan) {
	const lines = [
		"# Remote Devbox E2E Smoke Run",
		"",
		`Generated: ${plan.generatedAt}`,
		`Evidence directory: ${plan.evidenceDir}`,
		"",
		"## Config",
		"",
		`- SSH target: ${plan.config.target || "<missing>"}`,
		`- Remote state dir: ${plan.config.remoteStateDir || "<missing>"}`,
		`- Repo URL: ${plan.config.repoUrl || "<missing>"}`,
		`- Branch: ${plan.config.branch}`,
		`- Local upload file: ${plan.config.localFile || "<missing>"}`,
		"",
	];

	if (plan.missingRequired.length > 0) {
		lines.push("## Missing Required Inputs", "", ...plan.missingRequired.map((field) => `- ${field}`), "");
	}

	lines.push(
		"## Remote Profile + Renderer Config",
		"",
		`Set the SSH transport in the app: click \`+ Remote\`, enter target \`${plan.config.target || "<ssh-target>"}\` and remote state dir \`${plan.config.remoteStateDir || DEFAULT_REMOTE_STATE_DIR}\`, then Add remote. It persists across reloads and overrides Local.`,
		"",
		"Then paste the remaining knobs (no in-app UI yet) in the Tauri devtools console before pressing Refresh:",
		"",
		"```js",
		plan.configSnippet,
		"```",
		"",
		"## Checklist",
		"",
	);

	for (const flow of plan.flows) {
		lines.push(`### ${flow.title}`, "", `Flow ID: \`${flow.id}\``, "", "Steps:");
		lines.push(...flow.steps.map((step, index) => `${index + 1}. ${step}`));
		lines.push("", "Expected evidence:");
		lines.push(...flow.evidence.map((item) => `- [ ] ${item}`));
		if (flow.commands.length > 0) {
			lines.push("", "Helpful commands:", "", "```bash", ...flow.commands, "```");
		}
		lines.push("");
	}

	lines.push(
		"## Result",
		"",
		"- [ ] Passed",
		"- [ ] Failed",
		"- [ ] Blocked before reaching the remote devbox",
		"",
		"Notes:",
		"",
	);

	return `${lines.join("\n")}\n`;
}

export function parseSmokeArgs(argv, env = process.env) {
	const args = {};
	for (let index = 0; index < argv.length; index += 1) {
		const raw = argv[index];
		if (!raw.startsWith("--")) {
			throw new Error(`Unexpected argument: ${raw}`);
		}
		const [flag, inlineValue] = raw.split("=", 2);
		const key = flag.slice(2);
		if (BOOLEAN_FLAGS.has(key)) {
			args[key] = true;
			continue;
		}
		const value = inlineValue ?? argv[index + 1];
		if (value == null || value.startsWith("--")) {
			throw new Error(`Missing value for ${flag}`);
		}
		args[key] = value;
		if (inlineValue == null) index += 1;
	}
	return configFromArgs(args, env);
}

function normalizeConfig(input) {
	const evidenceDir = input.evidenceDir || path.join(os.tmpdir(), "tend-remote-devbox-e2e", runId());
	return {
		target: stringValue(input.target),
		remoteStateDir: stringValue(input.remoteStateDir) || DEFAULT_REMOTE_STATE_DIR,
		repoUrl: stringValue(input.repoUrl),
		branch: stringValue(input.branch) || DEFAULT_BRANCH,
		localFile: stringValue(input.localFile),
		evidenceDir,
		strict: Boolean(input.strict),
		write: Boolean(input.write),
		json: Boolean(input.json),
	};
}

function configFromArgs(args, env) {
	return {
		target: args.target ?? env.TEND_SMOKE_TARGET,
		remoteStateDir: args["remote-state-dir"] ?? env.TEND_SMOKE_REMOTE_STATE_DIR,
		repoUrl: args["repo-url"] ?? env.TEND_SMOKE_REPO_URL,
		branch: args.branch ?? env.TEND_SMOKE_BRANCH,
		localFile: args["local-file"] ?? env.TEND_SMOKE_LOCAL_FILE,
		evidenceDir: args["evidence-dir"] ?? env.TEND_SMOKE_EVIDENCE_DIR,
		strict: args.strict,
		write: args.write,
		json: args.json,
	};
}

function buildFlows({ config }) {
	return [
		{
			id: "board-load",
			title: "Board loads remote Pi context state",
			steps: [
				"Start the local Tauri shell with `npm run app:dev`.",
				"Paste the renderer config snippet into devtools and press Refresh.",
				"Confirm the board shows remote contexts and session cards from the devbox state.",
			],
			evidence: [
				"Screenshot or snapshot of the board after Refresh.",
				"Connection status is Live, not Blocked.",
				"Remote board JSON includes the same context/session count shown in the app.",
			],
			commands: [
				sshCommand(config, `export PATH="$HOME/.local/bin:$PATH"; command -v tend && PI_TEND_HOME=${shellQuote(config.remoteStateDir)} tend board --json`),
			],
		},
		{
			id: "working-context-start",
			title: "Working Context starts against the selected branch",
			steps: [
				`Set the New Flight branch to ${config.branch}.`,
				"Click Start on Working Context.",
				"Confirm the app focuses the new or reused session.",
			],
			evidence: [
				"Focused Session title shows a Working Context session.",
				"Session metadata includes the selected branch.",
				`Remote workspace origin is ${config.repoUrl || "<repo-url>"}.`,
				"Remote workspace path exists on the devbox.",
			],
			commands: [
				sshCommand(config, "export PATH=\"$HOME/.local/bin:$PATH\"; tend list --json || tend board --json"),
				sshCommand(config, `test "$(git -C '<session.workspacePath>' remote get-url origin)" = ${shellQuote(config.repoUrl || "<repo-url>")}`),
				sshCommand(config, "test -d '<session.workspacePath>' && git -C '<session.workspacePath>' branch --show-current"),
			],
		},
		{
			id: "detach-reattach",
			title: "Detach and reattach keep the Pi session alive",
			steps: [
				"Wait for terminal output after the session attaches.",
				"Click Back to board.",
				"Open the same session card again.",
				"Confirm prior terminal scrollback appears and the session PID did not intentionally close.",
			],
			evidence: [
				"Board is visible after Back to board.",
				"Session card remains running or attached in the background.",
				"Reopened terminal shows scrollback from before detach.",
			],
			commands: [
				sshCommand(config, "ps -ef | rg 'pi --session|node.*pi|bun.*pi' || true"),
			],
		},
		{
			id: "upload-send-refs",
			title: "Local file upload lands in the remote workspace and sends refs",
			steps: [
				`Drag ${config.localFile || "<local file>"} onto the focused session.`,
				"Confirm the upload tray shows a workspace-relative `uploads/...` path.",
				"Click Send refs and confirm the terminal receives the uploaded file reference.",
			],
			evidence: [
				"Upload tray row with relative path and no laptop absolute path.",
				"Remote workspace contains the uploaded file under `uploads/`.",
				"Terminal transcript includes the sent file reference.",
			],
			commands: [
				sshCommand(config, "find '<session.workspacePath>/uploads' -maxdepth 1 -type f -print"),
			],
		},
		{
			id: "remote-file-preview-diff",
			title: "Remote file preview and diff preview work",
			steps: [
				"Open Workspace Files in the focused session and refresh.",
				"Preview a small text file from the remote workspace.",
				"Create or reuse a remote workspace change, then click Refresh in Changes.",
			],
			evidence: [
				"Workspace Files lists remote files.",
				"File Preview shows text content and size metadata.",
				"Changes panel shows file totals and a diff hash for the remote workspace.",
			],
			commands: [
				sshCommand(config, "git -C '<session.workspacePath>' status --short"),
				sshCommand(config, "git -C '<session.workspacePath>' diff --stat HEAD"),
			],
		},
	];
}

function buildRendererConfigSnippet(config) {
	// SSH transport is set via the in-app `+ Remote` profile selector. Only the
	// knobs without an in-app UI remain as console config.
	return [
		`window.TEND_WORKING_REPO_URL = ${JSON.stringify(config.repoUrl || "<repo-url>")};`,
		`window.TEND_REVIEW_BASE_REF = "origin/${config.branch || DEFAULT_BRANCH}";`,
	].join("\n");
}

function requiredFields(config) {
	const fields = ["target", "remoteStateDir", "repoUrl", "localFile"];
	if (config.strict) return fields;
	return fields.filter((field) => field !== "localFile");
}

function stringValue(value) {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function sshCommand(config, remoteCommand) {
	const target = config.target || "<ssh-target>";
	return `ssh ${shellQuote(target)} ${shellQuote(remoteCommand)}`;
}

function shellQuote(value) {
	const text = String(value);
	if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(text)) return text;
	return `'${text.replaceAll("'", "'\"'\"'")}'`;
}

function runId() {
	return new Date().toISOString().replace(/[^0-9A-Za-z]+/g, "-").replace(/^-|-$/g, "");
}

function printHelp() {
	console.log(`Usage: node scripts/smoke-remote-devbox.mjs [options]

Options:
  --target <ssh-target>                  SSH target for the devbox
  --remote-state-dir <path>              Remote Pi Tend state dir
  --repo-url <url>                       Repo URL used by the Working Context run
  --branch <name>                        Branch to select in Working Context (default: main)
  --local-file <path>                    Local file to drag/drop for upload proof
  --evidence-dir <path>                  Directory for generated run sheet
  --write                                Write checklist.md to the evidence dir
  --strict                               Require the local upload file input too
  --json                                 Print the structured plan as JSON

Environment fallbacks use TEND_SMOKE_* names, for example TEND_SMOKE_TARGET.`);
}

async function main() {
	try {
		if (process.argv.includes("--help") || process.argv.includes("-h")) {
			printHelp();
			return;
		}
		const config = parseSmokeArgs(process.argv.slice(2));
		const plan = buildSmokePlan(config);
		if (config.strict && plan.missingRequired.length > 0) {
			throw new Error(`Missing required inputs: ${plan.missingRequired.join(", ")}`);
		}
		if (config.write) {
			mkdirSync(plan.evidenceDir, { recursive: true });
			writeFileSync(path.join(plan.evidenceDir, "checklist.md"), renderSmokePlanMarkdown(plan));
		}
		if (config.json) {
			console.log(JSON.stringify(plan, null, 2));
		} else {
			console.log(renderSmokePlanMarkdown(plan));
		}
	} catch (error) {
		console.error(error?.message ?? String(error));
		process.exitCode = 1;
	}
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
	await main();
}
