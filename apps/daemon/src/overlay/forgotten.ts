import {
  decodedOr,
  list,
  struct,
  text,
} from "../../../../packages/protocol/src/index";
import {
  sleep,
  thrownWords,
  within,
  type Clock,
} from "../../../../packages/world/src/index";
import { ASK_AGAIN_MS } from "../machines/waiting";
import { partKey } from "../runtime/stores";
import type { Writer } from "../state/index";
import type { HomeSees, Signed } from "./index";
import { isAsMuch } from "./may";

/** What Home might see when something of the screen last went to it. It stays as it was until what waits for Home is dropped, so that Tend can end at any moment. Null when that is still to be done whatever Home may see. */
export const HOME_SAW = partKey(["overlay", "home-saw"]);

const homeSaw = struct<HomeSees>({
  allowed: list(struct<Signed>({ bundle: text, team: text })),
  exclude: list(text),
});

const SEES_NOTHING: HomeSees = { allowed: [], exclude: [] };

/** Each says why what waits of the screen for Home is not dropped yet, or null when nothing is left to drop. */
export type HomeSaw = {
  /** Drops it when Home may see less now than when something last went to it. */
  followed(): Promise<string | null>;
  /** The same for the person, who waits for it two seconds at most. It goes on without them. */
  soon(): Promise<string | null>;
  /** The same for what just went by these lists, which may have become less on its way. */
  went(before: HomeSees | null): Promise<string | null>;
  /** Tries again what was refused, at once when a machine connects and else less often after each refusal, until the signal ends it. */
  follow(
    connected: (heard: () => void, signal: AbortSignal) => void,
    signal: AbortSignal,
  ): Promise<void>;
};

/** How long the person waits for what Tend does beside what they asked. */
export const SOON_MS = 2_000;

export const LATE = "it did not answer in time";

export const ASK_AGAIN_AT_MOST_MS = 60_000;

export const UNDROPPED =
  "what was read of the screen may still wait for Home; Tend keeps trying";

export const undroppedWords = (why: string): string =>
  `What was read of the screen before may still wait for Home: ${why.replace(/\.$/, "")}. Tend keeps trying. Until then, watching tells Home nothing, and your words go with only the name of the app.`;

export const homeSawOn = ({
  writer,
  clock,
  isHome,
  sees,
  forget,
  report,
}: {
  readonly writer: Writer;
  readonly clock: Clock;
  /** Whether a Home is known. One that was not heard of yet is asked later. */
  readonly isHome: () => boolean;
  readonly sees: () => HomeSees | null;
  /** Has what waits of the screen for Home dropped. Why it was not, or null. */
  readonly forget: () => Promise<string | null>;
  readonly report: (what: string, error: unknown) => void;
}): HomeSaw => {
  let failed: string | null = null;
  let last: Promise<string | null> = Promise.resolve(null);
  // One at a time, or an earlier list could be kept over a later one.
  const inTurn = (work: () => Promise<string | null>) => {
    last = last.then(async () => {
      try {
        const why = await work();
        failed = null;
        return why;
      } catch (error) {
        const why = thrownWords(error);
        if (why !== failed) report(UNDROPPED, error);
        failed = why;
        return why;
      }
    });
    return last;
  };
  const keep = async (): Promise<string | null> => {
    if (!isHome()) return null;
    const now = sees() ?? SEES_NOTHING;
    const kept = writer.doc().part(HOME_SAW);
    const before = decodedOr<HomeSees | null>(homeSaw, kept, null);
    const why = isAsMuch(now, before) ? null : await forget();
    if (why === null && JSON.stringify(now) !== JSON.stringify(before))
      await writer.commit(() => new Map([[HOME_SAW, now]]));
    return why;
  };
  const followed = () => inTurn(keep);
  return {
    followed,
    soon: () => within(clock, SOON_MS, followed(), () => LATE),
    went: async (before) =>
      isAsMuch(sees(), before)
        ? null
        : inTurn(async () => {
            await writer.commit(() => new Map([[HOME_SAW, null]]));
            return keep();
          }),
    follow: async (connected, signal) => {
      connected(() => void followed(), signal);
      let wait = ASK_AGAIN_MS;
      while (!signal.aborted) {
        const isDone = (await followed()) === null;
        await sleep(clock, wait, signal).catch(() => undefined);
        wait = isDone ? ASK_AGAIN_MS : Math.min(wait * 2, ASK_AGAIN_AT_MOST_MS);
      }
    },
  };
};
