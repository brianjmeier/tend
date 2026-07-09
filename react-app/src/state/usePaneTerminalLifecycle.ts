import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	DEFAULT_TERMINAL_COLS,
	DEFAULT_TERMINAL_ROWS,
	buildTerminalAttachRequest,
	buildTerminalCloseRequest,
	buildTerminalResizeRequest,
	buildTerminalWriteRequest,
	routeTerminalEvent,
} from "../../../packages/core/src/terminal-bridge.js";
import {
	TERMINAL_OUTPUT_EVENT,
	parseServeEventData,
	serveEventStreamUrl,
} from "../../../packages/core/src/transport-invoke.js";
import type { SessionPaneTerminal, SessionPaneView } from "../data/boardSeed";

export type SessionSurface = "terminal" | "review" | "docs";

type TerminalKey = "agent" | "shell";
type TendIpcResult<T = unknown> = { ok: true; data: T } | { ok: false; code?: string; message?: string };
type InvokeTend = (command: string, request: Record<string, unknown>) => Promise<unknown>;
type AttachedTerminal = {
	sessionId: string;
	terminalId: string;
	status?: string;
	history?: string;
};
type RuntimeTerminal = SessionPaneTerminal & {
	output: string;
};
type RuntimeTerminals = Record<TerminalKey, RuntimeTerminal>;

const terminalKeys: TerminalKey[] = ["agent", "shell"];

async function unavailableInvoke(): Promise<TendIpcResult> {
	return { ok: false, code: "TAURI_UNAVAILABLE", message: "Tauri command bridge is not available" };
}

