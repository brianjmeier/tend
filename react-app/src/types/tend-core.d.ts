type TendCoreResult<T = unknown> = { ok: true; data: T } | { ok: false; code?: string; message?: string };

declare module "../../../packages/core/src/client.mjs" {
	export function createTendClient(args?: {
		getProfile?: () => unknown;
		getStateDir?: () => string | undefined;
		scope?: typeof globalThis;
	}): {
		invokeTend(command: string, request: Record<string, unknown>): Promise<TendCoreResult>;
		rawInvoke(command: string, request: Record<string, unknown>): Promise<TendCoreResult>;
	};
}

declare module "../../../packages/core/src/terminal-bridge.js" {
	export const DEFAULT_TERMINAL_COLS: number;
	export const DEFAULT_TERMINAL_ROWS: number;
	export function buildTerminalAttachRequest(
		session: { id: string },
		options?: { cols?: number; rows?: number; role?: string; terminalId?: string },
	): Record<string, unknown>;
	export function buildTerminalWriteRequest(
		terminal: { sessionId: string; terminalId: string },
		data: string,
	): Record<string, unknown>;
	export function buildTerminalResizeRequest(
		terminal: { sessionId: string; terminalId: string },
		dimensions?: { cols?: number; rows?: number },
	): Record<string, unknown>;
	export function buildTerminalCloseRequest(terminal: { sessionId: string; terminalId: string }): Record<string, unknown>;
	export function routeTerminalEvent(
		payload: unknown,
		terminals: Map<string, { terminal: { sessionId: string; terminalId: string } }>,
	): { terminalId?: string; action: { kind: "output"; data: string } | { kind: "status"; status: string } | { kind: "error"; message: string } | { kind: "ignore" } };
}

declare module "../../../packages/core/src/transport-invoke.js" {
	export const TERMINAL_OUTPUT_EVENT: string;
	export function serveEventStreamUrl(
		serve: { base: string; token: string },
		terminal: { sessionId: string; terminalId: string },
	): string;
	export function parseServeEventData(data: string): unknown;
}

declare module "../../../packages/core/src/transport-profile.js" {
	export function resolveProfile(raw: unknown): {
		kind: "local" | "ssh";
		name?: string;
		stateDir?: string;
		target?: string;
		remoteStateDir?: string;
		sshOptions?: string[];
		mux?: "tmux" | "zellij";
	};
	export function isRemoteProfile(profile: unknown): profile is {
		kind: "ssh";
		target: string;
		name?: string;
		remoteStateDir?: string;
		sshOptions?: string[];
		mux?: "tmux" | "zellij";
	};
	export function profileLabel(profile: unknown): string;
}

declare module "../../../packages/core/src/pane-layout.js" {
	export function addPane(workspace: unknown, screenState: unknown): unknown;
	export function createWorkspace(): unknown;
	export function findPaneBySubject(workspace: unknown, screenState: unknown, excludeIds?: string[]): { id: string } | null;
	export function focusPane(workspace: unknown, paneId: string): unknown;
	export function layoutFor(paneCount: number): string;
	export function setPaneScreen(workspace: unknown, paneId: string, screenState: unknown): unknown;
}

declare module "../../../packages/core/src/screen-model.js" {
	export function crumbs(screenState: unknown, board: unknown): Array<{ level: string; id: string | null; label: string }>;
	export function reconcile(screenState: unknown, board: unknown): unknown;
}

declare global {
	interface Window {
		__TEND_SERVE__?: {
			base: string;
			token: string;
		};
		__TAURI__?: {
			core?: {
				invoke?: (command: string, payload?: unknown) => Promise<unknown>;
			};
			event?: {
				listen?: (
					event: string,
					handler: (event: { payload: unknown }) => void,
				) => Promise<() => void> | (() => void);
			};
		};
	}
}

export {};
