import type { ManagedCommandRunner } from "./lib/managed-command";

/** One forwarded port on this Mac: `http://localhost:<port>` reaches the devbox's `<port>`. */
export type Tunnel = { readonly port: number; readonly pid: number };

export type TunnelRequest = { readonly verb: "open" | "close"; readonly port: number };

/** What one mailbox line became: the tunnel it asked for, or why it was refused. */
export type TunnelOutcome = {
	readonly request: string;
	readonly result: "opened" | "closed" | "refused";
	readonly message: string;
	readonly at: string;
};

export type TunnelsDraw = {
	tunnels: readonly Tunnel[];
	/** The last mailbox outcomes, newest first, at most `OUTCOME_HISTORY`. */
	outcomes: readonly TunnelOutcome[];
	/** The mailbox poll's standing: `unreachable` until `retryAt`, when the loop tries again. */
	remote: { readonly kind: "polling" } | { readonly kind: "unreachable"; readonly message: string; readonly retryAt: string };
	checkedAt: string;
	error?: string;
};

export type TunnelOpened = { readonly port: number; readonly url: string; readonly detail: string };

export type TunnelsControllerOptions = {
	/** Absolute path of the `tunnel` script; it only runs on this Mac. */
	readonly script: string;
	/** The ssh host alias whose mailbox the loop reads (the devbox). */
	readonly remoteHost: string;
	/** The mailbox path on the devbox, relative to its HOME. */
	readonly mailbox: string;
	/** The ssh user on the devbox — the tunnel script's WORK_USER; absent, the daemon's environment must carry it. */
	readonly remoteUser?: string;
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly now?: () => Date;
};

/** The daemon runs under launchd, not a shell, so the script's two required
 *  variables ride the argv: `env WORK_HOST=… WORK_USER=… tunnel …`. */
export const scriptEnvironment = (options: Pick<TunnelsControllerOptions, "remoteHost" | "remoteUser" | "env">): Readonly<Record<string, string>> => {
	const env = options.env ?? process.env;
	const host = options.remoteHost || env.WORK_HOST || "";
	const user = options.remoteUser || env.WORK_USER || "";
	return { ...(host.length === 0 ? {} : { WORK_HOST: host }), ...(user.length === 0 ? {} : { WORK_USER: user }) };
};

export const withScriptEnvironment = (argv: readonly string[], environment: Readonly<Record<string, string>>): readonly string[] => {
	const pairs = Object.entries(environment).map(([name, value]) => `${name}=${value}`);
	return pairs.length === 0 ? argv : ["env", ...pairs, ...argv];
};

/** The ssh user `~/.ssh/config` names for a host alias, if any. */
export const sshUserOf = (config: string, host: string): string | undefined => {
	let inside = false;
	for (const raw of config.split("\n")) {
		const line = raw.trim();
		const match = /^Host\s+(.+)$/i.exec(line);
		if (match !== null) { inside = match[1]!.split(/\s+/).includes(host); continue; }
		const user = /^User\s+(\S+)$/i.exec(line);
		if (inside && user !== null) return user[1];
	}
	return undefined;
};

export const PORT_MIN = 1024;
export const PORT_MAX = 65_535;
export const OPEN_TIMEOUT_MS = 20_000;
export const STOP_TIMEOUT_MS = 10_000;
export const LIST_TIMEOUT_MS = 5_000;
export const MAILBOX_TIMEOUT_MS = 12_000;
/** After a failed poll the devbox is left alone this long: the IAP handshake
 *  is not free, and an expired gcloud login does not fix itself in a minute. */
export const MAILBOX_RETRY_MS = 10 * 60_000;
export const OUTCOME_HISTORY = 20;
export const DEFAULT_MAILBOX = ".local/state/tend-tunnels/requests";
export const DEFAULT_REMOTE_HOST = "dev-brian";

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The one port validation, before any process is spawned: the action schema
 *  admits any number, so the integer check lives here. */
