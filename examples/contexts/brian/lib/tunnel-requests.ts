// tunnel-requests.ts — a devbox Worker asks the person's Mac for a port forward.
// Calls route Mac → devbox only, so the ask is a line in a mailbox on the
// devbox that the Mac's tunnels context drains on its loop; this is the one
// writer of that line. The mailbox path and the port bounds are spelled here
// once; the tunnels context (contexts/tunnels/controller.ts) imports them.
import type { ManagedCommandRunner } from "./managed-command";

export const PORT_MIN = 1024;
export const PORT_MAX = 65_535;
export const DEFAULT_MAILBOX = ".local/state/tend-tunnels/requests";
export const REQUEST_TIMEOUT_MS = 5_000;

export type TunnelRequestVerb = "open" | "close";
export type TunnelRequested = { readonly verb: TunnelRequestVerb; readonly port: number; readonly url: string; readonly text: string };

/** A port this Mac will forward: a whole number in the unprivileged range. */
export const isTunnelPort = (value: unknown): value is number =>
	typeof value === "number" && Number.isInteger(value) && value >= PORT_MIN && value <= PORT_MAX;

export const tunnelPort = (value: unknown): number => {
	if (!isTunnelPort(value)) throw new Error(`The port must be an integer between ${PORT_MIN} and ${PORT_MAX}.`);
	return value;
};

export const urlOf = (port: number): string => `http://localhost:${port}`;

const mailboxRef = (mailbox: string): string => `"$HOME/${mailbox}"`;

/** One append, one write: `printf` a single line after `mkdir -p`. The verb
 *  and port ride as positional arguments, never spliced into the script. */
export const requestArgv = (mailbox: string, verb: TunnelRequestVerb, port: number): readonly string[] => [
	"sh", "-c",
	`f=${mailboxRef(mailbox)}; mkdir -p "$(dirname "$f")" && printf '%s %s\\n' "$1" "$2" >> "$f"`,
	"tend-tunnel-request", verb, String(tunnelPort(port)),
];

export const requestText = (verb: TunnelRequestVerb, port: number): string =>
	verb === "open"
		? `Requested. The tunnels context on the person's Mac serves the mailbox within 60 s; then open ${urlOf(port)} on the Mac.`
		: `Requested. The tunnels context on the person's Mac closes ${urlOf(port)} within 60 s.`;

export const requestTunnel = async (
	runner: Pick<ManagedCommandRunner, "run">,
	verb: TunnelRequestVerb,
	port: number,
	mailbox: string = DEFAULT_MAILBOX,
): Promise<TunnelRequested> => {
	const checked = tunnelPort(port);
	const result = await runner.run(requestArgv(mailbox, verb, checked), { timeoutMs: REQUEST_TIMEOUT_MS, source: `tunnel-request-${verb}` });
	if (result.exitCode !== 0) {
		throw new Error(`The tunnel request could not be written to the mailbox. ${result.stderr.trim().slice(0, 2_000)}`.trim());
	}
	return { verb, port: checked, url: urlOf(checked), text: requestText(verb, checked) };
};

export const tunnelPortInput = {
	port: { type: "number" as const, description: `The devbox port to forward to the person's Mac (${PORT_MIN}-${PORT_MAX}).` },
} as const;
