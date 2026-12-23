import type { Call } from "../../../../packages/client/src/index";
import {
  SettingId,
  type Saying,
  type Seen,
} from "../../../../packages/protocol/src/index";
import {
  listedWords,
  NOT_LISTENING,
  OVERLAY_EXCLUDED_SETTING,
  TEND_BUNDLE,
  type EarSeen,
  type Hearing,
} from "../../../../packages/protocol/src/overlay";
import type { Clock } from "../../../../packages/world/src/index";
import { noticeOf, outcomeOf } from "../outcome";
import { allowingOf, type Allowing } from "../overlay/senses";
import {
  NOT_WATCHING,
  pressFrom,
  pressHeard,
  pressWaited,
  watchingIn,
  type Pressed,
  type Wake,
} from "../overlay/watch";

export type EarPorts = {
  readonly allow: () => Promise<string | null>;
  readonly listen: (on: boolean) => Promise<string | null>;
  readonly heard: (
    after: number,
    seen: EarSeen | null,
  ) => Promise<Hearing | { readonly kind: "lost"; readonly why: string }>;
  readonly wake: () => Promise<Wake>;
};

export type Spoken =
  | Pressed
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "silent" }
  | { readonly kind: "stopped" };

export type Talking = {
  readonly listening: () => boolean;
  readonly watch: (changed: () => void) => () => void;
  readonly press: () => Promise<Spoken>;
};

export const TALK_WAIT_MS = 30_000;

export const HEARD_NOTHING = "Tend heard nothing, so nothing was sent.";

export const STOPPED_HIDDEN =
  "Tend stopped listening when it was hidden. Nothing was sent.";

export const WENT_TO_HOME =
  "You started with the wake word, so Home got your words.";

export const talkingOf = (
  ports: EarPorts,
  clock: Pick<Clock, "now">,
): Talking => {
  let run = 0;
  let listening = false;
  let allowed = false;
  const watchers = new Set<() => void>();
  const shown = (on: boolean): void => {
    listening = on;
    watchers.forEach((changed) => changed());
  };
  const unallowed = async (): Promise<string | null> => {
    if (allowed) return null;
    const why = await ports.allow();
    allowed = why === null;
    return why;
  };
  const end = async (): Promise<void> => {
    if (!(await ports.wake()).listen) await ports.listen(false);
  };
  const ended = async (mine: number, spoken: Spoken): Promise<Spoken> => {
    if (mine !== run) return { kind: "stopped" };
    shown(false);
    await end();
    return spoken;
  };

  const hear = async (mine: number, since: number): Promise<Spoken> => {
    let after = 0;
    let rearmed = false;
    let press = pressFrom(since);
    for (;;) {
      if (mine !== run) return { kind: "stopped" };
      const waited = pressWaited(press, clock.now());
      if (waited.pressed !== null) return waited.pressed;
      if (clock.now() - since >= TALK_WAIT_MS) return { kind: "silent" };
      const hearing = await ports.heard(after, null);
      if (mine !== run) return { kind: "stopped" };
      if (
        hearing.kind === "deaf" &&
        hearing.why === NOT_LISTENING &&
        !rearmed
      ) {
        rearmed = true;
        const refused = await ports.listen(true);
        if (refused !== null) return { kind: "refused", why: refused };
        continue;
      }
      if (hearing.kind !== "heard")
        return { kind: "refused", why: hearing.why };
      const { lines } = hearing;
      after = lines.at(-1)?.n ?? after;
      if (!lines.some((line) => line.kind === "said")) continue;
      const wake = await ports.wake();
      for (const line of lines) {
        const pressing = pressHeard(press, line, wake);
        if (pressing.pressed !== null) return pressing.pressed;
        press = pressing.press;
      }
    }
  };

  return {
    listening: () => listening,
    watch: (changed) => {
      watchers.add(changed);
      return () => {
        watchers.delete(changed);
      };
    },
    press: async () => {
      run += 1;
      if (listening) {
        shown(false);
        await end();
        return { kind: "stopped" };
      }
      const mine = run;
      shown(true);
      const denied = await unallowed();
      if (mine !== run) return { kind: "stopped" };
      const since = clock.now();
      const refused = denied ?? (await ports.listen(true));
      if (refused === null) return ended(mine, await hear(mine, since));
      if (mine !== run) return { kind: "stopped" };
      shown(false);
      return { kind: "refused", why: refused };
    },
  };
};

export const earPortsOf = (call: Call): EarPorts => ({
  allow: () => allowingOf(call)("hearing"),
  listen: async (listening) =>
    noticeOf(await call("overlay.listen", { listening })),
  heard: async (after, seen) => {
    const hearing = outcomeOf(await call("overlay.heard", { after, seen }));
    return hearing.kind === "answer"
      ? hearing.answer
      : { kind: "lost", why: hearing.why };
  },
  wake: async () => {
    const [listed, page] = await Promise.all([
      call("settings.listHere", {}).then(outcomeOf),
      call("overlay.there", {}).then(outcomeOf),
    ]);
    if (listed.kind !== "answer") return NOT_WATCHING;
    const chosen = watchingIn(
      (id) => listed.answer.find((one) => one.setting.id === id)?.setting.value,
    );
    const there = page.kind === "answer" && page.answer.there;
    return { ...chosen, listen: chosen.listen && there };
  },
});

const OVERLAY_EXCLUDED = SettingId.spelled(OVERLAY_EXCLUDED_SETTING);

export type Beside =
  | { readonly kind: "seen"; readonly seen: Seen }
  | { readonly kind: "hidden" }
  | { readonly kind: "refused"; readonly why: string };

export type Sighting = () => Promise<Beside>;

export const NO_EXCLUDED =
  "Tend could not read which apps to leave out of what it sees";

export const unseenWords = (why: string): string =>
  `Sent without what your screen shows: ${why}`;

export const sightingOf = (call: Call, allow: Allowing | null): Sighting => {
  let asked = false;
  const glance = (exclude: readonly string[]) =>
    call("overlay.glance", { exclude }).then(outcomeOf);
  return async () => {
    const listed = outcomeOf(await call("settings.listHere", {}));
    if (listed.kind !== "answer") return { kind: "refused", why: NO_EXCLUDED };
    const exclude = [
      ...listedWords(
        listed.answer.find((one) => one.setting.id === OVERLAY_EXCLUDED)
          ?.setting.value,
      ),
      TEND_BUNDLE,
    ];
    let glanced = await glance(exclude);
    if (glanced.kind !== "answer" && allow !== null && !asked) {
      asked = true;
      const why = await allow("seeing");
      if (why !== null) return { kind: "refused", why };
      glanced = await glance(exclude);
    }
    if (glanced.kind !== "answer") return { kind: "refused", why: glanced.why };
    const shown = glanced.answer;
    if (shown.kind === "hidden" || shown.app.trim() === "")
      return { kind: "hidden" };
    const { app, title, text } = shown;
    return { kind: "seen", seen: { app, title, text } };
  };
};

export const sayBeside = (call: Call, saying: Saying, seen: Seen | null) =>
  seen === null
    ? call("tendies.say", saying)
    : call("overlay.say", {
        words: saying.words,
        id: saying.id,
        pointed: saying.pointed,
        seen,
      });