function runtimeTerminals(session: SessionPaneView, shellOpen: boolean): RuntimeTerminals {
	return {
		agent: {
			...session.terminals.agent,
			sessionId: session.id,
			status: "attaching",
			output: "",
		},
		shell: {
			...session.terminals.shell,
			sessionId: session.id,
			status: shellOpen ? "attaching" : "closed",
			output: "",
		},
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object");
}

function stringField(value: unknown, fallback: string) {
	return typeof value === "string" && value ? value : fallback;
}

function terminalRecord(data: unknown, session: SessionPaneView, seed: SessionPaneTerminal): AttachedTerminal {
	const record = isRecord(data) ? data : {};
	return {
		sessionId: stringField(record.sessionId, session.id),
		terminalId: stringField(record.terminalId, seed.terminalId),
		status: stringField(record.status, "attached"),
		history: typeof record.history === "string" ? record.history : "",
	};
}

function errorText(response: TendIpcResult) {
	return response.ok ? "" : response.message ?? response.code ?? "Terminal command failed";
}

export function usePaneTerminalLifecycle(session: SessionPaneView, invokeTend: InvokeTend = unavailableInvoke) {
	const subjectKey = `${session.contextId}:${session.id}`;
	const [surface, setSurface] = useState<SessionSurface>("terminal");
	const [shellOpen, setShellOpen] = useState(false);
	const [fullscreen, setFullscreen] = useState(false);
	const [terminalState, setTerminalState] = useState<RuntimeTerminals>(() => runtimeTerminals(session, false));
	const attachedRef = useRef<Partial<Record<TerminalKey, AttachedTerminal>>>({});
	const serveSourcesRef = useRef<Partial<Record<TerminalKey, EventSource>>>({});

	const setTerminalPatch = useCallback((key: TerminalKey, patch: Partial<RuntimeTerminal>) => {
		setTerminalState((current) => ({
			...current,
			[key]: {
				...current[key],
				...patch,
			},
		}));
	}, []);

	const closeServeEventStream = useCallback((key: TerminalKey) => {
		serveSourcesRef.current[key]?.close();
		delete serveSourcesRef.current[key];
	}, []);

	const closeAllServeEventStreams = useCallback(() => {
		for (const key of terminalKeys) closeServeEventStream(key);
	}, [closeServeEventStream]);

	const applyTerminalPayload = useCallback((payload: unknown) => {
		const entries = terminalKeys
			.map((key) => [key, attachedRef.current[key]] as const)
			.filter((entry): entry is readonly [TerminalKey, AttachedTerminal] => Boolean(entry[1]));
		const registry = new Map(entries.map(([key, terminal]) => [key, { terminal }]));
		const routed = routeTerminalEvent(payload, registry);
		const key = routed.terminalId === "agent" || routed.terminalId === "shell" ? routed.terminalId : undefined;
		if (!key) return;
		if (routed.action.kind === "output") {
			const data = routed.action.data;
			setTerminalState((current) => ({
				...current,
				[key]: {
					...current[key],
					output: `${current[key].output}${data}`,
					error: undefined,
				},
			}));
		} else if (routed.action.kind === "status") {
			setTerminalPatch(key, { status: routed.action.status });
		} else if (routed.action.kind === "error") {
			setTerminalPatch(key, { status: "blocked", error: routed.action.message });
		}
	}, [setTerminalPatch]);

	const openServeEventStream = useCallback(
		(key: TerminalKey, terminal: AttachedTerminal) => {
			closeServeEventStream(key);
			const serve = window.__TEND_SERVE__;
			const hasTauri = typeof window.__TAURI__?.core?.invoke === "function";
			if (!serve || hasTauri || typeof EventSource === "undefined") return;
			const source = new EventSource(serveEventStreamUrl(serve, terminal));
			source.addEventListener(TERMINAL_OUTPUT_EVENT, (event) => {
				try {
					applyTerminalPayload(parseServeEventData(event.data));
				} catch (error) {
					setTerminalPatch(key, { status: "blocked", error: String(error) });
				}
			});
			source.onerror = () => setTerminalPatch(key, { error: "Terminal stream disconnected" });
			serveSourcesRef.current[key] = source;
		},
		[applyTerminalPayload, closeServeEventStream, setTerminalPatch],
	);

	const closeAttachedTerminal = useCallback(
		(record: AttachedTerminal | undefined) => {
			if (!record) return;
			void invokeTend("tend_session_terminal_close", buildTerminalCloseRequest(record));
		},
		[invokeTend],
	);

	const attachTerminal = useCallback(
		async (key: TerminalKey, isCurrent: () => boolean) => {
			const seed = session.terminals[key];
			setTerminalPatch(key, {
				...seed,
				sessionId: session.id,
				status: "attaching",
				error: undefined,
			});
			const response = (await invokeTend(
				"tend_session_terminal_attach",
				buildTerminalAttachRequest(session, {
					cols: DEFAULT_TERMINAL_COLS,
					rows: DEFAULT_TERMINAL_ROWS,
					role: seed.role,
					terminalId: seed.terminalId,
				}),
			)) as TendIpcResult;

			const attached = response.ok ? terminalRecord(response.data, session, seed) : undefined;
			if (!isCurrent()) {
				if (key === "shell") closeAttachedTerminal(attached);
				return;
			}
			if (!response.ok || !attached) {
				setTerminalPatch(key, {
					status: "blocked",
					error: errorText(response),
				});
				return;
			}

			attachedRef.current[key] = attached;
			setTerminalPatch(key, {
				sessionId: attached.sessionId,
				terminalId: attached.terminalId,
				status: attached.status ?? "attached",
				output: attached.history ?? "",
				error: undefined,
			});
			openServeEventStream(key, attached);
			void invokeTend(
				"tend_session_terminal_resize",
				buildTerminalResizeRequest(attached, {
					cols: DEFAULT_TERMINAL_COLS,
					rows: DEFAULT_TERMINAL_ROWS,
				}),
			);
		},
		[closeAttachedTerminal, invokeTend, openServeEventStream, session, setTerminalPatch],
	);

	useEffect(() => {
		setSurface("terminal");
		setShellOpen(false);
		setFullscreen(false);
		attachedRef.current = {};
		closeAllServeEventStreams();
		setTerminalState(runtimeTerminals(session, false));
	}, [closeAllServeEventStreams, session, subjectKey]);

	useEffect(() => {
		const listen = window.__TAURI__?.event?.listen;
		if (typeof listen !== "function") return undefined;
		let active = true;
		let unlisten: (() => void) | undefined;
		void Promise.resolve(
			listen(TERMINAL_OUTPUT_EVENT, (event) => {
				applyTerminalPayload(event.payload);
			}),
		).then((cleanup) => {
			if (!active) cleanup();
			else unlisten = cleanup;
		});
		return () => {
			active = false;
			unlisten?.();
		};
	}, [applyTerminalPayload, subjectKey]);

	useEffect(() => {
		let current = true;
		void attachTerminal("agent", () => current);
		return () => {
			current = false;
			closeServeEventStream("agent");
			delete attachedRef.current.agent;
		};
	}, [attachTerminal, closeServeEventStream, subjectKey]);

	useEffect(() => {
		let current = true;
		if (!shellOpen) {
			const record = attachedRef.current.shell;
			closeServeEventStream("shell");
			delete attachedRef.current.shell;
			setTerminalPatch("shell", {
				...session.terminals.shell,
				sessionId: session.id,
				status: "closed",
				output: "",
				error: undefined,
			});
			closeAttachedTerminal(record);
			return () => {
				current = false;
			};
		}
		void attachTerminal("shell", () => current);
		return () => {
			current = false;
			const record = attachedRef.current.shell;
			closeServeEventStream("shell");
			delete attachedRef.current.shell;
			closeAttachedTerminal(record);
		};
	}, [attachTerminal, closeAttachedTerminal, closeServeEventStream, session, setTerminalPatch, shellOpen, subjectKey]);

	const sendTerminalInput = useCallback(
		(key: TerminalKey, data: string) => {
			const terminal = attachedRef.current[key];
			if (!terminal) {
				setTerminalPatch(key, { error: "Terminal is not attached" });
				return;
			}
			void (async () => {
				const response = (await invokeTend(
					"tend_session_terminal_write",
					buildTerminalWriteRequest(terminal, data),
				)) as TendIpcResult;
				if (!response.ok) {
					setTerminalPatch(key, { status: "blocked", error: errorText(response) });
				}
			})();
		},
		[invokeTend, setTerminalPatch],
	);

	const terminals = useMemo(
		() => ({
			agent: terminalState.agent,
			shell: terminalState.shell,
		}),
		[terminalState],
	);

	function showSurface(next: SessionSurface) {
		setSurface(next);
	}

	return {
		fullscreen,
		sendTerminalInput,
		setFullscreen,
		setShellOpen,
		shellOpen,
		surface,
		terminals,
		showSurface,
	};
}
