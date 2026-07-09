// contexts-runtime.mjs — durable context-session runtime
// Imported by the tools/tend CLI and by other tooling.
// No top-level await; safe to require() from CJS in Node >= 22.
"use strict";

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { appendRecord, latestCursor, makeRecord, readRecentRecords, readRecords } from "../packages/core/src/journal-core.mjs";
// One FNV for the whole JS side (fnv-core.mjs): hashText re-exports it so the
// manual session keys stay byte-identical with the extension and Rust copies.
import { fnv32Hex as hashText } from "../packages/core/src/fnv-core.mjs";

const COMMAND_NAME = "tend";
const HOME = process.env.HOME || process.env.USERPROFILE || os.homedir();
const INITIAL_CWD = process.env.PI_TEND_CALLER_CWD || process.cwd();
// A leading `~` means "relative to HOME". Node never tilde-expands env values,
// so a literal `~/.pi/tend` (e.g. the remote board echoes its state dir as
// `~/.pi/tend`, which round-trips back as PI_TEND_HOME) would resolve
// against the cwd and seed a stray `<cwd>/~/.pi/...` tree — the
// REMOTE_BOARD_FAILED / EACCES mkdir bug. Expand it to an absolute path here.
function expandHome(value) {
	if (!value) return value;
	if (value === "~") return HOME;
	if (value.startsWith("~/")) return path.join(HOME, value.slice(2));
	return value;
}
const TEND_HOME = expandHome(process.env.PI_TEND_HOME) || path.join(HOME, ".pi", "tend");
const EVENTS_DIR = path.join(TEND_HOME, "events");
const SESSIONS_DIR = path.join(TEND_HOME, "sessions");
const WORKSPACES_DIR = path.join(TEND_HOME, "workspaces");
const SCHEDULER_DIR = path.join(TEND_HOME, "scheduler");
const DEAD_LETTER_DIR = path.join(TEND_HOME, "dead-letter");
const RPC_DIR = path.join(TEND_HOME, "rpc");
const LOGS_DIR = path.join(TEND_HOME, "logs");
const FOCUS_PATH = path.join(TEND_HOME, "focus.json");
// Derive the journal dir from the SAME resolved TEND_HOME so ~ expansion and env
// timing stay consistent with the durable store (never from process.env at call time).
const JOURNAL_DIR = path.join(TEND_HOME, "journal");

// Fail-soft journal append: a journal error (e.g. an unwritable dir) must never
// break the underlying CLI mutation. makeRecord throws on a bad kind/actor; this
// swallows that too.
function journalAppend(input) {
	try {
		appendRecord(JOURNAL_DIR, makeRecord(input));
	} catch {
		// Journal is a delta stream, not the source of truth — losing a record is survivable.
	}
}

// Journal read path: journal-core's cursor semantics untouched. `since` is a
// {segment, offset} cursor (exact resume), absent (read from the start of what
// remains), or the literal "latest" — skip history and return only the cursor
// to tail from, without reading any segment.
function readJournal({ since, limit, bootstrap = false } = {}) {
	if (bootstrap) return readRecentRecords(JOURNAL_DIR, { limit });
	if (since === "latest") {
		return { records: [], cursor: latestCursor(JOURNAL_DIR), hasMore: false };
	}
	return readRecords(JOURNAL_DIR, { cursor: since, limit });
}
const CONTEXT_CODE_DIR = expandHome(process.env.PI_TEND_CODE_DIR) || path.join(HOME, ".pi", "agent", "contexts");
const WORKSPACE_REFRESH_POLICIES = new Set(["clean-only", "never"]);
const DEFAULT_MANUAL_CONTEXT_TOOLS = ["read", "grep", "find", "ls", "bash", "edit", "write", "tool_code", "subagent", "tend", "sessions", "inbox_events", "monitor_runtime", "pr-tools"];
const KIND_DIRS = {
	context: path.join(TEND_HOME, "contexts"),
	source: path.join(TEND_HOME, "sources"),
	monitor: path.join(TEND_HOME, "monitors"),
	inbox: path.join(TEND_HOME, "inboxes"),
};
const COLOR_ENABLED = process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";

function nowIso() {
	return new Date().toISOString();
}

function paint(code, value) {
	const text = String(value == null ? "" : value);
	return COLOR_ENABLED ? `\x1b[${code}m${text}\x1b[0m` : text;
}

const ui = {
	bold: (value) => paint("1", value),
	muted: (value) => paint("2", value),
	blue: (value) => paint("38;5;75", value),
	green: (value) => paint("38;5;114", value),
	red: (value) => paint("38;5;203", value),
	yellow: (value) => paint("38;5;179", value),
	slate: (value) => paint("90", value),
};

function stripAnsi(value) {
	return String(value == null ? "" : value).replace(/\x1b\[[0-9;]*m/g, "");
}

function visibleLength(value) {
	return stripAnsi(value).length;
}

function repeat(char, width) {
	return width > 0 ? char.repeat(width) : "";
}

function terminalWidth() {
	const columns = Number(process.stdout.columns || process.env.COLUMNS || 104);
	if (!Number.isFinite(columns)) return 104;
	return Math.max(columns, 80);
}

function terminalHeight() {
	const rows = Number(process.stdout.rows || process.env.LINES || 30);
	if (!Number.isFinite(rows)) return 30;
	return Math.max(rows, 18);
}

function truncate(value, width) {
	const text = String(value == null ? "" : value);
	if (width <= 0) return "";
	if (visibleLength(text) <= width) return text;
	const raw = stripAnsi(text);
	if (width <= 1) return raw.slice(0, width);
	return `${raw.slice(0, width - 1)}~`;
}

function pad(value, width) {
	const text = truncate(value, width);
	return `${text}${repeat(" ", width - visibleLength(text))}`;
}

function fitLine(left, right, width) {
	const safeRight = truncate(right, Math.max(0, width - 4));
	const remaining = width - visibleLength(left) - visibleLength(safeRight);
	if (remaining > 0) return `${left}${repeat(" ", remaining)}${safeRight}`;
	return `${truncate(left, Math.max(0, width - visibleLength(safeRight) - 1))} ${safeRight}`;
}

function sectionTitle(title, width) {
	const label = ` ${title} `;
	return ui.slate(`${label}${repeat("-", width - label.length)}`);
}

function formatAge(iso) {
	if (!iso) return "never";
	const at = Date.parse(iso);
	if (!Number.isFinite(at)) return "unknown";
	const diffSeconds = Math.max(0, Math.floor((Date.now() - at) / 1000));
	if (diffSeconds < 60) return "now";
	const minutes = Math.floor(diffSeconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 48) return `${hours}h ago`;
	return `${Math.floor(hours / 24)}d ago`;
}

function sessionPid(session) {
	return session.pid && isPidAlive(session.pid) ? String(session.pid) : "";
}

function plural(count, singular, pluralLabel = `${singular}s`) {
	return `${count} ${count === 1 ? singular : pluralLabel}`;
}

function sessionState(session) {
	const status = String(session.status || "waiting").toLowerCase();
	if (status === "focused") return "focused";
	// Activity trumps raw status for live sessions: a provider failure that
	// outlived Pi's auto-retry reads "blocked", and a finished loop the operator
	// has not looked at since reads "done" (clears when the session is focused).
	if (session.activity === "blocked" && status !== "closed" && status !== "archived" && status !== "failed") return "blocked";
	if (finishedUnseen(session) && (status === "running" || status === "waiting")) return "done";
	if (status === "running") return "running";
	if (status === "failed" || status === "blocked") return "blocked";
	if (status === "closed" || status === "archived" || status === "done") return "done";
	if (status === "paused") return "paused";
	if (status === "idle") return "idle";
	return "waiting";
}

// Finished-but-unseen: idle activity newer than the last focus (herdr's "done
// until viewed"). Mirrors the predicate in packages/core/src/rail-groups.js.
function finishedUnseen(session) {
	if (session.activity !== "idle") return false;
	const activityAt = Date.parse(String(session.lastActivityAt ?? ""));
	if (!Number.isFinite(activityAt)) return false;
	const focusedAt = Date.parse(String(session.lastFocusedAt ?? ""));
	return !Number.isFinite(focusedAt) || focusedAt < activityAt;
}

function stateText(session) {
	const state = sessionState(session);
	if (state === "focused") return ui.blue("> focused");
	if (state === "running") {
		const frame = ["-", "\\", "/", "-"][Math.floor(Date.now() / 350) % 4];
		return ui.blue(`${frame} running`);
	}
	if (state === "blocked") return "! blocked";
	if (state === "done") return "ok done";
	if (state === "paused") return "|| paused";
	if (state === "idle") return ". idle";
	return ". waiting";
}

function stateRank(session) {
	const state = sessionState(session);
	return { focused: 0, running: 1, blocked: 2, waiting: 3, paused: 4, idle: 5, done: 6 }[state] ?? 7;
}

function sessionDisplayName(session) {
	const raw = session.name && !String(session.name).includes(":") ? session.name : session.id;
	return raw || session.id || "session";
}

function sortSessionsForBoard(sessions) {
	return [...sessions].sort((a, b) => {
		const byState = stateRank(a) - stateRank(b);
		if (byState !== 0) return byState;
		return String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || ""));
	});
}