export const tunnelPort = (value: unknown): number => {
	if (typeof value !== "number" || !Number.isInteger(value) || value < PORT_MIN || value > PORT_MAX) {
		throw new Error(`The port must be an integer between ${PORT_MIN} and ${PORT_MAX}.`);
	}
	return value;
};

export const urlOf = (port: number): string => `http://localhost:${port}`;

export const openArgv = (script: string, port: number): readonly string[] => [script, String(tunnelPort(port))];
export const closeArgv = (script: string, port: number): readonly string[] => [script, "stop", String(tunnelPort(port))];
export const listArgv = (script: string): readonly string[] => [script, "ls"];

/** Take the mailbox whole: rename first so a line appended mid-read lands in
 *  the next poll instead of vanishing. An absent mailbox reads as empty. */
export const mailboxArgv = (remoteHost: string, mailbox: string): readonly string[] => [
	"ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", remoteHost,
	`f=$HOME/${mailbox}; [ -f "$f" ] || exit 0; t="$f.$$"; mv "$f" "$t" && cat "$t" && rm -f "$t"`,
];

/** `tunnel ls` prints `  :3000  PID 123` per live tunnel, or `No active tunnels.`. */
export const parseTunnelList = (stdout: string): Tunnel[] => {
	const tunnels: Tunnel[] = [];
	for (const line of stdout.split("\n")) {
		const match = /^\s*:(\d+)\s+PID\s+(\d+)\s*$/.exec(line);
		if (match !== null) tunnels.push({ port: Number(match[1]), pid: Number(match[2]) });
	}
	return tunnels.sort((left, right) => left.port - right.port);
};

/** A mailbox line is `<port>`, `open <port>` or `close <port>`; blank lines
 *  and `#` comments are skipped. Anything else is returned as its own refusal. */
export const parseMailbox = (text: string): Array<{ line: string; request: TunnelRequest | undefined }> => {
	const requests: Array<{ line: string; request: TunnelRequest | undefined }> = [];
	for (const raw of text.split("\n")) {
		const line = raw.trim();
		if (line.length === 0 || line.startsWith("#")) continue;
		const match = /^(?:(open|close)\s+)?(\d+)$/.exec(line);
		const port = match === null ? Number.NaN : Number(match[2]);
		requests.push({
			line,
			request: match !== null && port >= PORT_MIN && port <= PORT_MAX
				? { verb: match[1] === "close" ? "close" : "open", port }
				: undefined,
		});
	}
	return requests;
};

const runOptions = (timeoutMs: number, source: string) => ({ timeoutMs, source });

