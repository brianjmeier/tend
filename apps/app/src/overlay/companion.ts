import type { Call } from "../../../../packages/client/src/index";
import { SayId } from "../../../../packages/protocol/src/index";
import {
  type Glance,
  type Sight,
} from "../../../../packages/protocol/src/overlay";
import type { Clock, Ids } from "../../../../packages/world/src/index";
import { noticeOf, outcomeOf } from "../outcome";
import { becomes, type Stored } from "../stored/stored";
import { sensesFirst } from "./senses";
import {
  caughtUp,
  delivered,
  watchFrom,
  looked,
  NOT_WATCHING,
  OVERLAY_WATCH,
  watchingIn,
  type Watch,
  type Watching,
} from "./watch";

export type Glanced =
  | { readonly kind: "seen"; readonly glance: Glance }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "lost" };

export type CompanionPorts = {
  readonly read: () => Promise<Watching | null>;
  readonly write: (change: {
    readonly watch: boolean;
  }) => Promise<string | null>;
  readonly glance: () => Promise<Glanced>;
  readonly screen: (sight: Sight["n"]) => Promise<string | null>;
  readonly firstBlind: () => Promise<boolean>;
  readonly blindAgain: () => Promise<void>;
};

export type Said = {
  readonly words: string;
  readonly beside: boolean;
};

export type CompanionShown = {
  readonly watching: boolean;
  readonly said: Said | null;
};

export type Companion = {
  readonly shown: () => CompanionShown;
  readonly holdScreen: (held: boolean) => void;
  readonly hidden: (hidden: boolean) => void;
  readonly watch: (changed: () => void) => () => void;
  readonly reread: () => Promise<void>;
  readonly stop: () => void;
};

export const LOOK_AGAIN_MS = 5_000;

const LONGEST_WAIT_MS = 24 * 60 * 60_000;

export const NO_APP_YET =
  "I can't see any app yet. Ask me about one, and a card asks you.";

const WATCH_OVER = "Home's Tendy stopped watching: its time ran out.";

