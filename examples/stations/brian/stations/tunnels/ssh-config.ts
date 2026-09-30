type HostStanza = { readonly hosts: readonly string[]; readonly lines: readonly string[] };

/** `~/.ssh/config` cut at each `Host` line: the aliases it names and the lines under it. */
const hostStanzasOf = (config: string): HostStanza[] =>
	config.split(/^(?=[ \t]*Host[ \t])/im).map((stanza) => {
		const lines = stanza.split("\n").map((raw) => raw.trim());
		const head = /^Host\s+(.+)$/i.exec(lines[0] ?? "");
		return { hosts: head === null ? [] : head[1]!.split(/\s+/), lines };
	});

const userNamedOn = (line: string): string[] => {
	const user = /^User\s+(\S+)$/i.exec(line);
	return user === null ? [] : [user[1]!];
};

/** The ssh user `~/.ssh/config` names for a host alias, if any. */
export const sshUserOf = (config: string, host: string): string | undefined =>
	hostStanzasOf(config).filter((stanza) => stanza.hosts.includes(host)).flatMap((stanza) => stanza.lines.flatMap(userNamedOn)).at(0);