export const createTunnelsController = (options: TunnelsControllerOptions) => {
	const now = options.now ?? (() => new Date());
	let outcomes: TunnelOutcome[] = [];
	let remoteRetryAt: Date | undefined;
	let remoteMessage = "";

	const environment = scriptEnvironment(options);
	const requireEnvironment = (): void => {
		const missing = ["WORK_HOST", "WORK_USER"].filter((name) => !(name in environment));
		if (missing.length > 0) {
			throw new Error(`${missing.join(" and ")} must be known for the tunnel script: set remoteHost/remoteUser on the tunnels context, or the Tend daemon's environment.`);
		}
	};
	const script = (argv: readonly string[]): readonly string[] => withScriptEnvironment(argv, environment);

	const open = async (runner: ManagedCommandRunner, port: number): Promise<TunnelOpened> => {
		requireEnvironment();
		const argv = script(openArgv(options.script, port));
		const result = await runner.run(argv, runOptions(OPEN_TIMEOUT_MS, "tunnels-open"));
		const detail = `${result.stdout}${result.stderr}`.trim();
		if (result.exitCode !== 0 || !/\bup \(PID \d+\)/.test(result.stdout)) {
			throw new Error(`The tunnel on :${port} did not come up.${detail.length === 0 ? "" : ` ${detail.slice(0, 2_000)}`}`);
		}
		return { port, url: urlOf(port), detail };
	};

	const close = async (runner: ManagedCommandRunner, port: number): Promise<{ port: number; detail: string }> => {
		const argv = script(closeArgv(options.script, port));
		const result = await runner.run(argv, runOptions(STOP_TIMEOUT_MS, "tunnels-close"));
		const detail = `${result.stdout}${result.stderr}`.trim();
		/* `tunnel stop` exits 1 for a port with no tunnel; that is the state asked for. */
		if (result.exitCode !== 0 && !/^No tunnel on /.test(detail)) {
			throw new Error(`The tunnel on :${port} could not be stopped.${detail.length === 0 ? "" : ` ${detail.slice(0, 2_000)}`}`);
		}
		return { port, detail };
	};

	const list = async (runner: ManagedCommandRunner): Promise<Tunnel[]> => {
		requireEnvironment();
		const result = await runner.run(script(listArgv(options.script)), runOptions(LIST_TIMEOUT_MS, "tunnels-list"));
		if (result.exitCode !== 0) throw new Error(`tunnel ls exited with status ${result.exitCode}. ${result.stderr.trim().slice(0, 2_000)}`.trim());
		return parseTunnelList(result.stdout);
	};

	const record = (outcome: Omit<TunnelOutcome, "at">): void => {
		outcomes = [{ ...outcome, at: now().toISOString() }, ...outcomes].slice(0, OUTCOME_HISTORY);
	};

	/** Serve every request the devbox mailed since the last poll. */
	const serveMailbox = async (runner: ManagedCommandRunner): Promise<void> => {
		const current = now();
		if (remoteRetryAt !== undefined && current < remoteRetryAt) return;
		let text: string;
		try {
			const result = await runner.run(mailboxArgv(options.remoteHost, options.mailbox), runOptions(MAILBOX_TIMEOUT_MS, "tunnels-mailbox"));
			if (result.exitCode !== 0) throw new Error(result.stderr.trim().slice(0, 500) || `ssh exited with status ${result.exitCode}.`);
			text = result.stdout;
		} catch (failure) {
			remoteRetryAt = new Date(current.getTime() + MAILBOX_RETRY_MS);
			remoteMessage = `The devbox mailbox could not be read: ${messageOf(failure)}`;
			return;
		}
		remoteRetryAt = undefined;
		for (const { line, request } of parseMailbox(text)) {
			if (request === undefined) {
				record({ request: line, result: "refused", message: `Not a request: expected "<port>", "open <port>" or "close <port>" with a port between ${PORT_MIN} and ${PORT_MAX}.` });
				continue;
			}
			try {
				if (request.verb === "open") {
					const opened = await open(runner, request.port);
					record({ request: line, result: "opened", message: `${opened.url} — ${opened.detail}` });
				} else {
					const closed = await close(runner, request.port);
					record({ request: line, result: "closed", message: closed.detail });
				}
			} catch (failure) {
				record({ request: line, result: "refused", message: messageOf(failure) });
			}
		}
	};

	const draw = async (runner: ManagedCommandRunner): Promise<TunnelsDraw> => {
		const base = {
			outcomes,
			remote: remoteRetryAt === undefined
				? { kind: "polling" as const }
				: { kind: "unreachable" as const, message: remoteMessage, retryAt: remoteRetryAt.toISOString() },
			checkedAt: now().toISOString(),
		};
		try {
			return { ...base, tunnels: await list(runner) };
		} catch (failure) {
			return { ...base, tunnels: [], error: messageOf(failure) };
		}
	};

	return {
		open,
		close,
		list,
		draw,
		/** The loop: serve the mailbox, then draw what is up. */
		reconcile: async (runner: ManagedCommandRunner): Promise<TunnelsDraw> => {
			await serveMailbox(runner);
			return draw(runner);
		},
	};
};

export type TunnelsController = ReturnType<typeof createTunnelsController>;
