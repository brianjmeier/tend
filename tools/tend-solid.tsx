#!/usr/bin/env bun
// @ts-nocheck
import fs from "node:fs";
import { createRequire } from "node:module";
import { createEffect, createMemo, createSignal, For, onCleanup } from "solid-js";
import { render, useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/solid";

const require = createRequire(import.meta.url);
const core = require("./tend");

const COLOR = {
	bg: "#050505",
	panel: "#080909",
	border: "#555b64",
	borderSoft: "#2b3037",
	blue: "#4a90ff",
	text: "#f4f6f8",
	muted: "#a8adb6",
	dim: "#717783",
	green: "#9be28f",
	red: "#ff6a4a",
	yellow: "#d8c36f",
};

function argValue(name: string, fallback = "") {
	const index = process.argv.indexOf(name);
	if (index === -1) return fallback;
	const value = process.argv[index + 1];
	return value && !value.startsWith("--") ? value : fallback;
}

const actionFile = argValue("--action-file", process.env.PI_TEND_ACTION_FILE || "");
const initialMessage = argValue("--message", "");
const intervalMs = Math.max(500, Number(argValue("--interval", "2000")) || 2000);

function writeAction(action: Record<string, unknown>) {
	if (!actionFile) return;
	fs.writeFileSync(actionFile, `${JSON.stringify(action, null, 2)}\n`, "utf8");
}

function valueOfDimension(value: unknown, fallback: number) {
	const raw = typeof value === "function" ? value() : value;
	const number = Number(raw);
	return Number.isFinite(number) ? number : fallback;
}

function chunk<T>(items: T[], size: number) {
	const output: T[][] = [];
	for (let index = 0; index < items.length; index += size) output.push(items.slice(index, index + size));
	return output;
}

function truncate(value: unknown, width: number) {
	const text = String(value == null ? "" : value);
	if (width <= 0) return "";
	if (text.length <= width) return text;
	if (width <= 1) return text.slice(0, width);
	return `${text.slice(0, width - 1)}~`;
}

function stateParts(session: Record<string, unknown>) {
	const state = core.sessionState(session);
	if (state === "focused") return { color: COLOR.blue, text: "> focused" };
	if (state === "running") {
		const frame = ["-", "\\", "|", "/"][Math.floor(Date.now() / 220) % 4];
		return { color: COLOR.blue, text: `${frame} running` };
	}
	if (state === "blocked") return { color: COLOR.red, text: "! blocked" };
	if (state === "done") return { color: COLOR.green, text: "ok done" };
	if (state === "paused") return { color: COLOR.yellow, text: "|| paused" };
	if (state === "idle") return { color: COLOR.dim, text: ". idle" };
	return { color: COLOR.muted, text: ". waiting" };
}

function boardToneColor(tone: unknown) {
	const value = String(tone || "neutral").toLowerCase();
	if (value === "accent") return COLOR.blue;
	if (value === "success") return COLOR.green;
	if (value === "warning") return COLOR.yellow;
	if (value === "danger") return COLOR.red;
	if (value === "muted") return COLOR.dim;
	return COLOR.text;
}

function boardStateParts(state: Record<string, unknown> | undefined) {
	if (!state?.label) return undefined;
	return {
		color: boardToneColor(state.tone),
		text: core.boardStateLabel ? core.boardStateLabel(state) : `${state.icon ? `${state.icon} ` : ""}${state.label}`,
	};
}

function columnWidths(cardWidth: number) {
	const inner = Math.max(28, cardWidth - 4);
	const state = Math.min(12, Math.max(9, Math.floor(inner * 0.24)));
	const age = 6;
	const branch = Math.min(16, Math.max(8, Math.floor(inner * 0.24)));
	const session = Math.max(9, inner - state - age - branch - 3);
	return { session, branch, age, state };
}

function SessionRow(props: { session: Record<string, unknown>; selected: boolean; cardWidth: number }) {
	const widths = () => columnWidths(props.cardWidth);
	const state = () => stateParts(props.session);
	return (
		<box
			height={3}
			width={props.cardWidth - 4}
			border={props.selected}
			borderColor={props.selected ? COLOR.blue : COLOR.panel}
			backgroundColor={COLOR.panel}
			paddingLeft={props.selected ? 1 : 0}
			paddingRight={props.selected ? 1 : 0}
			alignItems="center"
			flexDirection="row"
		>
			<text width={widths().session} fg={COLOR.text}>{truncate(core.sessionDisplayName(props.session), widths().session)}</text>
			<text width={widths().branch} fg={COLOR.text}>{truncate(props.session.branch || "main", widths().branch)}</text>
			<text width={widths().age} fg={COLOR.text}>{truncate(core.formatAge(props.session.updatedAt || props.session.createdAt).replace(/ ago$/, ""), widths().age)}</text>
			<text width={widths().state} fg={state().color}>{truncate(state().text, widths().state)}</text>
		</box>
	);
}

function boardStatusRows(row: Record<string, unknown>, maxRows: number) {
	const output: Array<{ kind: string; text: string; state?: Record<string, unknown> }> = [];
	for (const section of row.boardSections || []) {
		if (output.length >= maxRows) break;
		output.push({ kind: "section", text: `${section.title || "Status"}${section.count ? ` (${section.count})` : ""}` });
		if (!section.rows?.length) {
			if (output.length < maxRows) output.push({ kind: "empty", text: section.empty || "No items" });
			continue;
		}
		for (const item of section.rows) {
			if (output.length >= maxRows) break;
			const fields = (item.fields || [])
				.filter((field: Record<string, unknown>) => field.value)
				.map((field: Record<string, unknown>) => (field.label ? `${field.label} ${field.value}` : field.value))
				.join(" | ");
			output.push({ kind: "item", state: item.state, text: `${item.title ? `${item.title}  ` : ""}${fields}` });
		}
	}
	return output;
}

function StatusLine(props: { row: Record<string, unknown>; cardWidth: number }) {
	const color = () => props.row.kind === "section" ? COLOR.blue : props.row.kind === "empty" ? COLOR.dim : COLOR.text;
	const state = () => boardStateParts(props.row.state);
	const stateWidth = () => (state() ? Math.min(14, Math.max(8, String(state()?.text || "").length + 1)) : 0);
	return (
		<box height={1} width={props.cardWidth - 4} flexDirection="row">
			{state() ? <text width={stateWidth()} fg={state()?.color}>{truncate(state()?.text, stateWidth() - 1)}</text> : null}
			<text width={props.cardWidth - 4 - stateWidth()} fg={color()}>{truncate(props.row.text, props.cardWidth - 4 - stateWidth())}</text>
		</box>
	);
}

function ContextCard(props: { row: Record<string, unknown>; selected: Record<string, unknown>; cardWidth: number; cardHeight: number }) {
	const sessions = () => props.row.sessionRows || [];
	const isSelectedContext = () => props.selected.type === "context" && props.selected.id === props.row.id;
	const hasSelectedSession = () => sessions().some((session: Record<string, unknown>) => props.selected.type === "session" && props.selected.id === session.id);
	const focused = () => isSelectedContext() || hasSelectedSession() || Boolean(props.row.focusedSessionId);
	const statusRows = () => boardStatusRows(props.row, Math.max(0, Math.min(3, props.cardHeight - 10)));
	const visibleCount = () => Math.max(1, Math.min(4, Math.floor((props.cardHeight - 8 - statusRows().length) / 3)));
	const visibleSessions = () => sessions().slice(0, visibleCount());
	const overflow = () => Math.max(0, sessions().length - visibleSessions().length);
	const widths = () => columnWidths(props.cardWidth);

	return (
		<box
			width={props.cardWidth}
			height={props.cardHeight}
			border
			borderColor={focused() ? COLOR.blue : COLOR.border}
			backgroundColor={COLOR.panel}
			padding={1}
			flexDirection="column"
		>
			<box height={2} flexDirection="row" justifyContent="space-between">
				<text fg={COLOR.text}>{truncate(props.row.id, Math.max(10, props.cardWidth - 18))}</text>
				<text fg={COLOR.muted}>{sessions().length} sessions</text>
			</box>
			<For each={statusRows()}>
				{(row) => <StatusLine row={row} cardWidth={props.cardWidth} />}
			</For>
			{statusRows().length ? (
				<box height={1}>
					<text fg={COLOR.borderSoft}>{"-".repeat(Math.max(0, props.cardWidth - 4))}</text>
				</box>
			) : null}
			<box height={2} flexDirection="row">
				<text width={widths().session} fg={COLOR.muted}>{truncate("session", widths().session)}</text>
				<text width={widths().branch} fg={COLOR.muted}>{truncate("branch", widths().branch)}</text>
				<text width={widths().age} fg={COLOR.muted}>{truncate("age", widths().age)}</text>
				<text width={widths().state} fg={COLOR.muted}>{truncate("state", widths().state)}</text>
			</box>
			<box height={1}>
				<text fg={COLOR.borderSoft}>{"-".repeat(Math.max(0, props.cardWidth - 4))}</text>
			</box>
			<For each={visibleSessions()}>
				{(session) => <SessionRow session={session} selected={props.selected.type === "session" && props.selected.id === session.id} cardWidth={props.cardWidth} />}
			</For>
			{overflow() > 0 ? <text fg={COLOR.dim}>+ {overflow()} more</text> : null}
		</box>
	);
}

function App() {
	core.ensureDefaultWorkingContext();
	const renderer = useRenderer();
	const dimensions = useTerminalDimensions();
	const [tick, setTick] = createSignal(0);
	const [selection, setSelection] = createSignal(core.defaultSelection(core.boardRows()));
	const [message, setMessage] = createSignal(initialMessage);
	const viewportWidth = () => Math.max(80, valueOfDimension(dimensions.width, process.stdout.columns || 120));
	const viewportHeight = () => Math.max(22, valueOfDimension(dimensions.height, process.stdout.rows || 32));
	const rows = createMemo(() => {
		tick();
		return core.boardRows();
	});
	const sessions = createMemo(() => {
		tick();
		return core.listSessions();
	});
	const selected = createMemo(() => core.normalizeSelection(rows(), selection()));
	const columns = () => (viewportWidth() >= 150 ? 3 : viewportWidth() >= 94 ? 2 : 1);
	const gap = () => 2;
	const chromeHeight = () => 5;
	const gridRows = () => Math.max(1, Math.ceil(rows().length / columns()));
	const cardWidth = () => Math.max(38, Math.floor((viewportWidth() - 4 - gap() * (columns() - 1)) / columns()));
	const cardHeight = () => Math.max(14, Math.floor((viewportHeight() - chromeHeight() - Math.max(0, gridRows() - 1)) / gridRows()));
	const rowChunks = () => chunk(rows(), columns());

	createEffect(() => {
		const current = selection();
		const next = core.normalizeSelection(rows(), current);
		if (next.type !== current?.type || next.id !== current?.id) setSelection(next);
	});

	const timer = setInterval(() => setTick((value) => value + 1), intervalMs);
	onCleanup(() => clearInterval(timer));

	function finish(action: Record<string, unknown>) {
		writeAction(action);
		renderer.destroy();
	}

	useKeyboard((key: Record<string, unknown>) => {
		const name = String(key.name || key.sequence || "");
		if (name === "escape" || name === "q" || (key.ctrl && name === "c")) {
			finish({ type: "quit" });
			return;
		}
		if (name === "down" || name === "right" || name === "tab" || name === "j" || name === "l") {
			setMessage("");
			setSelection(core.moveSelection(rows(), selected(), 1));
			return;
		}
		if (name === "up" || name === "left" || name === "k" || name === "h") {
			setMessage("");
			setSelection(core.moveSelection(rows(), selected(), -1));
			return;
		}
		if (name === "return" || name === "enter") {
			const current = selected();
			if (current.type === "session") finish({ type: "open", sessionId: current.id });
			else finish({ type: "enter", contextId: current.id || "working" });
			return;
		}
		if (name === "n") {
			finish({ type: "enter", contextId: core.selectedContextId(selected()), forceNew: true });
			return;
		}
		if (name === "c") {
			finish({ type: "scaffold", contextId: core.selectedContextId(selected()) });
			return;
		}
		if (name === "r") {
			setMessage("");
			setTick((value) => value + 1);
		}
	});

	return (
		<box width={viewportWidth()} height={viewportHeight()} backgroundColor={COLOR.bg} padding={1} flexDirection="column">
			<box height={2} flexDirection="row" alignItems="center">
				<text fg={COLOR.blue}>contexts</text>
				{message() ? <text fg={COLOR.red}>  {truncate(message(), viewportWidth() - 12)}</text> : null}
			</box>
			<box flexGrow={1} flexDirection="column" gap={1}>
				<For each={rowChunks()}>
					{(chunkRows) => (
						<box height={cardHeight()} flexDirection="row" gap={gap()}>
							<For each={chunkRows}>
								{(row) => <ContextCard row={row} selected={selected()} cardWidth={cardWidth()} cardHeight={cardHeight()} />}
							</For>
						</box>
					)}
				</For>
			</box>
			<box height={3} border borderColor={COLOR.border} backgroundColor={COLOR.panel} paddingLeft={1} paddingRight={1} flexDirection="row" justifyContent="space-between" alignItems="center">
				<box flexDirection="row">
					<text fg={COLOR.blue}>{rows().length}</text>
					<text fg={COLOR.muted}> contexts / </text>
					<text fg={COLOR.blue}>{sessions().length}</text>
					<text fg={COLOR.muted}> sessions</text>
				</box>
				<box flexDirection="row">
					<text fg={COLOR.blue}>enter</text>
					<text fg={COLOR.muted}> session  |  </text>
					<text fg={COLOR.blue}>esc</text>
					<text fg={COLOR.muted}> board  |  </text>
					<text fg={COLOR.blue}>n</text>
					<text fg={COLOR.muted}> new  |  </text>
					<text fg={COLOR.blue}>c</text>
					<text fg={COLOR.muted}> create  |  </text>
					<text fg={COLOR.blue}>q</text>
					<text fg={COLOR.muted}> quit</text>
				</box>
			</box>
		</box>
	);
}

render(() => <App />, { targetFps: 24, exitOnCtrlC: true });
