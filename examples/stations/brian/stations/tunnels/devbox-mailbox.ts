import type { ManagedCommandRunner } from "./lib/managed-command";
import { causeOf } from "./lib/text";
import { isTunnelPort, PORT_MAX, PORT_MIN, type TunnelRequestVerb } from "./lib/tunnel-requests";

export type TunnelRequest = { readonly verb: TunnelRequestVerb; readonly port: number };

export type MailboxLine = { readonly line: string; readonly request: TunnelRequest | undefined };

export const NOT_A_REQUEST = `Not a request: expected "<port>", "open <port>" or "close <port>" with a port between ${PORT_MIN} and ${PORT_MAX}.`;

const MAILBOX_TIMEOUT_MS = 12_000;

export const tunnelPortOf = (digits: string): number | undefined => {
	const port = /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
	return isTunnelPort(port) ? port : undefined;
};

const isMailboxRequest = (line: string): boolean => line.length > 0 && !line.startsWith("#");

const requestOf = (line: string): TunnelRequest | undefined => {
	const match = /^(?:(open|close)\s+)?(\d+)$/.exec(line);
	const port = match === null ? undefined : tunnelPortOf(match[2]!);
	if (match === null || port === undefined) return undefined;
	return { verb: match[1] === "close" ? "close" : "open", port };
};

export const parseMailbox = (text: string): MailboxLine[] =>
	text.split("\n").map((raw) => raw.trim()).filter(isMailboxRequest).map((line) => ({ line, request: requestOf(line) }));

const mailboxArgv = (remoteHost: string, mailbox: string): readonly string[] => [
	"ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", remoteHost,
	`f=$HOME/${mailbox}; [ -f "$f" ] || exit 0; t="$f.$$"; mv "$f" "$t" && cat "$t" && rm -f "$t"`,
];

export const takeMailbox = async (runner: ManagedCommandRunner, remoteHost: string, mailbox: string): Promise<MailboxLine[]> => {
	const result = await runner.run(mailboxArgv(remoteHost, mailbox), { timeoutMs: MAILBOX_TIMEOUT_MS, source: "tunnels-mailbox" });
	if (result.exitCode !== 0) throw new Error(causeOf(result.stderr) || `ssh exited with status ${result.exitCode}.`);
	return parseMailbox(result.stdout);
};
