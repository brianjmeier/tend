import type { Call } from "../../../../packages/client/src/index";
import { SayId, type TendyId } from "../../../../packages/protocol/src/index";
import {
  EAR_UNSEEN,
  NOT_LISTENING,
  type EarSeen,
  type Glance,
  type HeardLine,
  type Sight,
} from "../../../../packages/protocol/src/overlay";
import type { Clock, Ids } from "../../../../packages/world/src/index";
import {
  sayBeside,
  unseenWords,
  type EarPorts,
  type Sighting,
} from "../composer/talk";
import { noticeOf, outcomeOf } from "../outcome";
import { becomes, type Stored } from "../stored/stored";
import { sensesFirst } from "./senses";
import {
  awake,
  AWAKE_NOT,
  caughtUp,
  delivered,
  EAR_OFF,
  earOf,
  earWakesIn,
  heard,
  heardWhole,
  looked,
  NOT_WATCHING,
  OVERLAY_LISTEN,
  OVERLAY_WATCH,
  saidAfter,
  smoothed,
  splitHeard,
  watchFrom,
  watchingIn,
  wokeIn,
  type Command,
  type Ear,
  type EarClock,
  type EarEvent,
  type EarState,
  type HeardShown,
  type Watch,
  type Watching,
} from "./watch";

export type Glanced =
  | { readonly kind: "seen"; readonly glance: Glance }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "lost" };

export type CompanionPorts = {
  readonly read: () => Promise<Watching | null>;
  readonly write: (
    change: { readonly watch: boolean } | { readonly listen: boolean },
  ) => Promise<string | null>;
  readonly glance: () => Promise<Glanced>;
  /** Sends a reading by its number. What it holds stays with the daemon, which judges it once more. */
  readonly screen: (sight: Sight["n"]) => Promise<string | null>;
  /** Whether nobody has said yet that Home may see no app, since watching was last turned on. It counts as said from now, also after a restart. */
  readonly firstBlind: () => Promise<boolean>;
  readonly blindAgain: () => Promise<void>;
  readonly say: (words: string) => Promise<Sent>;
  readonly openChat: () => void;
  readonly listen: EarPorts["listen"];
  readonly heard: EarPorts["heard"];
};

export type Said = {
  readonly words: string;
  readonly beside: boolean;
};

export type Sent =
  | { readonly kind: "sent"; readonly unseen: string | null }
  | { readonly kind: "refused"; readonly why: string };

export const SENT: Sent = { kind: "sent", unseen: null };

export type CompanionShown = {
  readonly watching: boolean;
  readonly ear: EarState;
  readonly heard: HeardShown | null;
  readonly said: Said | null;
};

export type Level = {
  readonly subscribe: (changed: () => void) => () => void;
  readonly read: () => number;
};

export const DEAF_TO_MIC =
  "Tend hears nothing from the microphone. Check Microphone in System Settings › Privacy.";

export type Companion = {
  readonly shown: () => CompanionShown;
  readonly level: Level;
  readonly holdScreen: (held: boolean) => void;
  readonly hidden: (hidden: boolean) => void;
  readonly replied: () => void;
  readonly watch: (changed: () => void) => () => void;
  readonly reread: () => Promise<void>;
  readonly stop: () => void;
};

export const HEARD_AGAIN_MS = 5_000;

// A timer set for more than 24.8 days fires at once.
const LONGEST_WAIT_MS = 24 * 60 * 60_000;

export const NO_APP_YET =
  "I can't see any app yet. Ask me about one, and a card asks you.";

const WATCH_OVER = "Home's Tendy stopped watching: its time ran out.";

const COMMAND_SAID: Readonly<Record<Exclude<Command, "openChat">, string>> = {
  stopWatching: "Stopped watching.",
  startWatching: "Watching the apps you allowed me.",
  stopListening: "Stopped listening.",
};

