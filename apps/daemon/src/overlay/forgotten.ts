import {
  decodedOr,
  list,
  struct,
  text,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Writer } from "../state/index";
import type { HomeSees, Signed } from "./index";
import { isAsMuch } from "./may";

/** What Home might see when something of the screen last went to it, or when that last changed. Kept, so that Tend can end at any moment. */
export const HOME_SAW = partKey(["overlay", "home-saw"]);

const homeSaw = struct<HomeSees>({
  allowed: list(struct<Signed>({ bundle: text, team: text })),
  exclude: list(text),
});

/** Has what waits of the screen dropped, unless Home may see at least as much as when this was last asked. */
export const forgetsWhenLess =
  ({
    writer,
    sees,
    forget,
  }: {
    readonly writer: Writer;
    readonly sees: () => HomeSees | null;
    readonly forget: () => Promise<void>;
  }) =>
  async (): Promise<void> => {
    const kept = writer.doc().part(HOME_SAW);
    const before = kept === null ? null : decodedOr(homeSaw, kept, null);
    const now = sees();
    if (!isAsMuch(now, before)) await forget();
    // Only once that is done, or a start in between would not know that it was still to do.
    if (JSON.stringify(now) !== JSON.stringify(before))
      await writer.commit(() => new Map([[HOME_SAW, now]]));
  };
