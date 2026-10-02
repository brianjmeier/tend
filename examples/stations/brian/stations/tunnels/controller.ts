import { messageOf } from "./lib/errors";
import type { ManagedCommandRunner } from "./lib/managed-command";
import { type MailboxLine, NOT_A_REQUEST, takeMailbox } from "./devbox-mailbox";
import { createTunnelScript, type Tunnel, type TunnelScriptOptions } from "./tunnel-script";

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

export type TunnelsControllerOptions = TunnelScriptOptions & {
	/** The mailbox path on the devbox, relative to its HOME. */
	readonly mailbox: string;
	/** The instant, in epoch milliseconds; the station root binds the wall clock. */
	readonly now: () => number;
};

/** After a failed poll the devbox is left alone this long: the IAP handshake
 *  is not free, and an expired gcloud login does not fix itself in a minute. */
const MAILBOX_RETRY_MS = 10 * 60_000;
const OUTCOME_HISTORY = 20;
export const DEFAULT_REMOTE_HOST = "dev-example";

const POLLING = { kind: "polling" } as const;

/** The loop's keeper: serves the devbox mailbox through the tunnel script,
 *  remembers what each request became and how the last poll went. */
export const createTunnelsController = (options: TunnelsControllerOptions) => {
	const script = createTunnelScript(options);
	let outcomes: TunnelOutcome[] = [];
	let remote: TunnelsDraw["remote"] = POLLING;

	const stamp = (): string => new Date(options.now()).toISOString();

	const record = (outcome: Omit<TunnelOutcome, "at">): void => {
		outcomes = [{ ...outcome, at: stamp() }, ...outcomes].slice(0, OUTCOME_HISTORY);
	};

	const isLeavingDevboxAlone = (at: Date): boolean => remote.kind === "unreachable" && at < new Date(remote.retryAt);

	const outcomeOf = async (runner: ManagedCommandRunner, { line, request }: MailboxLine): Promise<Omit<TunnelOutcome, "at">> => {
		if (request === undefined) return { request: line, result: "refused", message: NOT_A_REQUEST };
		try {
			if (request.verb === "open") {
				const opened = await script.open(runner, request.port);
				return { request: line, result: "opened", message: `${opened.url} — ${opened.detail}` };
			}
			const closed = await script.close(runner, request.port);
			return { request: line, result: "closed", message: closed.detail };
		} catch (failure) {
			return { request: line, result: "refused", message: messageOf(failure) };
		}
	};

	/** Serve every request the devbox mailed since the last poll. */
	const serveMailbox = async (runner: ManagedCommandRunner): Promise<void> => {
		const current = new Date(options.now());
		if (isLeavingDevboxAlone(current)) return;
		let mailed: MailboxLine[];
		try {
			mailed = await takeMailbox(runner, options.remoteHost, options.mailbox);
		} catch (failure) {
			remote = { kind: "unreachable", message: `The devbox mailbox could not be read: ${messageOf(failure)}`, retryAt: new Date(current.getTime() + MAILBOX_RETRY_MS).toISOString() };
			return;
		}
		remote = POLLING;
		for (const line of mailed) record(await outcomeOf(runner, line));
	};

	const draw = async (runner: ManagedCommandRunner): Promise<TunnelsDraw> => {
		const base = { outcomes, remote, checkedAt: stamp() };
		try {
			return { ...base, tunnels: await script.list(runner) };
		} catch (failure) {
			return { ...base, tunnels: [], error: messageOf(failure) };
		}
	};

	return {
		open: script.open,
		close: script.close,
		list: script.list,
		draw,
		/** The loop: serve the mailbox, then draw what is up. */
		reconcile: async (runner: ManagedCommandRunner): Promise<TunnelsDraw> => {
			await serveMailbox(runner);
			return draw(runner);
		},
	};
};