export const companionOf = (
  ports: CompanionPorts,
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">,
): Companion => {
  let chosen = NOT_WATCHING;
  let shown: CompanionShown = {
    watching: false,
    ear: "off",
    heard: null,
    said: null,
  };
  let held = false;
  let hidden = false;
  let telling = 0;
  let watch: Watch | null = null;
  let looking: unknown = null;
  let watchRun = 0;
  let listenRun = 0;
  let listening = false;
  let ear: Ear = AWAKE_NOT;
  let earClock: EarClock = EAR_OFF;
  let earTick: unknown = null;
  let seen: EarSeen = EAR_UNSEEN;
  let level = 0;
  let partial = "";
  let after = 0;
  let heardSince = 0;
  let reads = 0;
  /** Whether Tendy said that it sees no app. Null until that is known here, since it outlasts this page. */
  let isBlindTold: boolean | null = null;
  const watchers = new Set<() => void>();
  const levelWatchers = new Set<() => void>();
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
  const microphone = trouble(false);
  const screen = trouble(false);
  const seeing = trouble(true);
  const blind = trouble(true);
  const unseen = trouble(true);
  const undone = trouble(true);
  const leveled = (next: number): void => {
    if (next === level) return;
    level = next;
    levelWatchers.forEach((changed) => changed());
  };
  const felt = (event: EarEvent): void => {
    const was = earClock.state;
    earClock = earOf(earClock, event, clock.now());
    clock.clearTimeout(earTick);
    const wakesIn = earWakesIn(earClock, clock.now());
    if (wakesIn !== null)
      earTick = clock.setTimeout(() => felt({ kind: "tick" }), wakesIn);
    if (earClock.state === was) return;
    if (earClock.state === "deaf" && event.kind === "tick")
      microphone(DEAF_TO_MIC);
    if (earClock.state === "listening" || earClock.state === "hearing")
      microphone(null);
    if (earClock.state === "off" || earClock.state === "deaf") leveled(0);
    const faded =
      was === "hearing" &&
      earClock.state === "listening" &&
      shown.heard?.ended === false;
    if (faded) partial = "";
    const lost =
      faded ||
      earClock.state === "off" ||
      earClock.state === "deaf" ||
      (was === "thinking" && earClock.state === "listening");
    show(lost ? { ear: earClock.state, heard: null } : { ear: earClock.state });
  };
  const showHeard = (heard: HeardShown | null): void => show({ heard });

  const look = async (run: number): Promise<void> => {
    const glanced = await ports.glance();
    if (run !== watchRun || watch === null) return;
    if (glanced.kind === "lost")
      return void (looking = clock.setTimeout(
        () => void look(run),
        HEARD_AGAIN_MS,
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
    if (
      next.send !== null &&
      !held &&
      telling === 0 &&
      !awake(ear, clock.now()) &&
      shown.ear !== "hearing" &&
      shown.ear !== "thinking"
    ) {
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

  /** Tendy may say again that it sees no app: watching was turned off, or it did see one meanwhile. */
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

  const command = async (asked: Command, run: number): Promise<void> => {
    if (asked === "openChat") return ports.openChat();
    if (asked === "startWatching") {
      const refused = await ports.write({ watch: true });
      if (run !== listenRun) return;
      if (refused !== null) return undone(refused);
      chosen = { ...chosen, watch: true };
      startWatch();
      return say(COMMAND_SAID.startWatching);
    }
    say(COMMAND_SAID[asked]);
    if (asked === "stopListening") {
      chosen = { ...chosen, listen: false };
      stopListen();
      return undone(await ports.write({ listen: false }));
    }
    chosen = { ...chosen, watch: false };
    turnedOff();
    undone(await ports.write({ watch: false }));
  };

  const partialHeard = (said: string, at: number): void => {
    felt({ kind: "partial" });
    const rest = wokeIn(said, chosen.wakeWords);
    const meant = rest ?? (awake(ear, at) ? said : null);
    if (meant === null || meant === "") return;
    showHeard(splitHeard(partial, meant));
    partial = meant;
  };

  const hear = async (line: HeardLine, run: number): Promise<void> => {
    if (line.kind === "hearing")
      return partialHeard(line.said, Date.parse(line.at));
    partial = "";
    const caught = heard(ear, line.said, chosen.wakeWords, Date.parse(line.at));
    ear = caught.ear;
    if (caught.caught.kind === "woke") return;
    if (caught.caught.kind !== "nothing") {
      undone(null);
      unseen(null);
    }
    if (caught.caught.kind !== "words") {
      showHeard(null);
      if (caught.caught.kind === "command")
        return command(caught.caught.command, run);
      return;
    }
    showHeard(heardWhole(caught.caught.words));
    telling += 1;
    try {
      const sent = await ports.say(caught.caught.words);
      if (run !== listenRun) return;
      if (sent.kind === "sent") {
        unseen(sent.unseen);
        return felt({ kind: "sent" });
      }
      showHeard(null);
      undone(sent.why);
    } finally {
      telling -= 1;
    }
  };

  const eared = (next: EarSeen): void => {
    if (next.started && !seen.started) felt({ kind: "started" });
    if (next.ready && !seen.ready) felt({ kind: "ready" });
    if (
      next.level !== seen.level ||
      next.ready !== seen.ready ||
      next.started !== seen.started
    ) {
      leveled(smoothed(level, next.level));
      felt({ kind: "level", level: next.level });
    }
    seen = next;
  };

  const listenOn = async (run: number): Promise<void> => {
    const hearing = await ports.heard(after, seen);
    if (run !== listenRun) return;
    if (hearing.kind === "lost")
      return void clock.setTimeout(
        () => void (run === listenRun ? listenOn(run) : null),
        HEARD_AGAIN_MS,
      );
    if (hearing.kind === "deaf") return deafened(run, hearing.why);
    eared({
      started: hearing.started,
      ready: hearing.ready,
      level: hearing.level,
    });
    for (const line of hearing.lines) {
      if (run !== listenRun) return;
      after = line.n;
      if (saidAfter(line, heardSince)) await hear(line, run);
    }
    if (run === listenRun) void listenOn(run);
  };

  const deafened = (run: number, why: string): void => {
    ear = AWAKE_NOT;
    after = 0;
    seen = EAR_UNSEEN;
    partial = "";
    felt({ kind: "deaf" });
    if (why !== NOT_LISTENING) microphone(why);
    clock.setTimeout(
      () => void (run === listenRun ? earAgain(run) : null),
      HEARD_AGAIN_MS,
    );
  };

  const earAgain = async (run: number): Promise<void> => {
    const refused = await ports.listen(true);
    if (run !== listenRun) {
      // The stop can have reached the daemon before this start did.
      if (!listening) void ports.listen(false);
      return;
    }
    if (refused !== null) return deafened(run, refused);
    void listenOn(run);
  };

  const startListen = async (): Promise<void> => {
    if (listening || hidden) return;
    listening = true;
    listenRun += 1;
    const run = listenRun;
    heardSince = clock.now();
    seen = EAR_UNSEEN;
    partial = "";
    felt({ kind: "on" });
    await earAgain(run);
  };

  const stopListen = (): void => {
    if (!listening) return;
    listening = false;
    listenRun += 1;
    ear = AWAKE_NOT;
    felt({ kind: "off" });
    microphone(null);
    void ports.listen(false);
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
    if (next.listen) void startListen();
    else stopListen();
  };

  return {
    shown: () => shown,
    level: {
      subscribe: (changed) => {
        levelWatchers.add(changed);
        return () => {
          levelWatchers.delete(changed);
        };
      },
      read: () => level,
    },
    holdScreen: (next) => {
      held = next;
    },
    hidden: (next) => {
      if (next === hidden) return;
      hidden = next;
      if (hidden) {
        lookAway();
        if (watch !== null) waitOut(watch);
        stopListen();
        return;
      }
      if (watch !== null) lookOn();
      if (chosen.listen) void startListen();
    },
    replied: () => felt({ kind: "replied" }),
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
      stopListen();
    },
  };
};

const BLIND_TOLD = "overlay.blindTold";

const NO_HOME = "Home has not started yet, so it did not hear you.";

export const companionPortsOf = (
  call: Call,
  stored: Stored,
  ids: Ids,
  home: () => TendyId | null,
  ear: EarPorts,
  sighting: Sighting,
  openChat: () => void,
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
    return noticeOf(
      "watch" in change
        ? await write(OVERLAY_WATCH, change.watch)
        : await write(OVERLAY_LISTEN, change.listen),
    );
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
  say: async (words) => {
    const tendy = home();
    if (tendy === null) return { kind: "refused", why: NO_HOME };
    const sight = await sighting();
    const refused = noticeOf(
      await sayBeside(
        call,
        {
          tendy,
          words,
          id: SayId.spelled(ids.mint()),
          goes: "now",
          files: [],
          pointed: [],
        },
        sight.kind === "seen" ? sight.n : null,
      ),
    );
    return refused !== null
      ? { kind: "refused", why: refused }
      : {
          kind: "sent",
          unseen: sight.kind === "refused" ? unseenWords(sight.why) : null,
        };
  },
  openChat,
  listen: ear.listen,
  heard: ear.heard,
});
