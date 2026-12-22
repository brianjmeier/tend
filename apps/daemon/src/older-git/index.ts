import {
  placeWordsOf,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Pulse } from "../serve/pulse";
import type { Writer } from "../state/index";

const NOTIFIED = partKey(["upgrades", "older-git-notice"]);

export const olderGitWords = (machine: string, said: string): string =>
  `Tend runs ${said} on ${placeWordsOf(machine)}, which is older than Git 2.41, so it keeps a line in each repository it manages there that turns off filters, Git LFS among them, for every Git command in Tend's worktrees, the person's own included. Tell the person: a git add there of a file Git LFS tracks commits the whole file instead of its pointer. Updating Git on that machine to 2.41 or newer avoids it, and Tend then removes its line.`;

export async function tellOlderGit(
  writer: Writer,
  machine: string,
  olderGit: (signal: AbortSignal) => Promise<string | null>,
  home: () => TendyId | null,
  tell: (id: TendyId, words: string) => Promise<void>,
  changes: Pick<Pulse, "sequence" | "after">,
  signal: AbortSignal,
) {
  if (writer.doc().part(NOTIFIED) !== null) return;
  const said = await olderGit(signal);
  if (said === null) return;
  while (!signal.aborted) {
    const recipient = home();
    if (recipient !== null) {
      await tell(recipient, olderGitWords(machine, said));
      await writer.commit(() => new Map([[NOTIFIED, true]]));
      return;
    }
    await changes.after(changes.sequence(), signal);
  }
}