function contextRowRank(row) {
	if (row.focusedSessionId) return 0;
	if (row.id === "working") return 1;
	return 2;
}

function frameLine(content, width, focused = false) {
	const edge = focused ? ui.blue("|") : ui.slate("|");
	return `${edge} ${pad(content, width - 4)} ${edge}`;
}

function borderLine(width, focused = false) {
	const line = `+${repeat("-", Math.max(0, width - 2))}+`;
	return focused ? ui.blue(line) : ui.slate(line);
}

function dividerLine(width, focused = false) {
	const line = `| ${repeat("-", Math.max(0, width - 4))} |`;
	return focused ? ui.blue(line) : ui.slate(line);
}

function renderSessionColumns(session, innerWidth, selected) {
	const stateWidth = Math.min(11, Math.max(9, Math.floor(innerWidth * 0.26)));
	const ageWidth = 5;
	const branchWidth = Math.min(14, Math.max(8, Math.floor(innerWidth * 0.24)));
	const nameWidth = Math.max(8, innerWidth - stateWidth - ageWidth - branchWidth - 3);
	const prefix = selected ? ui.blue(">") : " ";
	const name = `${prefix}${truncate(sessionDisplayName(session), Math.max(1, nameWidth - 1))}`;
	const branch = session.branch || "main";
	const age = formatAge(session.updatedAt || session.createdAt).replace(/ ago$/, "");
	return [
		pad(name, nameWidth),
		pad(branch, branchWidth),
		pad(age, ageWidth),
		pad(stateText(session), stateWidth),
	].join(" ");
}

function renderBoardStatusLines(row, innerWidth, maxLines) {
	if (maxLines <= 0) return [];
	const output = [];
	for (const section of row.boardSections || []) {
		if (output.length >= maxLines) break;
		const title = `${section.title || "Status"}${section.count ? ` (${section.count})` : ""}`;
		output.push(ui.muted(truncate(title, innerWidth)));
		if (!section.rows?.length) {
			if (output.length < maxLines) output.push(ui.slate(truncate(section.empty || "No items", innerWidth)));
			continue;
		}
		for (const item of section.rows) {
			if (output.length >= maxLines) break;
			const fields = (item.fields || [])
				.filter((field) => field.value)
				.map((field) => (field.label ? `${field.label} ${field.value}` : field.value))
				.join(" | ");
			const state = boardStateText(item.state);
			const titlePart = item.title ? `${item.title}  ` : "";
			output.push(truncate([state, `${titlePart}${fields}`].filter(Boolean).join("  "), innerWidth));
		}
	}
	return output;
}

function renderContextBox(row, width, selected = {}) {
	const innerWidth = width - 4;
	const selectedContext = selected.type === "context" && selected.id === row.id;
	const selectedSession = selected.type === "session" && row.sessionRows.some((session) => session.id === selected.id);
	const focused = Boolean(row.focusedSessionId) || selectedContext || selectedSession;
	const statusLines = renderBoardStatusLines(row, innerWidth, 3);
	const visibleSessions = row.sessionRows.slice(0, Math.max(1, 4 - statusLines.length));
	const overflow = Math.max(0, row.sessionRows.length - visibleSessions.length);
	const title = selectedContext ? `${ui.blue(">")} ${ui.bold(row.id)}` : ui.bold(row.id);
	const header = fitLine(title, ui.muted(plural(row.sessionRows.length, "session")), innerWidth);
	const lines = [
		borderLine(width, focused),
		frameLine(header, width, focused),
		frameLine("", width, focused),
		...statusLines.map((line) => frameLine(line, width, focused)),
		statusLines.length ? dividerLine(width, focused) : undefined,
		frameLine(
			[
				pad("session", Math.max(8, innerWidth - 11 - 5 - Math.min(14, Math.max(8, Math.floor(innerWidth * 0.24))) - 3)),
				pad("branch", Math.min(14, Math.max(8, Math.floor(innerWidth * 0.24)))),
				pad("age", 5),
				pad("state", Math.min(11, Math.max(9, Math.floor(innerWidth * 0.26)))),
			].join(" "),
			width,
			focused,
		),
		dividerLine(width, focused),
	].filter(Boolean);
	for (const session of visibleSessions) {
		const active = selected.type === "session" && selected.id === session.id;
		lines.push(frameLine(renderSessionColumns(session, innerWidth, active), width, focused));
	}
	if (overflow) lines.push(frameLine(ui.muted(`+ ${plural(overflow, "more session")}`), width, focused));
	while (lines.length < 10) lines.push(frameLine("", width, focused));
	lines.push(borderLine(width, focused));
	return lines;
}

function renderGrid(boxes, columns, gapWidth) {
	const output = [];
	for (let index = 0; index < boxes.length; index += columns) {
		const row = boxes.slice(index, index + columns);
		const height = Math.max(...row.map((box) => box.length));
		for (const box of row) {
			while (box.length < height) box.push("");
		}
		for (let lineIndex = 0; lineIndex < height; lineIndex += 1) {
			output.push(row.map((box) => box[lineIndex]).join(repeat(" ", gapWidth)));
		}
		if (index + columns < boxes.length) output.push("");
	}
	return output;
}

function renderBottomRail(contextCount, sessionCount, width, fullscreen = false, message = "") {
	const left = `${contextCount} contexts / ${sessionCount} sessions`;
	const right = fullscreen
		? width < 96
			? "enter open | n new | q"
			: "arrows move | enter open | n new run | c create context | r refresh | q"
		: width < 96
			? "enter | open | detach keeps alive | q"
			: "enter <context> | scaffold <id> | open <session> | /tend detach inside Pi keeps it alive | q";
	const body = fitLine(ui.blue(message || left), ui.muted(right), width - 4);
	return [borderLine(width), frameLine(body, width), borderLine(width)];
}

function ensureDir(dir) {
	fs.mkdirSync(dir, { recursive: true });
}

function safeStorageName(value) {
	const cleaned = String(value)
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return cleaned.slice(0, 80) || "record";
}


