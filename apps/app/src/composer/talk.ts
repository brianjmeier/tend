import type { Call } from "../../../../packages/client/src/index";
import {
  SettingId,
  type KeptFile,
  type TendyId,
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
import { uploaded } from "../conversation/upload";
import { noticeOf, outcomeOf } from "../outcome";
import { bytesOf } from "../terminal/port";
import { allowingOf } from "../overlay/senses";
import {
  NOT_WATCHING,
  OVERLAY_ON,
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

  const hear = async (
    mine: number,
    since: number,
    heardWith: Wake,
  ): Promise<Spoken> => {
    let after = 0;
    let rearmed = false;
    let press = pressFrom(since, heardWith);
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
      for (const line of hearing.lines) {
        const pressing = pressHeard(press, line);
        if (pressing.pressed !== null) return pressing.pressed;
        press = pressing.press;
        after = line.n;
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
      const [heardWith, denied] = await Promise.all([
        ports.wake(),
        unallowed(),
      ]);
      if (mine !== run) return { kind: "stopped" };
      const since = clock.now();
      const refused = denied ?? (await ports.listen(true));
      if (refused === null)
        return ended(mine, await hear(mine, since, heardWith));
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
    const listed = outcomeOf(await call("settings.listHere", {}));
    if (listed.kind !== "answer") return NOT_WATCHING;
    const valueOf = (id: SettingId) =>
      listed.answer.find((one) => one.setting.id === id)?.setting.value;
    const watching = watchingIn(valueOf);
    return {
      listen: watching.listen && valueOf(OVERLAY_ON) === "on",
      wakeWords: watching.wakeWords,
    };
  },
});

const OVERLAY_EXCLUDED = SettingId.spelled(OVERLAY_EXCLUDED_SETTING);

export type Shot =
  | { readonly kind: "kept"; readonly file: KeptFile }
  | { readonly kind: "refused"; readonly why: string };

export type Shooting = (tendy: TendyId) => Promise<Shot>;

export const NO_EXCLUDED =
  "Tend could not read which apps to leave out of a screenshot";

export const unshotWords = (why: string): string =>
  `Sent without a screenshot: ${why}`;

export const shootingOf =
  (call: Call): Shooting =>
  async (tendy) => {
    const listed = outcomeOf(await call("settings.listHere", {}));
    if (listed.kind !== "answer") return { kind: "refused", why: NO_EXCLUDED };
    const excluded = listedWords(
      listed.answer.find((one) => one.setting.id === OVERLAY_EXCLUDED)?.setting
        .value,
    );
    const shot = outcomeOf(
      await call("overlay.shot", { exclude: [...excluded, TEND_BUNDLE] }),
    );
    if (shot.kind !== "answer") return { kind: "refused", why: shot.why };
    const bytes = bytesOf(shot.answer.image);
    const kept = await uploaded(call, tendy, {
      name: shot.answer.name,
      mimeType: shot.answer.mimeType,
      sizeBytes: bytes.byteLength,
      bytes: async () => bytes,
    });
    return kept.kind === "kept" ? kept : { kind: "refused", why: kept.why };
  };
