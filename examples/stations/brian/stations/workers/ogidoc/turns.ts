import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const BRIDGE_SCRIPT = `#!/bin/sh
dir="$1"
mkdir -p "$dir" || exit 1
n=$(( $(ls "$dir" | grep -c '\\.prompt$') + 1 ))
turn="$dir/turn-$n"
cat > "$turn.prompt.part" && mv "$turn.prompt.part" "$turn.prompt" || exit 1
trap 'touch "$turn.withdrawn"; exit 1' TERM INT HUP
while :; do
  [ -d "$dir" ] || exit 1
  if [ -f "$turn.withdrawn" ]; then exit 1; fi
  if [ -f "$turn.reply" ]; then cat "$turn.reply"; exit 0; fi
  sleep 0.2
done
`;

export type Turn = { readonly key: string; readonly prompt: string; readonly replied: boolean; readonly withdrawn: boolean };

/** A turn the bridge still waits on: neither answered nor withdrawn. */
export const isWaiting = (turn: Turn | null): turn is Turn => turn !== null && !turn.replied && !turn.withdrawn;

export type TurnFiles = {
	bridgeCommand(session: string): Promise<string>;
	latest(session: string): Promise<Turn | null>;
	reply(session: string, key: string, reply: string): Promise<void>;
	withdraw(session: string, key: string): Promise<void>;
};

const quoted = (path: string): string => `'${path.replace(/'/g, "'\\''")}'`;
const numberOf = (name: string): number => Number(/^turn-(\d+)\.prompt$/.exec(name)?.[1] ?? 0);
const exists = (names: ReadonlySet<string>, key: string, ending: string): boolean => names.has(`${key}.${ending}`);

/** Each Worker's Ogidoc turns as files under root: the bridge writes turn-N.prompt and waits for turn-N.reply or turn-N.withdrawn. */
export const turnFiles = (root: string): TurnFiles => {
	const dirOf = (session: string): string => {
		if (!/^[\w-]+$/.test(session)) throw new Error(`"${session}" is not a session id.`);
		return join(root, "turns", session);
	};
	const namesIn = async (session: string): Promise<readonly string[]> => readdir(dirOf(session)).catch(() => []);
	return {
		bridgeCommand: async (session) => {
			await mkdir(dirOf(session), { recursive: true });
			const bridge = join(root, "bridge.sh");
			await writeFile(bridge, BRIDGE_SCRIPT);
			return `sh ${quoted(bridge)} ${quoted(dirOf(session))}`;
		},
		latest: async (session) => {
			const names = await namesIn(session);
			const last = Math.max(0, ...names.map(numberOf));
			if (last === 0) return null;
			const key = `turn-${last}`;
			const held = new Set(names);
			return { key, prompt: await readFile(join(dirOf(session), `${key}.prompt`), "utf8"), replied: exists(held, key, "reply"), withdrawn: exists(held, key, "withdrawn") };
		},
		reply: async (session, key, reply) => {
			const part = join(dirOf(session), `${key}.reply.part`);
			await writeFile(part, reply, { flag: "wx" });
			await rename(part, join(dirOf(session), `${key}.reply`));
		},
		withdraw: (session, key) => writeFile(join(dirOf(session), `${key}.withdrawn`), ""),
	};
};