function readJson(file) {
	try {
		if (!fs.existsSync(file)) return undefined;
		return JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {
		return undefined;
	}
}

function writeJson(file, value) {
	ensureDir(path.dirname(file));
	fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function recordPath(kind, id) {
	return path.join(KIND_DIRS[kind], `${safeStorageName(id)}.json`);
}

function sessionPath(id) {
	return path.join(SESSIONS_DIR, `${safeStorageName(id)}.json`);
}

function inboxEventsDir(inboxId) {
	return path.join(EVENTS_DIR, safeStorageName(inboxId));
}

function inboxEventPath(inboxId, id) {
	return path.join(inboxEventsDir(inboxId), `${safeStorageName(id)}.json`);
}

function schedulerPath(monitorId) {
	return path.join(SCHEDULER_DIR, `${safeStorageName(monitorId)}.json`);
}

function deadLetterDir(inboxId) {
	return path.join(DEAD_LETTER_DIR, safeStorageName(inboxId));
}

function listJsonFiles(dir) {
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((name) => name.endsWith(".json"))
		.map((name) => readJson(path.join(dir, name)))
		.filter(Boolean);
}

function readStoredRecord(kind, id) {
	const record = readJson(recordPath(kind, id));
	return record && record.kind === kind ? record : undefined;
}

function writeStoredRecord(record) {
	writeJson(recordPath(record.kind, record.id), record);
}

function ensureDefaultWorkingContext() {
	const existing = readStoredRecord("context", "working");
	if (existing) return existing;
	const at = nowIso();
	const context = {
		id: "working",
		kind: "context",
		name: "Builders",
		description: "Manual context for active work. No monitors or automatic routes are installed.",
		cwd: INITIAL_CWD,
		defaultBranch: "main",
		workspaceIsolation: "shallow-clone",
		workspaceRefreshPolicy: "clean-only",
		sessionStartPolicy: "manual",
		model: "openai/gpt-5.5",
		thinking: "high",
		allowedTools: ["read", "grep", "find", "ls", "bash", "edit", "write", "tool_code", "subagent", "tend", "sessions", "inbox_events", "monitor_runtime", "pr-tools"],
		createdAt: at,
		updatedAt: at,
	};
	writeStoredRecord(context);
	return context;
}

function labelizeId(value) {
	return String(value || "")
		.replace(/[-_]+/g, " ")
		.trim()
		.replace(/\b\w/g, (char) => char.toUpperCase());
}

function defaultContextName(id) {
	const label = labelizeId(id);
	return label ? `${label} Context` : "New Context";
}

function sessionStartPolicy(value) {
	if (!value) return "manual";
	if (value === "manual" || value === "automatic") return value;
	throw new Error("session start policy must be manual or automatic.");
}

function scaffoldRecipe(params) {
	const rawId = String(params.id || "").trim();
	if (!rawId) throw new Error("context id is required.");
	const id = safeStorageName(rawId);
	if (!id) throw new Error("context id is required.");
	if (rawId !== id) throw new Error(`Context id must already be storage-safe. Use: ${id}`);
	const file = path.join(CONTEXT_CODE_DIR, `${id}.mjs`);
	const existed = fs.existsSync(file);
	if (existed && !params.force) throw new Error(`Context code already exists: ${file}. Pass --force to overwrite.`);
	const at = nowIso();
	const name = params.name || defaultContextName(id);
	const description = params.description || `Manual context for ${name}. Add inboxes and monitors here when it needs sourceType connections.`;
	const defaultBranch = params.defaultBranch || "main";
	const policy = sessionStartPolicy(params.sessionStartPolicy);
	const model = params.model || "openai/gpt-5.5";
	const thinking = params.thinking || "high";
	const allowedTools = params.allowedTools?.length ? params.allowedTools : DEFAULT_MANUAL_CONTEXT_TOOLS;
	const body = `import { defineContext } from "./define.mjs";

export default ({ cwd }) =>
\tdefineContext({
\t\tid: ${JSON.stringify(id)},
\t\tname: ${JSON.stringify(name)},
\t\tdescription: ${JSON.stringify(description)},
\t\trecipe: {
\t\t\tcontext: {
\t\t\t\tcwd,
\t\t\t\tdefaultBranch: ${JSON.stringify(defaultBranch)},
\t\t\t\tworkspaceIsolation: "shallow-clone",
\t\t\t\tworkspaceRefreshPolicy: "clean-only",
\t\t\t\tsessionStartPolicy: ${JSON.stringify(policy)},
\t\t\t\tmodel: ${JSON.stringify(model)},
\t\t\t\tthinking: ${JSON.stringify(thinking)},
\t\t\t\tallowedTools: ${JSON.stringify(allowedTools)},
\t\t\t\tboard: { sections: [] },
\t\t\t},
\t\t\tinboxes: [],
\t\t\tmonitors: [],
\t\t},
\t});
`;
	ensureDir(CONTEXT_CODE_DIR);
	fs.writeFileSync(file, body, "utf8");
	let context;
	if (params.sync !== false) {
		const existing = readStoredRecord("context", id);
		context = {
			id,
			kind: "context",
			name,
			description,
			cwd: params.cwd || INITIAL_CWD,
			repoUrl: params.repoUrl,
			defaultBranch,
			workspaceIsolation: "shallow-clone",
			workspaceRefreshPolicy: "clean-only",
			sessionStartPolicy: policy,
			model,
			thinking,
			allowedTools,
			createdAt: existing?.createdAt || at,
			updatedAt: at,
		};
		writeStoredRecord(context);
	}
	return {
		id,
		file,
		overwritten: existed,
		synced: Boolean(context),
		context,
		next: {
			edit: file,
			enter: `contexts enter ${id} ${defaultBranch}`,
			piPlan: `/tend plan ${id}`,
			piSync: `/tend sync ${id}`,
		},
	};
}

function listRecords(kind) {
	return listJsonFiles(KIND_DIRS[kind]).filter((record) => record.kind === kind);
}

function readSession(id) {
	return readJson(sessionPath(id));
}

function writeSession(record) {
	const next = { ...record, updatedAt: nowIso() };
	writeJson(sessionPath(record.id), next);
	reconcileInboxEventFromSession(next);
}

function listSessions(contextId) {
	return listJsonFiles(SESSIONS_DIR).filter((record) => !contextId || record.contextId === contextId);
}

function listInboxEvents(inboxId) {
	return listJsonFiles(inboxEventsDir(inboxId)).filter((event) => event.inboxId === inboxId);
}

function readInboxEvent(inboxId, id) {
	return readJson(inboxEventPath(inboxId, id));
}

function writeInboxEvent(event) {
	writeJson(inboxEventPath(event.inboxId, event.id), event);
}

function isOpenInboxEventStatus(status) {
	return status === "pending" || status === "routed";
}

function inboxStatusForSession(record) {
	if (record.status === "closed") return { status: "completed", message: "Context session closed." };
	if (record.status === "archived") return { status: "ignored", message: "Context session archived." };
	if (record.status === "failed") return { status: "failed", message: record.lastError || "Context session failed." };
	return undefined;
}

function sessionLifecycleRouteResult(event, record, status) {
	return {
		...(isRecord(event.routeResult) ? event.routeResult : {}),
		sessionLifecycle: {
			sessionId: record.id,
			sessionKey: record.sessionKey,
			sessionStatus: record.status,
			eventStatus: status,
			at: nowIso(),
		},
	};
}

function reconcileInboxEventFromSession(record) {
	const ref = record.inboxEvent;
	if (!ref || !ref.inboxId || !ref.eventId) return;
	const event = readInboxEvent(ref.inboxId, ref.eventId);
	if (!event || !isOpenInboxEventStatus(event.status)) return;
	const nextStatus = inboxStatusForSession(record);
	if (!nextStatus) return;
	writeInboxEvent({
		...event,
		status: nextStatus.status,
		error: nextStatus.status === "completed" ? undefined : nextStatus.message,
		routeResult: sessionLifecycleRouteResult(event, record, nextStatus.status),
		updatedAt: nowIso(),
	});
}

function isRecord(value) {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function compactStringArray(value) {
	return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim()) : [];
}

const TOOL_DEPENDENCIES = {
	subagent: ["subagent_results"],
	tool_code: ["tool_code_results"],
};
const BUILTIN_TOOL_NAMES = new Set(["read", "bash", "edit", "write", "grep", "find", "ls"]);

function uniqueStringArray(values) {
	const cleaned = compactStringArray(values);
	return cleaned.length ? Array.from(new Set(cleaned)) : undefined;
}

function expandedAllowedTools(values) {
	const base = uniqueStringArray(values);
	if (!base?.length) return undefined;
	const expanded = new Set(base);
	for (const tool of base) {
		for (const dependency of TOOL_DEPENDENCIES[tool] || []) expanded.add(dependency);
	}
	return Array.from(expanded);
}

function normalizeSessionPermissions(value) {
	if (!isRecord(value)) return undefined;
	const allow = uniqueStringArray(value.allow);
	const deny = uniqueStringArray(value.deny);
	return allow?.length || deny?.length ? { allow, deny } : undefined;
}

function sameJson(a, b) {
	return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function sessionPermissionProfilePath(workspacePath) {
	return path.join(workspacePath, ".pi", "permissions.json");
}

function syncSessionPermissionProfile(record) {
	const profilePath = sessionPermissionProfilePath(record.workspacePath);
	const permissions = normalizeSessionPermissions(record.permissions);
	if (!permissions) {
		fs.rmSync(profilePath, { force: true });
		return record.permissionProfilePath ? { ...record, permissions: undefined, permissionProfilePath: undefined } : { ...record, permissions: undefined };
	}
	writeJson(profilePath, {
		mode: "replace",
		bash: {
			allow: permissions.allow || [],
			deny: permissions.deny || [],
		},
		context: {
			id: record.contextId,
			sessionId: record.id,
			updatedAt: nowIso(),
		},
	});
	return { ...record, permissions, permissionProfilePath: profilePath };
}

function applyContextAccessDefaults(record, context, params = {}) {
	return syncSessionPermissionProfile({
		...record,
		allowedTools: expandedAllowedTools(params.allowedTools || context.allowedTools),
		permissions: normalizeSessionPermissions(params.permissions || context.permissions),
	});
}

function appendCliToolScope(args, allowedTools) {
	if (!allowedTools?.length) return;
	const builtins = allowedTools.filter((name) => BUILTIN_TOOL_NAMES.has(name));
	if (builtins.length) args.push("--tools", builtins.join(","));
	else args.push("--no-tools");
}

function valueAtPath(source, pathSpec) {
	const pathText = typeof pathSpec === "string" ? pathSpec.trim() : "";
	if (!pathText) return undefined;
	let current = source;
	for (const part of pathText.split(".")) {
		if (!part) continue;
		if (Array.isArray(current)) {
			const index = Number(part);
			current = Number.isInteger(index) ? current[index] : undefined;
		} else if (isRecord(current)) {
			current = current[part];
		} else {
			return undefined;
		}
	}
	return current;
}

function firstValueAtPath(source, paths) {
	if (Array.isArray(paths)) {
		for (const pathSpec of paths) {
			const value = valueAtPath(source, pathSpec);
			if (value != null && value !== "") return value;
		}
		return undefined;
	}
	return valueAtPath(source, paths);
}

function labelize(value) {
	const text = String(value ?? "").trim();
	return text.replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function normalizedMatchText(value) {
	return String(value || "").trim().toLowerCase();
}

function formatBoardValue(field, event) {
	const source = firstValueAtPath(event, field.path || field.paths);
	const format = field.format || "text";
	const values = isRecord(field.values) ? field.values : {};
	const key = String(source ?? "").trim();
	const match = isRecord(values[key]) ? values[key] : isRecord(values[normalizedMatchText(key)]) ? values[normalizedMatchText(key)] : undefined;
	const fallback = typeof field.fallback === "string" ? field.fallback : "";
	const prefix = typeof field.prefix === "string" ? field.prefix : "";
	const suffix = typeof field.suffix === "string" ? field.suffix : "";
	const separator = typeof field.separator === "string" ? field.separator : ", ";
	const limit = Math.max(1, Math.min(10, Number(field.limit || 3)));
	let value = match && typeof match.label === "string" ? match.label : "";
	if (!value && Array.isArray(source)) {
		const items = source.map(labelize).filter(Boolean);
		value = format === "count" ? String(items.length) : items.slice(0, limit).join(separator);
		if (format !== "count" && items.length > limit) value = `${value}${separator}+${items.length - limit}`;
	} else if (!value && isRecord(source)) {
		value = format === "count" ? String(Object.keys(source).length) : JSON.stringify(source).slice(0, 120);
	} else if (!value && source != null && source !== "") {
		value = format === "json" ? JSON.stringify(source) : labelize(source);
	}
	return value ? `${prefix}${value}${suffix}` : fallback;
}

function normalizeBoardTone(value) {
	const tone = typeof value === "string" ? value.trim().toLowerCase() : "";
	return ["accent", "success", "warning", "danger", "muted", "neutral"].includes(tone) ? tone : "neutral";
}

function boardRowState(section, event) {
	const state = isRecord(section.state) ? section.state : undefined;
	if (!state) return undefined;
	const source = firstValueAtPath(event, state.path || state.paths);
	const formatted = formatBoardValue(state, event);
	const key = String(source ?? formatted ?? "").trim();
	const values = isRecord(state.values) ? state.values : {};
	const match = isRecord(values[key]) ? values[key] : isRecord(values[normalizedMatchText(key)]) ? values[normalizedMatchText(key)] : undefined;
	const fallback = isRecord(state.fallback) ? state.fallback : {};
	const label =
		(match && typeof match.label === "string" ? match.label : "") ||
		(typeof fallback.label === "string" ? fallback.label : "") ||
		(formatted && formatted !== key ? formatted : labelize(source)) ||
		(typeof state.label === "string" ? state.label : "");
	if (!label) return undefined;
	return {
		label,
		tone: normalizeBoardTone((match && match.tone) || fallback.tone || state.tone),
		icon: (match && typeof match.icon === "string" ? match.icon : "") || (typeof fallback.icon === "string" ? fallback.icon : "") || (typeof state.icon === "string" ? state.icon : ""),
		value: key,
	};
}

function boardStateLabel(state) {
	if (!state || !state.label) return "";
	return `${state.icon ? `${state.icon} ` : ""}${state.label}`;
}

function boardStateText(state) {
	const label = boardStateLabel(state);
	if (!label) return "";
	const tone = normalizeBoardTone(state.tone);
	if (tone === "accent") return ui.blue(label);
	if (tone === "success") return ui.green(label);
	if (tone === "warning") return ui.yellow(label);
	if (tone === "danger") return ui.red(label);
	if (tone === "muted") return ui.slate(label);
	return label;
}

function boardStatusSections(context, inboxes) {
	const sections = Array.isArray(context.board?.sections) ? context.board.sections.filter(isRecord) : [];
	return sections.map((section) => {
		const source = isRecord(section.source) ? section.source : {};
		const inboxId = source.inboxId || section.inboxId || inboxes.find((inbox) => inbox.contextId === context.id)?.id;
		const statuses = compactStringArray(source.statuses || section.statuses);
		const limit = Math.max(1, Math.min(10, Number(source.limit || section.limit || 3)));
		const fields = Array.isArray(section.fields) ? section.fields.filter(isRecord) : [];
		const events = inboxId
			? listInboxEvents(inboxId)
					.filter((event) => !statuses.length || statuses.includes(event.status))
					.sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")))
					.slice(0, limit)
			: [];
		return {
			id: section.id || inboxId || "section",
			title: section.title || "Status",
			empty: section.empty || "No items",
			inboxId,
			count: events.length,
			rows: events.map((event) => ({
				id: event.id,
				status: event.status,
				type: event.type,
				title: labelize(firstValueAtPath(event, section.itemTitlePath || section.titlePath) || event.payloadPreview),
				state: boardRowState(section, event),
				fields: fields.map((field) => ({
					label: field.label || "",
					value: formatBoardValue(field, event),
				})),
			})),
		};
	});
}

function focusRecord() {
	return readJson(FOCUS_PATH) || {};
}

function writeFocus(sessionId) {
	writeJson(FOCUS_PATH, { sessionId, updatedAt: nowIso() });
}

function isPidAlive(pid) {
	if (!pid) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

function normalizeLiveStatus(record, persist = false) {
	if ((record.status === "running" || record.status === "focused") && record.pid && !isPidAlive(record.pid)) {
		const next = {
			...record,
			status: record.status === "focused" ? "waiting" : "failed",
			pid: undefined,
			// A crashed session must not show a stuck "thinking" heartbeat.
			activity: "idle",
			lastError: record.status === "focused" ? record.lastError : record.lastError || "Recorded Pi RPC process is no longer running.",
			updatedAt: nowIso(),
		};
		if (persist) writeSession(next);
		return next;
	}
	return record;
}

function defaultBranchFor(context) {
	return (context && context.defaultBranch && context.defaultBranch.trim()) || "main";
}

function workspaceRefreshPolicyFor(context, params = {}) {
	const value = params.workspaceRefreshPolicy || (context && context.workspaceRefreshPolicy) || "clean-only";
	if (WORKSPACE_REFRESH_POLICIES.has(value)) return value;
	throw new Error(`workspaceRefreshPolicy must be clean-only or never.`);
}

function workspaceBaseFor(context) {
	return (context && context.workspaceBaseDir && context.workspaceBaseDir.trim()) || WORKSPACES_DIR;
}

function defaultManualSessionKey(contextId, repoUrl, branch) {
	return `manual:${contextId}:${hashText(repoUrl)}:${branch}`;
}

function rpcPaths(sessionId) {
	const name = safeStorageName(sessionId);
	return {
		fifoPath: path.join(RPC_DIR, `${name}.fifo`),
		logPath: path.join(LOGS_DIR, `${name}.log`),
	};
}

function run(command, args, options = {}) {
	const result = spawnSync(command, args, {
		cwd: options.cwd,
		encoding: "utf8",
		stdio: options.stdio || ["ignore", "pipe", "pipe"],
		timeout: options.timeout,
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		throw new Error((result.stderr || result.stdout || `${command} exited with ${result.status}`).trim());
	}
	return { stdout: (result.stdout || "").trim(), stderr: (result.stderr || "").trim() };
}

function gitText(args, cwd) {
	return run("git", args, { cwd }).stdout.trim();
}

function resolveRepoSource(context, params) {
	const sourceCwd = params.cwd || context.cwd || INITIAL_CWD;
	if (params.repoUrl) return { repoUrl: params.repoUrl, sourceCwd };
	if (context.repoUrl) return { repoUrl: context.repoUrl, sourceCwd };
	const repoRoot = tryValue(() => gitText(["rev-parse", "--show-toplevel"], sourceCwd), "");
	const gitCwd = repoRoot || sourceCwd;
	const origin = tryValue(() => gitText(["remote", "get-url", "origin"], gitCwd), "");
	if (origin) return { repoUrl: origin, sourceCwd: gitCwd };
	if (repoRoot) return { repoUrl: repoRoot, sourceCwd: repoRoot };
	throw new Error(`Could not resolve repo source for context ${context.id}. Set context.repoUrl or run from a git repository.`);
}

function tryValue(fn, fallback) {
	try {
		return fn();
	} catch {
		return fallback;
	}
}

function isHealthyWorkspace(workspacePath) {
	return fs.existsSync(path.join(workspacePath, ".git"));
}

function workspaceRefreshResult(policy, status, details = {}) {
	return {
		policy,
		status,
		at: nowIso(),
		...details,
	};
}

function gitTextOptional(args, cwd) {
	try {
		return gitText(args, cwd);
	} catch {
		return undefined;
	}
}

function refreshShallowWorkspace(workspacePath, repoUrl, branch, policy) {
	if (policy === "never") return workspaceRefreshResult(policy, "skipped-never", { reason: "workspace refresh is disabled for this context/session" });
	if (!isHealthyWorkspace(workspacePath)) return workspaceRefreshResult(policy, "failed", { reason: "workspace is missing a .git directory" });
	const beforeHead = gitTextOptional(["rev-parse", "HEAD"], workspacePath);
	const origin = (gitTextOptional(["remote", "get-url", "origin"], workspacePath) || "").trim();
	if (origin && origin !== repoUrl.trim()) {
		return workspaceRefreshResult(policy, "failed", {
			reason: `workspace origin is ${origin}, expected ${repoUrl.trim()}`,
			beforeHead,
		});
	}
	const dirty = (gitTextOptional(["status", "--porcelain"], workspacePath) || "").trim();
	if (dirty) {
		return workspaceRefreshResult(policy, "skipped-dirty", {
			reason: "workspace has local changes",
			beforeHead,
		});
	}
	try {
		run("git", ["fetch", "--depth", "50", "origin", branch], { cwd: workspacePath });
		const currentBranch = (gitTextOptional(["branch", "--show-current"], workspacePath) || "").trim();
		if (currentBranch !== branch) {
			try {
				run("git", ["checkout", branch], { cwd: workspacePath });
			} catch {
				run("git", ["checkout", "-b", branch, "FETCH_HEAD"], { cwd: workspacePath });
			}
		}
		run("git", ["merge", "--ff-only", "FETCH_HEAD"], { cwd: workspacePath });
		const afterHead = gitTextOptional(["rev-parse", "HEAD"], workspacePath);
		return workspaceRefreshResult(policy, beforeHead && afterHead && beforeHead !== afterHead ? "fast-forwarded" : "up-to-date", {
			beforeHead,
			afterHead,
		});
	} catch (error) {
		return workspaceRefreshResult(policy, "failed", {
			reason: error instanceof Error ? error.message : String(error),
			beforeHead,
			afterHead: gitTextOptional(["rev-parse", "HEAD"], workspacePath),
		});
	}
}

function ensureShallowWorkspace(context, sessionId, repoUrl, branch, policy) {
	const workspacePath = path.join(workspaceBaseFor(context), safeStorageName(context.id), safeStorageName(sessionId));
	if (isHealthyWorkspace(workspacePath)) return { workspacePath, reused: true, refresh: refreshShallowWorkspace(workspacePath, repoUrl, branch, policy) };
	if (fs.existsSync(workspacePath)) fs.rmSync(workspacePath, { recursive: true, force: true });
	ensureDir(path.dirname(workspacePath));
	run("git", ["clone", "--depth", "1", "--branch", branch, repoUrl, workspacePath]);
	if (!isHealthyWorkspace(workspacePath)) {
		fs.rmSync(workspacePath, { recursive: true, force: true });
		throw new Error(`Clone completed but workspace is invalid at ${workspacePath}`);
	}
	return {
		workspacePath,
		reused: false,
		refresh: workspaceRefreshResult(policy, "cloned", { afterHead: gitTextOptional(["rev-parse", "HEAD"], workspacePath) }),
	};
}

async function loadSessionManager() {
	try {
		return (await import("@mariozechner/pi-coding-agent")).SessionManager;
	} catch {
		// Standalone tools usually run outside Node's global module lookup path.
	}
	const packageDir = process.env.PI_AGENT_PACKAGE_DIR;
	const candidates = [];
	if (packageDir) candidates.push(path.join(packageDir, "dist", "index.js"));
	try {
		const root = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim();
		candidates.push(path.join(root, "@mariozechner", "pi-coding-agent", "dist", "index.js"));
	} catch {
		// Fall through to the final error.
	}
	for (const file of candidates) {
		if (!file || !fs.existsSync(file)) continue;
		const mod = await import(pathToFileURL(file).href);
		if (mod.SessionManager) return mod.SessionManager;
	}
	throw new Error("Could not load SessionManager. Set PI_AGENT_PACKAGE_DIR or install Pi globally.");
}

async function createPiSessionFile(workspacePath, name, parentSessionFile) {
	const SessionManager = await loadSessionManager();
	const manager = parentSessionFile && fs.existsSync(parentSessionFile)
		? SessionManager.forkFrom(parentSessionFile, workspacePath)
		: SessionManager.create(workspacePath);
	if (name && name.trim()) manager.appendSessionInfo(name.trim());
	manager.appendCustomEntry("tend.session", { workspacePath, createdAt: nowIso(), source: COMMAND_NAME });
	const writableManager = manager;
	if (typeof writableManager._rewriteFile === "function") writableManager._rewriteFile();
	return manager.getSessionFile();
}

function findByIdOrPrefix(items, id, label) {
	if (!id) throw new Error(`${label} id is required.`);
	const exact = items.find((item) => item.id === id);
	if (exact) return exact;
	const matches = items.filter((item) => item.id && item.id.startsWith(id));
	if (matches.length === 1) return matches[0];
	if (matches.length > 1) throw new Error(`${label} id is ambiguous: ${id}`);
	throw new Error(`${label} not found: ${id}`);
}

function findContext(id) {
	return findByIdOrPrefix(listRecords("context"), id, "context");
}

function findSession(id) {
	return findByIdOrPrefix(listSessions(), id, "context session");
}

function findSessionByKey(contextId, sessionKey) {
	return listSessions(contextId).find((session) => session.sessionKey === sessionKey);
}

function moveSession(sessionId, targetContextId) {
	const session = findSession(sessionId);
	const target = findContext(targetContextId);
	if (session.contextId === target.id) {
		return { session, fromContextId: session.contextId, toContextId: target.id };
	}
	const collision = findSessionByKey(target.id, session.sessionKey);
	if (collision && collision.id !== session.id) {
		throw new Error(`move conflict: context ${target.id} already has session key ${session.sessionKey}`);
	}
	const moved = { ...session, contextId: target.id, updatedAt: nowIso() };
	writeSession(moved);
	journalAppend({
		kind: "session_moved",
		actor: { type: "user" },
		sessionId: moved.id,
		contextId: target.id,
		data: { fromContextId: session.contextId, toContextId: target.id },
	});
	return { session: moved, fromContextId: session.contextId, toContextId: target.id };
}

function refreshBlocksAutomaticStart(record) {
	return record.workspaceRefresh && record.workspaceRefresh.status === "failed";
}

function refreshExistingContextWorkspace(record, context, repoUrl, sourceCwd, branch, params) {
	const policy = workspaceRefreshPolicyFor(context, params);
	if ((record.status === "running" || record.status === "focused") && record.pid && isPidAlive(record.pid)) {
		return {
			...record,
			repoUrl,
			sourceCwd,
			branch,
			workspaceRefreshPolicy: policy,
			workspaceRefresh: workspaceRefreshResult(policy, "skipped-running", { reason: "session process is already running" }),
			updatedAt: nowIso(),
		};
	}
	const refresh = refreshShallowWorkspace(record.workspacePath, repoUrl, branch, policy);
	const hadRefreshError = record.lastError && record.lastError.startsWith("Workspace refresh failed:");
	const refreshOk = refresh.status !== "failed";
	return {
		...record,
		repoUrl,
		sourceCwd,
		branch,
		workspaceRefreshPolicy: policy,
		workspaceRefresh: refresh,
		status: refreshOk && record.status === "failed" && hadRefreshError ? "waiting" : record.status,
		lastError: refresh.status === "failed" ? `Workspace refresh failed: ${refresh.reason || "unknown error"}` : hadRefreshError ? undefined : record.lastError,
		updatedAt: nowIso(),
	};
}

async function enterSession(params) {
	const context = findContext(params.contextId);
	const { repoUrl, sourceCwd } = resolveRepoSource(context, params);
	const branch = params.branch || defaultBranchFor(context);
	const baseKey = params.sessionKey || defaultManualSessionKey(context.id, repoUrl, branch);
	const sessionKey = params.forceNew ? `${baseKey}:run-${Date.now().toString(36)}` : baseKey;
	const existing = params.forceNew ? undefined : findSessionByKey(context.id, sessionKey);
	const shouldStart = params.start || context.sessionStartPolicy === "automatic";

	if (existing) {
		let live = normalizeLiveStatus(existing, true);
		if (live.status === "closed" || live.status === "archived") {
			live = { ...live, status: "waiting", closedAt: undefined, archivedAt: undefined, lastError: undefined };
			writeSession(live);
		}
		live = refreshExistingContextWorkspace(live, context, repoUrl, sourceCwd, branch, params);
		writeSession(live);
		if (params.prompt) {
			live = {
				...live,
				lastPrompt: params.prompt,
				model: params.model || live.model,
				thinking: params.thinking || live.thinking,
			};
			writeSession(live);
		} else if (params.model || params.thinking) {
			live = {
				...live,
				model: params.model || live.model,
				thinking: params.thinking || live.thinking,
				updatedAt: nowIso(),
			};
			writeSession(live);
		}
		const accessLive = applyContextAccessDefaults(live, context, params);
		if (!sameJson(accessLive.allowedTools, live.allowedTools) || !sameJson(accessLive.permissions, live.permissions) || accessLive.permissionProfilePath !== live.permissionProfilePath) {
			live = { ...accessLive, updatedAt: nowIso() };
			writeSession(live);
		}
		if (shouldStart && refreshBlocksAutomaticStart(live)) {
			live = { ...live, status: "failed", updatedAt: nowIso() };
			writeSession(live);
		} else if (shouldStart) live = startRpcSession(live, params.prompt);
		if (params.open) openSession(live);
		return { session: live, reused: true, context };
	}

	const id = safeStorageName(`${context.id}-${sessionKey}`).slice(0, 120);
	const workspaceRefreshPolicy = workspaceRefreshPolicyFor(context, params);
	const { workspacePath, reused, refresh } = ensureShallowWorkspace(context, id, repoUrl, branch, workspaceRefreshPolicy);
	const name = params.name || `${context.name || context.id}: ${branch}`;
	const piSessionFile = await createPiSessionFile(workspacePath, name, params.fork);
	const at = nowIso();
	let record = {
		id,
		contextId: context.id,
		sessionKey,
		name,
		branch,
		repoUrl,
		sourceCwd,
		workspacePath,
		workspaceReused: reused,
		workspaceIsolation: "shallow-clone",
		workspaceRefreshPolicy,
		workspaceRefresh: refresh,
		piSessionFile,
		parentSessionFile: params.fork,
		model: params.model || context.model,
		thinking: params.thinking || context.thinking,
		status: "waiting",
		startPolicy: context.sessionStartPolicy || "manual",
		lastPrompt: params.prompt,
		createdAt: at,
		updatedAt: at,
	};
	record = applyContextAccessDefaults(record, context, params);
	writeSession(record);
	if (shouldStart) record = startRpcSession(record, params.prompt);
	if (params.open) openSession(record);
	return { session: record, reused: false, context };
}

function piCommand() {
	return process.env.PI_TEND_PI || "pi";
}

function shellQuote(value) {
	return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function ensureFifo(fifoPath) {
	ensureDir(path.dirname(fifoPath));
	if (fs.existsSync(fifoPath)) {
		const stat = fs.statSync(fifoPath);
		if (stat.isFIFO()) return;
		fs.rmSync(fifoPath, { force: true });
	}
	run("mkfifo", [fifoPath]);
}

function sendRpcCommand(record, command, options = {}) {
	const paths = record.rpc || rpcPaths(record.id);
	if (!paths.fifoPath || !fs.existsSync(paths.fifoPath)) throw new Error(`RPC pipe not found for ${record.id}. Start the session first.`);
	const line = JSON.stringify(command);
	const script = `printf '%s\\n' ${shellQuote(line)} > ${shellQuote(paths.fifoPath)}`;
	run("/bin/sh", ["-c", script], { timeout: options.timeout || 3000 });
	return true;
}

function startRpcSession(record, prompt) {
	const live = normalizeLiveStatus(record, true);
	if (live.pid && isPidAlive(live.pid)) {
		if (prompt && prompt.trim()) sendRpcCommand(live, { type: "prompt", message: prompt.trim(), streamingBehavior: "followUp" });
		const next = { ...live, status: live.status === "focused" ? "focused" : "running", lastPrompt: prompt || live.lastPrompt };
		writeSession(next);
		return next;
	}
	if (!live.piSessionFile) throw new Error(`Context session ${live.id} has no Pi session file.`);
	const paths = rpcPaths(live.id);
	ensureDir(LOGS_DIR);
	ensureFifo(paths.fifoPath);
	const args = ["--mode", "rpc", "--session", live.piSessionFile];
	if (live.model) args.push("--model", live.model);
	if (live.thinking) args.push("--thinking", live.thinking);
	appendCliToolScope(args, live.allowedTools);
	const command = `tail -f ${shellQuote(paths.fifoPath)} | ${shellQuote(piCommand())} ${args.map(shellQuote).join(" ")} >> ${shellQuote(paths.logPath)} 2>&1`;
	const child = spawn("/bin/sh", ["-c", command], {
		cwd: live.workspacePath,
		detached: true,
		stdio: "ignore",
		// The session's own agent (and its tools) can self-identify and use
		// `tend wait`/`tend send` against siblings.
		env: { ...process.env, TEND_SESSION_ID: live.id },
	});
	child.unref();
	const next = {
		...live,
		status: "running",
		pid: child.pid,
		lastStartedAt: nowIso(),
		lastPrompt: prompt || live.lastPrompt,
		lastError: undefined,
		rpc: { fifoPath: paths.fifoPath, logPath: paths.logPath, command: "pi --mode rpc", startedAt: nowIso() },
	};
	writeSession(next);
	if (prompt && prompt.trim()) {
		for (let attempt = 0; attempt < 5; attempt += 1) {
			const sent = tryValue(() => sendRpcCommand(next, { type: "prompt", message: prompt.trim(), streamingBehavior: "followUp" }), false);
			if (sent) break;
			run("sleep", ["0.2"]);
		}
	}
	return next;
}

function sendMessage(id, message) {
	if (!message || !message.trim()) throw new Error("message is required.");
	let session = normalizeLiveStatus(findSession(id), true);
	if (!session.pid || !isPidAlive(session.pid)) session = startRpcSession(session);
	sendRpcCommand(session, { type: "prompt", message: message.trim(), streamingBehavior: "followUp" });
	const next = { ...session, status: "running", lastPrompt: message.trim(), updatedAt: nowIso() };
	writeSession(next);
	return next;
}

function stopSession(id, status) {
	const session = findSession(id);
	if (session.pid && isPidAlive(session.pid)) {
		try {
			process.kill(-session.pid, "SIGTERM");
		} catch {
			try {
				process.kill(session.pid, "SIGTERM");
			} catch {
				// Session may have exited between liveness check and kill.
			}
		}
	}
	const next = {
		...session,
		status,
		pid: undefined,
		closedAt: status === "closed" ? nowIso() : session.closedAt,
		archivedAt: status === "archived" ? nowIso() : session.archivedAt,
		updatedAt: nowIso(),
	};
	writeSession(next);
	if (focusRecord().sessionId === session.id) writeFocus(undefined);
	journalAppend({
		kind: status === "archived" ? "session_archived" : "session_closed",
		actor: { type: "user" },
		sessionId: next.id,
		contextId: next.contextId,
	});
	return next;
}

function markFocused(session) {
	const previousFocus = focusRecord().sessionId;
	if (previousFocus && previousFocus !== session.id) {
		const previous = readSession(previousFocus);
		if (previous && previous.status === "focused") {
			writeSession({ ...previous, status: previous.pid && isPidAlive(previous.pid) ? "running" : "waiting" });
		}
	}
	const focused = { ...session, status: "focused", lastFocusedAt: nowIso() };
	writeFocus(session.id);
	writeSession(focused);
	return focused;
}

function openSession(session) {
	if (!session.piSessionFile) throw new Error(`Context session ${session.id} has no Pi session file.`);
	const focused = markFocused(session);
	const args = ["--session", focused.piSessionFile];
	if (focused.model) args.push("--model", focused.model);
	if (focused.thinking) args.push("--thinking", focused.thinking);
	appendCliToolScope(args, focused.allowedTools);
	const opened = spawnSync(piCommand(), args, {
		cwd: focused.workspacePath,
		stdio: "inherit",
	});
	if (opened.error) throw opened.error;
	const current = readSession(focused.id);
	if (current && current.status === "focused") {
		writeSession({ ...current, status: current.pid && isPidAlive(current.pid) ? "running" : "waiting" });
	}
	if (opened.signal === "SIGINT" || opened.status === 130) return focused;
	if (opened.status !== 0) throw new Error(`pi --session exited with ${opened.status}`);
	return focused;
}

function detachSession(session, prompt) {
	const running = startRpcSession({ ...session, status: "running" }, prompt);
	if (focusRecord().sessionId === running.id) writeFocus(undefined);
	return running;
}

function monitorInboxId(monitor) {
	return monitor.inboxId || `${monitor.contextId}-inbox`;
}

function countDeadLetters(inboxId) {
	return listJsonFiles(deadLetterDir(inboxId)).filter((event) => event.inboxId === inboxId).length;
}

function inboxEventCounts(inboxId) {
	const counts = {};
	for (const event of listInboxEvents(inboxId)) {
		const status = event.status || "pending";
		counts[status] = (counts[status] || 0) + 1;
	}
	counts.open = (counts.pending || 0) + (counts.routed || 0) + (counts.failed || 0);
	counts.deadLetters = countDeadLetters(inboxId);
	return counts;
}

function schedulerSummaryForMonitor(monitor) {
	const inboxId = monitorInboxId(monitor);
	const record = readJson(schedulerPath(monitor.id));
	const lock = record?.lock;
	return {
		monitorId: monitor.id,
		status: record?.status || "stopped",
		intervalMs: record?.intervalMs ?? monitor.intervalMs,
		lastTickAt: record?.lastTickAt ?? monitor.lastTickAt,
		nextTickAt: record?.nextTickAt,
		consecutiveFailures: record?.consecutiveFailures ?? 0,
		backoffMs: record?.backoffMs ?? 0,
		lastError: record?.lastError,
		lastSkipAt: record?.lastSkipAt,
		lastSkipReason: record?.lastSkipReason,
		locked: lock?.expiresAt ? Date.parse(lock.expiresAt) > Date.now() : false,
		circuit: record?.circuit || { state: "closed", consecutiveFailures: 0 },
		deadLetters: countDeadLetters(inboxId),
		updatedAt: record?.updatedAt,
	};
}

function monitorSummary(monitor, inboxesById = new Map()) {
	const inboxId = monitorInboxId(monitor);
	return {
		id: monitor.id,
		name: monitor.name || monitor.id,
		contextId: monitor.contextId,
		sourceType: monitor.sourceType,
		sourceId: monitor.sourceId,
		inboxId,
		enabled: monitor.enabled !== false,
		intervalMs: monitor.intervalMs,
		lastTickAt: monitor.lastTickAt,
		lastRunId: monitor.lastRunId,
		routeCount: Array.isArray(monitor.routes) ? monitor.routes.length : 0,
		inbox: inboxesById.get(inboxId),
		events: inboxEventCounts(inboxId),
		scheduler: schedulerSummaryForMonitor(monitor),
		updatedAt: monitor.updatedAt,
		// Opt-in PR watching (same shape as context-state-reader.mjs): the poll
		// tool + the watch list; an ARRAY means opt-in mode, absent = watch-all.
		pollTool: typeof monitor.poll?.tool === "string" ? monitor.poll.tool : undefined,
		watchedPrs: Array.isArray(monitor.poll?.watchedPrs) ? monitor.poll.watchedPrs : undefined,
	};
}

function boardRows() {
	const sessions = listSessions().map((session) => normalizeLiveStatus(session, true));
	const inboxes = listRecords("inbox");
	const inboxesById = new Map(inboxes.map((inbox) => [inbox.id, inbox]));
	const monitors = listRecords("monitor");
	const focus = focusRecord().sessionId;
	return listRecords("context")
		.map((context) => {
			const contextSessions = sessions.filter((session) => session.contextId === context.id);
			const counts = contextSessions.reduce((acc, session) => {
				acc[session.status] = (acc[session.status] || 0) + 1;
				return acc;
			}, {});
			const pendingInboxEvents = inboxes
				.filter((inbox) => inbox.contextId === context.id)
				.reduce((total, inbox) => total + listInboxEvents(inbox.id).filter((event) => event.status === "pending").length, 0);
			const contextMonitors = monitors.filter((monitor) => monitor.contextId === context.id);
			return {
				id: context.id,
				name: context.name || context.id,
				defaultBranch: defaultBranchFor(context),
				sessionStartPolicy: context.sessionStartPolicy || "manual",
				sessions: counts,
				sessionRows: sortSessionsForBoard(contextSessions),
				pendingInboxEvents,
				boardSections: boardStatusSections(context, inboxes),
				monitors: contextMonitors.map((monitor) => monitorSummary(monitor, inboxesById)),
				focusedSessionId: contextSessions.find((session) => session.id === focus)?.id,
			};
		})
		.sort((a, b) => contextRowRank(a) - contextRowRank(b) || a.id.localeCompare(b.id));
}

function selectableItems(rows) {
	const items = [];
	for (const row of rows) {
		items.push({ type: "context", id: row.id, contextId: row.id });
		for (const session of row.sessionRows) {
			items.push({ type: "session", id: session.id, contextId: row.id });
		}
	}
	return items;
}

function defaultSelection(rows) {
	const focused = rows.flatMap((row) => row.sessionRows).find((session) => session.id === focusRecord().sessionId);
	if (focused) return { type: "session", id: focused.id, contextId: focused.contextId };
	const working = rows.find((row) => row.id === "working");
	if (working?.sessionRows.length) return { type: "session", id: working.sessionRows[0].id, contextId: working.id };
	if (working) return { type: "context", id: working.id, contextId: working.id };
	const first = rows[0];
	if (!first) return {};
	return first.sessionRows[0]
		? { type: "session", id: first.sessionRows[0].id, contextId: first.id }
		: { type: "context", id: first.id, contextId: first.id };
}

function normalizeSelection(rows, selection) {
	const items = selectableItems(rows);
	if (!items.length) return {};
	const match = selection?.id ? items.find((item) => item.type === selection.type && item.id === selection.id) : undefined;
	return match || defaultSelection(rows);
}

function moveSelection(rows, selection, delta) {
	const items = selectableItems(rows);
	if (!items.length) return {};
	const current = normalizeSelection(rows, selection);
	const index = Math.max(0, items.findIndex((item) => item.type === current.type && item.id === current.id));
	const next = (index + delta + items.length) % items.length;
	return items[next];
}

function selectedContextId(selection) {
	if (!selection?.id) return "working";
	if (selection.type === "context") return selection.id;
	const session = readSession(selection.id);
	return session?.contextId || selection.contextId || "working";
}

// ─── islands → tend state migration ──────────────────────────────────────────
//
// Rewrites an old `~/.pi/islands` tree into `~/.pi/tend`. Portable (runs local
// or over ssh via `tend migrate`). Non-destructive (never deletes `from`) and
// idempotent (re-running overwrites the `to` records consistently).

// Top-level directory renames applied while walking `from`. Anything not listed
// here (scheduler, sessions, events, event-dedupe, dead-letter, workspaces,
// recipe-params, rpc, logs, focus.json, …) is copied verbatim, keeping its name.
const ISLANDS_DIR_RENAMES = {
	islands: "contexts",
	harbors: "sources",
	bridges: "monitors",
	docks: "inboxes",
};

// `kind` VALUE rewrites: island → context, etc.
const ISLANDS_KIND_VALUES = {
	island: "context",
	harbor: "source",
	bridge: "monitor",
	dock: "inbox",
};

// JSON KEY rewrites applied recursively to every object key.
const ISLANDS_FIELD_KEYS = {
	islandId: "contextId",
	bridgeId: "monitorId",
	harborId: "sourceId",
	dockId: "inboxId",
	mainland: "sourceType",
	sourceIsland: "sourceContext",
	islandKind: "contextKind",
	islands: "contexts",
	// A session routed from an event persists a `dockEvent` ref; the new runtime
	// reads `inboxEvent`. Without this, migrated in-flight sessions orphan their
	// originating inbox event (it stays stuck pending/routed). Inner dockId/bridgeId
	// are handled by the recursive pass above.
	dockEvent: "inboxEvent",
};

// String VALUE rewrites for known enum-ish fields. We deliberately keep this
// tiny and value-scoped so we never corrupt free-form text: the `kind` value
// map above is applied to a record's `kind` field, and the route `action` value
// `island_session` → `context_session` is applied to `action` fields. Note
// `islandKind` VALUE (e.g. "ui") is preserved byte-for-byte — only its KEY is
// renamed to `contextKind`.
const ISLANDS_ACTION_VALUES = {
	island_session: "context_session",
};

// Keys whose values must never be rewritten (session identity / tmux plumbing).
const ISLANDS_PROTECTED_KEYS = new Set(["session", "sessionKey"]);

function migrateJsonValue(value, keyContext) {
	if (Array.isArray(value)) {
		return value.map((item) => migrateJsonValue(item, keyContext));
	}
	if (isRecord(value)) {
		const next = {};
		for (const [key, child] of Object.entries(value)) {
			const nextKey = Object.hasOwn(ISLANDS_FIELD_KEYS, key) ? ISLANDS_FIELD_KEYS[key] : key;
			if (ISLANDS_PROTECTED_KEYS.has(key)) {
				next[nextKey] = child;
			} else {
				next[nextKey] = migrateJsonValue(child, key);
			}
		}
		return next;
	}
	if (typeof value === "string") {
		if (keyContext === "kind" && Object.hasOwn(ISLANDS_KIND_VALUES, value)) return ISLANDS_KIND_VALUES[value];
		if (keyContext === "action" && Object.hasOwn(ISLANDS_ACTION_VALUES, value)) return ISLANDS_ACTION_VALUES[value];
	}
	return value;
}

function migrateJsonRecord(record) {
	return migrateJsonValue(record, undefined);
}

function migrateEntryName(name) {
	return Object.hasOwn(ISLANDS_DIR_RENAMES, name) ? ISLANDS_DIR_RENAMES[name] : name;
}

function migrateTreeInto(fromDir, toDir, stats) {
	ensureDir(toDir);
	for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
		const fromPath = path.join(fromDir, entry.name);
		if (entry.isDirectory()) {
			const toPath = path.join(toDir, migrateEntryName(entry.name));
			stats.dirs += 1;
			migrateTreeInto(fromPath, toPath, stats);
			continue;
		}
		if (!entry.isFile()) continue;
		const toPath = path.join(toDir, entry.name);
		if (entry.name.endsWith(".json")) {
			const parsed = readJson(fromPath);
			if (parsed !== undefined) {
				writeJson(toPath, migrateJsonRecord(parsed));
				stats.records += 1;
				continue;
			}
			// Unparseable JSON: fall through to a verbatim copy so we never drop data.
		}
		ensureDir(path.dirname(toPath));
		fs.copyFileSync(fromPath, toPath);
		stats.files += 1;
	}
}

function migrateIslandsState(options = {}) {
	const from = expandHome(options.from) || expandHome(process.env.PI_ISLANDS_HOME) || path.join(HOME, ".pi", "islands");
	const to = expandHome(options.to) || TEND_HOME;
	if (!fs.existsSync(from)) {
		return { migrated: false, reason: "source-missing", from, to, dirs: 0, files: 0, records: 0 };
	}
	const fromReal = fs.realpathSync(from);
	const toReal = fs.existsSync(to) ? fs.realpathSync(to) : path.resolve(to);
	if (fromReal === toReal) {
		return { migrated: false, reason: "same-tree", from, to, dirs: 0, files: 0, records: 0 };
	}
	const stats = { dirs: 0, files: 0, records: 0 };
	migrateTreeInto(from, to, stats);
	return { migrated: true, from, to, dirs: stats.dirs, files: stats.files, records: stats.records };
}

function renderBoard(options = {}) {
	const rows = boardRows();
	const sessions = listSessions().map((session) => normalizeLiveStatus(session, true));
	if (options.json) return JSON.stringify({ contexts: rows, sessions }, null, 2);
	const width = options.width || terminalWidth();
	const height = options.height || 0;
	const gapWidth = 2;
	const columns = width >= 150 ? 3 : width >= 92 ? 2 : 1;
	const boxWidth = Math.floor((width - gapWidth * (columns - 1)) / columns);
	const selected = normalizeSelection(rows, options.selected);
	const board = rows.length
		? renderGrid(rows.map((row) => renderContextBox(row, boxWidth, selected)), columns, gapWidth)
		: [ui.muted("No contexts yet. The working context is created automatically when this board starts.")];
	if (options.fullscreen && height) {
		const header = fitLine(ui.blue(COMMAND_NAME), ui.muted(TEND_HOME), width);
		const rail = renderBottomRail(rows.length, sessions.length, width, true, options.message || "");
		const boardHeight = Math.max(0, height - rail.length - 2);
		const visibleBoard = board.slice(options.scrollOffset || 0, (options.scrollOffset || 0) + boardHeight);
		while (visibleBoard.length < boardHeight) visibleBoard.push(repeat(" ", width));
		return [header, "", ...visibleBoard, ...rail].map((line) => pad(line, width)).join("\n");
	}
	return [
		ui.blue(COMMAND_NAME),
		"",
		...board,
		"",
		...renderBottomRail(rows.length, sessions.length, width),
	].join("\n");
}

// ─── tend wait — the coordination primitive (herdr learning #4) ─────────────
// Block until a session reaches one of the given attention states and/or its
// RPC log matches a regex. Pure enough to test: readRecord/readLog/sleep/now
// are injectable. Timeout throws WAIT_TIMEOUT so the CLI exits nonzero.

const WAIT_LOG_TAIL_BYTES = 64 * 1024;

// Last maxBytes of a file as UTF-8; "" when the file is missing.
function tailFileText(file, maxBytes = WAIT_LOG_TAIL_BYTES) {
	if (!file || !fs.existsSync(file)) return "";
	const size = fs.statSync(file).size;
	const start = Math.max(0, size - maxBytes);
	const buffer = Buffer.alloc(size - start);
	const fd = fs.openSync(file, "r");
	try {
		fs.readSync(fd, buffer, 0, buffer.length, start);
	} finally {
		fs.closeSync(fd);
	}
	return buffer.toString("utf8");
}

// Strip ANSI/OSC control sequences so regexes match human text, not escape bytes.
function stripControlSequences(text) {
	return String(text ?? "")
		.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, "")
		.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
}

function firstMatchingLine(text, regex) {
	for (const line of stripControlSequences(text).split("\n")) {
		if (regex.test(line)) return line.trim();
	}
	return undefined;
}

async function waitForSession(target, { states = [], match, timeoutMs = 60_000, intervalMs = 500, deps = {} } = {}) {
	const wantedStates = (Array.isArray(states) ? states : [states])
		.map((state) => String(state ?? "").trim().toLowerCase())
		.filter(Boolean);
	const known = new Set(["focused", "running", "blocked", "done", "paused", "idle", "waiting"]);
	for (const state of wantedStates) {
		if (!known.has(state)) throw new Error(`Unknown wait state: ${state}. Known: ${[...known].join(", ")}`);
	}
	const regex = match ? new RegExp(match) : undefined;
	if (!wantedStates.length && !regex) throw new Error("wait requires --state and/or --match.");

	const readRecord = deps.readRecord ?? (() => normalizeLiveStatus(findSession(target)));
	const readLog = deps.readLog ?? ((session) => tailFileText(session?.rpc?.logPath));
	const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
	const clock = deps.now ?? Date.now;
	const deadline = clock() + Math.max(0, Number(timeoutMs) || 0);
	const pollMs = Math.max(50, Number(intervalMs) || 500);

	for (;;) {
		const session = readRecord();
		const state = sessionState(session);
		if (wantedStates.includes(state)) {
			return { matched: "state", state, sessionId: session.id, activity: session.activity, activityMessage: session.activityMessage };
		}
		if (regex) {
			const line = firstMatchingLine(readLog(session), regex);
			if (line !== undefined) {
				return { matched: "output", line, state, sessionId: session.id };
			}
		}
		if (clock() >= deadline) {
			const error = new Error(
				`Timed out after ${timeoutMs}ms waiting for session ${target}` +
					(wantedStates.length ? ` state ${wantedStates.join("|")}` : "") +
					(regex ? ` output /${match}/` : "") +
					` (last state: ${state})`,
			);
			error.code = "WAIT_TIMEOUT";
			throw error;
		}
		await sleep(pollMs);
	}
}

export {
	boardRows,
	boardStateLabel,
	boardStateText,
	CONTEXT_CODE_DIR,
	defaultBranchFor,
	defaultContextName,
	defaultSelection,
	ensureDefaultWorkingContext,
	enterSession,
	expandHome,
	findContext,
	findSession,
	formatAge,
	hashText,
	TEND_HOME,
	listSessions,
	migrateIslandsState,
	moveSession,
	moveSelection,
	normalizeSelection,
	readJournal,
	renderBoard,
	safeStorageName,
	scaffoldRecipe,
	selectedContextId,
	sendMessage,
	sessionDisplayName,
	sessionState,
	startRpcSession,
	stateText,
	stopSession,
	detachSession,
	openSession,
	waitForSession,
};
