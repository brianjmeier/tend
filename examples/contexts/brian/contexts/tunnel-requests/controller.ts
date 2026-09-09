import type { ManagedCommandRunner } from "./lib/managed-command";
import { DEFAULT_MAILBOX, PORT_MAX, PORT_MIN, tunnelPort, urlOf } from "../tunnels/controller";

export { DEFAULT_MAILBOX, PORT_MAX, PORT_MIN, tunnelPort };

export type TunnelRequestVerb = "open" | "close";

export type TunnelRequestsDraw = {
	/** Lines the Mac's tunnels loop has not taken yet. */
	pending: number;
	checkedAt: string;
	error?: string;
};

export type TunnelRequested = { readonly verb: TunnelRequestVerb; readonly port: number; readonly url: string; readonly text: string };

export const REQUEST_TIMEOUT_MS = 5_000;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/* The mailbox is named relative to the devbox HOME, so the shell resolves it
 * where the action runs; the path is a constant, never caller input. */
const mailboxRef = (mailbox: string): string => `"$HOME/${mailbox}"`;

/** One append, one write: `printf` a single line after `mkdir -p`. The verb
 *  and port ride as positional arguments, never spliced into the script. */
export const requestArgv = (mailbox: string, verb: TunnelRequestVerb, port: number): readonly string[] => [
	"sh", "-c",
	`f=${mailboxRef(mailbox)}; mkdir -p "$(dirname "$f")" && printf '%s %s\\n' "$1" "$2" >> "$f"`,
	"tend-tunnel-request", verb, String(tunnelPort(port)),
];

/** Count the non-blank lines still waiting; an absent mailbox is zero. */
export const pendingArgv = (mailbox: string): readonly string[] => [
	"sh", "-c", `f=${mailboxRef(mailbox)}; [ -f "$f" ] && grep -c '[^[:space:]]' "$f"; true`,
];

export const parsePending = (stdout: string): number => {
	const line = stdout.trim().split("\n")[0]?.trim() ?? "";
	return /^\d+$/.test(line) ? Number(line) : 0;
};

export const requestText = (verb: TunnelRequestVerb, port: number): string =>
	verb === "open"
		? `Requested. The tunnels context on Brian's Mac serves the mailbox within 60 s; then open ${urlOf(port)} on the Mac.`
		: `Requested. The tunnels context on Brian's Mac closes ${urlOf(port)} within 60 s.`;

export const createTunnelRequestsController = ({ mailbox = DEFAULT_MAILBOX, now = () => new Date() }: { mailbox?: string; now?: () => Date } = {}) => {
	const request = async (runner: ManagedCommandRunner, verb: TunnelRequestVerb, port: number): Promise<TunnelRequested> => {
		const argv = requestArgv(mailbox, verb, port);
		const result = await runner.run(argv, { timeoutMs: REQUEST_TIMEOUT_MS, source: `tunnel-requests-${verb}` });
		if (result.exitCode !== 0) {
			throw new Error(`The tunnel request could not be written to the mailbox. ${result.stderr.trim().slice(0, 2_000)}`.trim());
		}
		return { verb, port, url: urlOf(port), text: requestText(verb, port) };
	};
	const draw = async (runner: ManagedCommandRunner): Promise<TunnelRequestsDraw> => {
		const checkedAt = now().toISOString();
		try {
			const result = await runner.run(pendingArgv(mailbox), { timeoutMs: REQUEST_TIMEOUT_MS, source: "tunnel-requests-pending" });
			if (result.exitCode !== 0) throw new Error(result.stderr.trim().slice(0, 500) || `sh exited with status ${result.exitCode}.`);
			return { pending: parsePending(result.stdout), checkedAt };
		} catch (failure) {
			return { pending: 0, checkedAt, error: messageOf(failure) };
		}
	};
	return {
		open: (runner: ManagedCommandRunner, port: number) => request(runner, "open", port),
		close: (runner: ManagedCommandRunner, port: number) => request(runner, "close", port),
		draw,
	};
};
