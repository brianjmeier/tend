import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Pulse } from "../serve/pulse";
import type { PartKey, Writer } from "../state/index";

export type Noticing = {
  readonly writer: Writer;
  /** Home, once this machine can write to it. */
  readonly home: () => TendyId | null;
  readonly tell: (home: TendyId, words: string) => Promise<void>;
  readonly changes: Pick<Pulse, "sequence" | "after">;
  readonly signal: AbortSignal;
};

/** Tells Home once of something on this machine, as soon as Home is reached. Null words tell nothing. */
export const noticed = async (
  { writer, home, tell, changes, signal }: Noticing,
  key: PartKey,
  words: () => Promise<string | null>,
): Promise<void> => {
  if (writer.doc().part(key) !== null) return;
  const said = await words();
  if (said === null) return;
  while (!signal.aborted) {
    const recipient = home();
    if (recipient !== null) {
      await tell(recipient, said);
      await writer.commit(() => new Map([[key, true]]));
      return;
    }
    await changes.after(changes.sequence(), signal);
  }
};