export const companionOf = (
  ports: CompanionPorts,
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">,
): Companion => {
  let chosen = NOT_WATCHING;
  let shown: CompanionShown = {
    watching: false,
    said: null,
  };
  let held = false;
  let hidden = false;
  let watch: Watch | null = null;
  let looking: unknown = null;
  let watchRun = 0;
  let reads = 0;
  let isBlindTold: boolean | null = null;
  const watchers = new Set<() => void>();
  const show = (change: Partial<CompanionShown>): void => {
    shown = { ...shown, ...change };
    watchers.forEach((changed) => changed());
  };
  const say = (said: string | null): void => {
    if (said !== null) show({ said: { words: said, beside: false } });
  };
  const trouble = (beside: boolean) => {
    let notice: Said | null = null;
    return (why: string | null): void => {
      if (why === null) {
        if (notice !== null && shown.said === notice) show({ said: null });
        notice = null;
      } else if (notice?.words !== why) {
        notice = { words: why, beside };
        show({ said: notice });
      }
    };
  };
  const screen = trouble(false);
  const seeing = trouble(true);
  const blind = trouble(true);
  const look = async (run: number): Promise<void> => {
    const glanced = await ports.glance();
    if (run !== watchRun || watch === null) return;
    if (glanced.kind === "lost")
      return void (looking = clock.setTimeout(
        () => void look(run),
        LOOK_AGAIN_MS,
      ));
    if (glanced.kind === "refused") return endWatch(glanced.why);
    seeing(null);
    if (
      isBlindTold !== true &&
      glanced.glance.kind !== "seen" &&
      !glanced.glance.any
    ) {
      isBlindTold = true;
      const isFirst = await ports.firstBlind();
      if (run !== watchRun || watch === null) return;
      if (isFirst) blind(NO_APP_YET);
    }
    if (glanced.glance.kind === "seen" || glanced.glance.any) mayBeBlindAgain();
    const next = looked(watch, glanced.glance, clock.now());
    if (next.kind === "over") return endWatch(WATCH_OVER);
    watch = next.watch;
    if (caughtUp(watch)) screen(null);
    if (next.send !== null && !held) {
      const why = await ports.screen(next.send.n);
      if (run !== watchRun) return;
      if (why === null) watch = delivered(watch, next.send, clock.now());
      screen(why);
    }
    if (run === watchRun)
      looking = clock.setTimeout(() => void look(run), next.nextIn);
  };

  const startWatch = (): void => {
    if (watch !== null && !hidden) return;
    watch ??= watchFrom(clock.now(), chosen.watchFor);
    if (hidden) waitOut(watch);
    else lookOn();
  };

  const waitOut = (paused: Watch): void => {
    clock.clearTimeout(looking);
    const left = paused.until - clock.now();
    if (left <= 0) return void endWatch(WATCH_OVER);
    looking = clock.setTimeout(
      () => waitOut(paused),
      Math.min(left, LONGEST_WAIT_MS),
    );
  };

  const lookOn = (): void => {
    watchRun += 1;
    clock.clearTimeout(looking);
    show({ watching: true });
    const run = watchRun;
    looking = clock.setTimeout(() => void look(run), 0);
  };

  const lookAway = (): void => {
    watchRun += 1;
    clock.clearTimeout(looking);
    show({ watching: false });
  };

  const quietWatch = (): void => {
    watch = null;
    lookAway();
  };

  const mayBeBlindAgain = (): void => {
    blind(null);
    if (isBlindTold === false) return;
    isBlindTold = false;
    void ports.blindAgain();
  };

  const turnedOff = (): void => {
    if (watch === null) return;
    mayBeBlindAgain();
    quietWatch();
  };

  const endWatch = async (why: string): Promise<void> => {
    turnedOff();
    chosen = { ...chosen, watch: false };
    if (why === WATCH_OVER) say(why);
    else seeing(why);
    say(await ports.write({ watch: false }));
  };

  const follow = (next: Watching): void => {
    if (watch !== null)
      watch = {
        ...watch,
        until: watch.until - chosen.watchFor + next.watchFor,
      };
    chosen = next;
    if (next.watch) startWatch();
    else turnedOff();
  };

  return {
    shown: () => shown,
    holdScreen: (next) => {
      held = next;
    },
    hidden: (next) => {
      if (next === hidden) return;
      hidden = next;
      if (hidden) {
        lookAway();
        if (watch !== null) waitOut(watch);
        return;
      }
      if (watch !== null) lookOn();
    },
    watch: (changed) => {
      watchers.add(changed);
      return () => {
        watchers.delete(changed);
      };
    },
    reread: async () => {
      reads += 1;
      const run = reads;
      const read = await ports.read();
      if (read !== null && run === reads) follow(read);
    },
    stop: () => {
      reads += 1;
      quietWatch();
    },
  };
};

const BLIND_TOLD = "overlay.blindTold";

export const companionPortsOf = (
  call: Call,
  stored: Stored,
  ids: Ids,
): CompanionPorts => ({
  read: async () => {
    const listed = outcomeOf(await call("settings.listHere", {}));
    return listed.kind === "answer"
      ? watchingIn(
          (id) =>
            listed.answer.find((one) => one.setting.id === id)?.setting.value,
        )
      : null;
  },
  write: async (change) => {
    const write = sensesFirst(call, (id, value) =>
      call("settings.writeHere", { id, path: [], value }),
    );
    return noticeOf(await write(OVERLAY_WATCH, change.watch));
  },
  glance: async () => {
    const glanced = outcomeOf(await call("overlay.glance", {}));
    if (glanced.kind === "answer")
      return { kind: "seen", glance: glanced.answer };
    return glanced.kind === "refused" && glanced.cause === "unreachable"
      ? { kind: "lost" }
      : { kind: "refused", why: glanced.why };
  },
  screen: async (sight) =>
    noticeOf(
      await call("overlay.tell", { id: SayId.spelled(ids.mint()), sight }),
    ),
  firstBlind: async () => {
    let first = false;
    await stored.change(
      BLIND_TOLD,
      (told) => {
        first = told !== true;
        return becomes(true);
      },
      "once",
    );
    return first;
  },
  blindAgain: async () => {
    await stored.change(BLIND_TOLD, () => becomes(null), "once");
  },
});
