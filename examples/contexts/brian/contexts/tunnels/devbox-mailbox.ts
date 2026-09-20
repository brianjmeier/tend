import type { ManagedCommandRunner } from "./lib/managed-command";
import { PORT_MAX, PORT_MIN, type TunnelRequestVerb } from "./lib/tunnel-requests";

export type TunnelRequest = { readonly verb: TunnelRequestVerb; readonly port: number };

/** One mailed line and the request it spells, if it spells one. */
export type MailboxLine = { readonly line: string; readonly request: TunnelRequest | undefined };

export const NOT_A_REQUEST = `Not a request: expected "<port>", "open <port>" or "close <port>" with a port between ${PORT_MIN} and ${PORT_MAX}.`;

const MAILBOX_TIMEOUT_MS = 12_000;

/** The port a run of digits names, if it lies in the forwardable range. */
export const tunnelPortOf = (digits: string): number | undefined => {
	const port = /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
	return port >= PORT_MIN && port <= PORT_MAX ? port : undefined;
};

const isMailboxRequest = (line: string): boolean => line.length > 0 && !line.startsWith("#");

const requestOf = (line: string): TunnelRequest | undefined => {
	const match = /^(?:(open|close)\s+)?(\d+)$/.exec(line);
	const port = match === null ? undefined : tunnelPortOf(match[2]!);
	if (match === null || port === undefined) return undefined;
	return { verb: match[1] === "close" ? "close" : "open", port };
};

/** A mailbox line is `<port>`, `open <port>` or `close <port>`; blank lines
 *  and `#` comments are skipped. Anything else is returned as its own refusal. */
export const parseMailbox = (text: string): MailboxLine[] =>
	text.split("\n").map((raw) => raw.trim()).filter(isMailboxRequest).map((line) => ({ line, request: requestOf(line) }));

/** Take the mailbox whole: rename first so a line appended mid-read lands in
 *  the next poll instead of vanishing. An absent mailbox reads as empty. */
const mailboxArgv = (remoteHost: string, mailbox: string): readonly string[] => [
	"ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", remoteHost,
	`f=$HOME/${mailbox}; [ -f "$f" ] || exit 0; t="$f.$$"; mv "$f" "$t" && cat "$t" && rm -f "$t"`,
];

/** Every line the devbox mailed since the last take, over ssh; the mailbox is emptied. */
export const takeMailbox = async (runner: ManagedCommandRunner, remoteHost: string, mailbox: string): Promise<MailboxLine[]> => {
	const result = await runner.run(mailboxArgv(remoteHost, mailbox), { timeoutMs: MAILBOX_TIMEOUT_MS, source: "tunnels-mailbox" });
	if (result.exitCode !== 0) throw new Error(result.stderr.trim().slice(0, 500) || `ssh exited with status ${result.exitCode}.`);
	return parseMailbox(result.stdout);
};
