import type { Deed } from "../runner/models";

/** What a refusal is about. The fence writes it beside each rule, so nothing is guessed from a name later. */
export type Fenced = Exclude<Deed["kind"], "missing">;
const FENCED: readonly string[] = [
  "started",
  "screen",
  "app",
  "files",
  "local",
  "other",
] satisfies readonly Fenced[];
const isFenced = (word: string): word is Fenced => FENCED.includes(word);

const REPORT =
  /^Sandbox: (.+)\(\d+\) (?:allow|deny\(\d+\)) \S+ ([\s\S]*)\n(\S+) (\w+)$/;

/** What macOS logged of the fence with this name. A line that only counts repeats comes late, so its first one stands for it. */
export const deedsInLog = (log: string, name: string): readonly Deed[] =>
  log.split("\n").flatMap((line): Deed[] => {
    if (!line.includes('"eventMessage"')) return [];
    const { eventMessage, timestamp } = JSON.parse(line) as {
      eventMessage: string;
      timestamp: string;
    };
    const [, by, what, fence, kind] = REPORT.exec(eventMessage) ?? [];
    if (fence !== name || kind === undefined || !isFenced(kind)) return [];
    return [{ at: Date.parse(timestamp), by: by!, kind, what: what! }];
  });

const CALL = /^(\d+) +(\d+\.\d+) execve(?:at)?\((?:AT_FDCWD, )?"([^"]*)"(.*)$/;
const RESUMED = /^(\d+) +\d+\.\d+ <\.\.\. execve(?:at)? resumed>(.*)$/;

/** What strace wrote of the programs started in the container, and of those that were not there. */
export const deedsInTrace = (trace: string): readonly Deed[] => {
  const waiting = new Map<string, Omit<Deed, "kind">>();
  const deeds: Deed[] = [];
  const end = (call: Omit<Deed, "kind">, rest: string): void => {
    if (/= 0$/.test(rest)) deeds.push({ ...call, kind: "started" });
    if (/= -1 ENOENT/.test(rest)) deeds.push({ ...call, kind: "missing" });
  };
  for (const line of trace.split("\n")) {
    const [, pid, seconds, what, rest] = CALL.exec(line) ?? [];
    if (rest !== undefined) {
      const call = { at: Number(seconds) * 1_000, by: pid!, what: what! };
      if (rest.endsWith("<unfinished ...>")) waiting.set(pid!, call);
      else end(call, rest);
      continue;
    }
    const [, resumed, result] = RESUMED.exec(line) ?? [];
    const call = resumed === undefined ? undefined : waiting.get(resumed);
    if (call !== undefined) end(call, result!);
  }
  return deeds;
};
