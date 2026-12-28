import { placeWordsOf } from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import { noticed, type Noticing } from "../upgrades/notice";

const NOTIFIED = partKey(["upgrades", "older-git-notice"]);

export const olderGitWords = (machine: string, said: string): string =>
  `Tend runs ${said} on ${placeWordsOf(machine)}, which is older than Git 2.41, so it keeps a line in each repository it manages there that turns off filters, Git LFS among them, for every Git command in Tend's worktrees, the person's own included. Tell the person: a git add there of a file Git LFS tracks commits the whole file instead of its pointer. Updating Git on that machine to 2.41 or newer avoids it, and Tend then removes its line.`;

export const tellOlderGit = (
  noticing: Noticing,
  machine: string,
  olderGit: (signal: AbortSignal) => Promise<string | null>,
): Promise<void> =>
  noticed(noticing, NOTIFIED, async () => {
    const said = await olderGit(noticing.signal);
    return said === null ? null : olderGitWords(machine, said);
  });
