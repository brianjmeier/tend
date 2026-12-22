import { SettingId, type Json } from "../../../../packages/protocol/src/index";
import {
  listedWords,
  OVERLAY_EXCLUDED_SETTING,
  OVERLAY_LISTEN_SETTING,
  OVERLAY_ON_SETTING,
  OVERLAY_WAKE_WORDS_SETTING,
  OVERLAY_WATCH_FOR_SETTING,
  OVERLAY_WATCH_SETTING,
  WAKE_WORDS_DEFAULT,
  WATCH_FOR_DEFAULT_MS,
  type Glance,
  type HeardLine,
  type Sight,
} from "../../../../packages/protocol/src/overlay";

type Looks = Pick<Sight, "fingerprint" | "app" | "title">;

export const CHANGED_GREY = 6;

const greysOf = (fingerprint: string): readonly number[] | null => {
  try {
    return Array.from(atob(fingerprint), (letter) => letter.charCodeAt(0));
  } catch {
    return null;
  }
};

export const changedEnough = (before: Looks, after: Looks): boolean => {
  if (before.app !== after.app || stable(before.title) !== stable(after.title))
    return true;
  const one = greysOf(before.fingerprint);
  const other = greysOf(after.fingerprint);
  if (
    one === null ||
    other === null ||
    one.length === 0 ||
    one.length !== other.length
  )
    return before.fingerprint !== after.fingerprint;
  const apart = one.reduce(
    (sum, grey, at) => sum + Math.abs(grey - (other[at] ?? grey)),
    0,
  );
  return apart / one.length > CHANGED_GREY;
};

export const SETTLE_MS = 2_000;

export const COOL_MS = 20_000;

export const PACES: readonly {
  readonly stillFor: number;
  readonly every: number;
}[] = [
  { stillFor: 30_000, every: 5_000 },
  { stillFor: 10_000, every: 2_000 },
  { stillFor: 0, every: 1_000 },
];

const paceOf = (stillFor: number): number =>
  PACES.find((pace) => stillFor >= pace.stillFor)?.every ?? 1_000;

export type Watch = {
  readonly until: number;
  readonly shown: Sight | null;
  readonly last: Sight | null;
  readonly movedAt: number;
  readonly sentAt: number | null;
};

const plainApp = (app: string): string =>
  app.toLowerCase().replace(/\.app$/, "");

export const hiddenIn = (
  glance: Glance,
  excluded: readonly string[],
): glance is Extract<Glance, { readonly kind: "hidden" }> => {
  if (glance.kind === "hidden") return true;
  const left = excluded.map(plainApp);
  return (
    left.includes(plainApp(glance.bundle)) ||
    left.includes(plainApp(glance.app))
  );
};

export const watchFrom = (now: number, forMs: number): Watch => ({
  until: now + forMs,
  shown: null,
  last: null,
  movedAt: now,
  sentAt: null,
});

export type Looked =
  | { readonly kind: "over" }
  | {
      readonly kind: "looking";
      readonly watch: Watch;
      readonly send: Sight | null;
      readonly nextIn: number;
    };

const stable = (text: string): string =>
  text
    .replace(/(?<!:)\b\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]m)?\b/gi, "")
    .replace(
      /\d+(?:\.\d+)?\s*%|\b\d+\s*\/\s*\d+\b|[⠁-⣿▁-▓]+|\[[=.#> -]+\]/gu,
      "",
    )
    .replace(/(?:^|\s)[|/\\-](?=\s|$)|\.{2,}|…/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const linesOf = (text: string): string[] =>
  text.split("\n").map(stable).filter(Boolean);

const slides = (before: readonly string[], after: readonly string[]): boolean =>
  before.some(
    (line, at) =>
      at > 0 &&
      line === after[0] &&
      before.slice(at).every((part, index) => after[index] === part),
  );

export const changeReason = (
  shown: Sight,
  sight: Sight,
): "app" | "window" | "text" | null => {
  const title = stable(sight.title);
  const after = linesOf(sight.text);
  if (!sight.app.trim() || (!title && !after.length)) return null;
  if (sight.app !== shown.app || sight.bundle !== shown.bundle) return "app";
  if (!after.length) return null;
  if (title && title !== stable(shown.title)) return "window";
  const before = linesOf(shown.text);
  const known = new Set(before);
  const fresh = after.filter((line) => !known.has(line));
  if (!fresh.length) return null;
  if (
    fresh.some((line) =>
      /\b(?:error\w*|fail(?:ed|ure)?|fatal|panic|exception|denied|not found)\b/i.test(
        line,
      ),
    )
  )
    return "text";
  while (before.length && before.at(-1) === after.at(-1)) {
    before.pop();
    after.pop();
  }
  let start = 0;
  while (start < before.length && before[start] === after[start]) start += 1;
  if (
    slides(before.slice(start), after.slice(start)) ||
    slides(after.slice(start), before.slice(start))
  )
    return null;
  return "text";
};

export const delivered = (
  watch: Watch,
  shown: Sight,
  sentAt: number,
): Watch => ({ ...watch, shown, sentAt });

export const caughtUp = ({ shown, last }: Watch): boolean =>
  shown !== null && last !== null && changeReason(shown, last) === null;

export const looked = (watch: Watch, glance: Glance, now: number): Looked => {
  if (now >= watch.until) return { kind: "over" };
  const nextIn = (movedAt: number) =>
    Math.max(0, Math.min(paceOf(now - movedAt), watch.until - now));
  if (
    glance.kind === "hidden" ||
    !glance.app.trim() ||
    (!stable(glance.title) && !stable(glance.text))
  ) {
    return {
      kind: "looking",
      watch: { ...watch, last: null },
      send: null,
      nextIn: nextIn(watch.movedAt),
    };
  }
  const sight: Sight = {
    fingerprint: glance.fingerprint,
    app: glance.app,
    bundle: glance.bundle,
    title: glance.title,
    text: glance.text,
  };
  const movedAt =
    watch.last === null ||
    changedEnough(watch.last, sight) ||
    changeReason(watch.last, sight) !== null
      ? now
      : watch.movedAt;
  const settled = now - movedAt >= SETTLE_MS;
  const cooled = watch.sentAt === null || now - watch.sentAt >= COOL_MS;
  const sends =
    watch.shown !== null &&
    settled &&
    cooled &&
    changeReason(watch.shown, sight) !== null;
  return {
    kind: "looking",
    watch: { ...watch, shown: watch.shown ?? sight, last: sight, movedAt },
    send: sends ? sight : null,
    nextIn: nextIn(movedAt),
  };
};

export const WAKE_HOLD_MS = 8_000;

export type Command =
  "stopWatching" | "startWatching" | "stopListening" | "openChat";

const COMMANDS: Readonly<Record<string, Command>> = {
  "stop watching": "stopWatching",
  "start watching": "startWatching",
  "stop listening": "stopListening",
  "open the chat": "openChat",
};

export type Ear = { readonly wokeAt: number | null };

export const AWAKE_NOT: Ear = { wokeAt: null };

export type Caught =
  | { readonly kind: "nothing" }
  | { readonly kind: "woke" }
  | { readonly kind: "command"; readonly command: Command }
  | { readonly kind: "words"; readonly words: string };

export type Heard = { readonly ear: Ear; readonly caught: Caught };

const GAP = /^[,.!?;:]+|^-(?=\s)/;

export const WAKE_WITHIN = 2;

type Token = { readonly word: string; readonly end: number };

const tokensOf = (said: string): readonly Token[] =>
  Array.from(said.matchAll(/[\p{L}\p{N}']+/gu), (found) => ({
    word: found[0].toLowerCase(),
    end: (found.index ?? 0) + found[0].length,
  }));

const restOf = (said: string, wakeWords: readonly string[]): string | null => {
  const tokens = tokensOf(said);
  const wakes = [...wakeWords]
    .map((wake) => tokensOf(wake).map((token) => token.word))
    .filter((wake) => wake.length > 0)
    .sort((one, other) => other.length - one.length);
  for (
    let start = 0;
    start < Math.min(WAKE_WITHIN, tokens.length);
    start += 1
  ) {
    for (const wake of wakes) {
      const exact = wake.every((word, at) => tokens[start + at]?.word === word);
      const name = tokens[start + 1]?.word;
      const alias =
        wake.length === 2 &&
        wake[0] === "hey" &&
        wake[1] === "tendy" &&
        tokens[start]?.word === "hey" &&
        (name === "tandy" || name === "tendi");
      if (exact || alias)
        return said
          .slice(tokens[start + wake.length - 1]!.end)
          .replace(GAP, "")
          .trim();
    }
  }
  return null;
};

const plain = (words: string): string =>
  words
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const caughtIn = (rest: string): Caught => {
  const command = COMMANDS[plain(rest)];
  return command === undefined
    ? { kind: "words", words: rest }
    : { kind: "command", command };
};

export const wokeIn = (
  said: string,
  wakeWords: readonly string[],
): string | null => restOf(said, wakeWords);

export const heard = (
  ear: Ear,
  said: string,
  wakeWords: readonly string[],
  now: number,
): Heard => {
  const rest = restOf(said, wakeWords);
  if (rest === "") return { ear: { wokeAt: now }, caught: { kind: "woke" } };
  if (rest !== null) return { ear: AWAKE_NOT, caught: caughtIn(rest) };
  return awake(ear, now) && said.trim() !== ""
    ? { ear: AWAKE_NOT, caught: caughtIn(said.trim()) }
    : {
        ear:
          ear.wokeAt !== null && now - ear.wokeAt > WAKE_HOLD_MS
            ? AWAKE_NOT
            : ear,
        caught: { kind: "nothing" },
      };
};

export const awake = (ear: Ear, now: number): boolean =>
  ear.wokeAt !== null && now - ear.wokeAt <= WAKE_HOLD_MS;

export type HeardShown = {
  readonly committed: string;
  readonly tentative: string;
  readonly ended: boolean;
};

const wordsIn = (said: string): readonly string[] =>
  said.split(/\s+/).filter((word) => word !== "");

export const splitHeard = (before: string, said: string): HeardShown => {
  const was = wordsIn(before);
  const now = wordsIn(said);
  let same = 0;
  while (same < was.length && same < now.length && was[same] === now[same])
    same += 1;
  return {
    committed: now.slice(0, same).join(" "),
    tentative: now.slice(same).join(" "),
    ended: false,
  };
};

export const heardWhole = (said: string): HeardShown => ({
  committed: said,
  tentative: "",
  ended: true,
});

export const heardText = (shown: HeardShown): string =>
  [shown.committed, shown.tentative].filter((part) => part !== "").join(" ");

export const smoothed = (before: number, next: number): number =>
  before * 0.7 + next * 0.3;

export type EarState =
  "off" | "arming" | "listening" | "hearing" | "thinking" | "deaf";

export type EarClock = {
  readonly state: EarState;
  readonly at: number;
  readonly started: boolean;
  readonly loudSince: number | null;
  readonly quietSince: number | null;
  readonly partialAt: number | null;
};

export type EarEvent =
  | { readonly kind: "on" }
  | { readonly kind: "off" }
  | { readonly kind: "started" }
  | { readonly kind: "ready" }
  | { readonly kind: "level"; readonly level: number }
  | { readonly kind: "partial" }
  | { readonly kind: "sent" }
  | { readonly kind: "replied" }
  | { readonly kind: "deaf" }
  | { readonly kind: "tick" };

export const EAR_READY_MS = 2_000;

export const THINK_FOR_MS = 45_000;

export const LOUD = 0.12;

export const LOUD_FOR_MS = 120;

export const QUIET = 0.06;

export const QUIET_FOR_MS = 600;

export const EAR_OFF: EarClock = {
  state: "off",
  at: 0,
  started: false,
  loudSince: null,
  quietSince: null,
  partialAt: null,
};

const entered = (state: EarState, now: number): EarClock => ({
  state,
  at: now,
  started: false,
  loudSince: null,
  quietSince: null,
  partialAt: null,
});

const hushed = (ear: EarClock, now: number): boolean =>
  ear.quietSince !== null &&
  now - ear.quietSince >= QUIET_FOR_MS &&
  (ear.partialAt === null || now - ear.partialAt >= QUIET_FOR_MS);

const heardOut = (ear: EarClock, now: number): EarClock =>
  ear.state === "hearing" && hushed(ear, now) ? entered("listening", now) : ear;

export const earOf = (
  ear: EarClock,
  event: EarEvent,
  now: number,
): EarClock => {
  if (event.kind === "off")
    return ear.state === "off" ? ear : entered("off", now);
  if (ear.state === "off")
    return event.kind === "on" ? entered("arming", now) : ear;
  if (event.kind === "deaf")
    return ear.state === "deaf" ? ear : entered("deaf", now);
  if (event.kind === "on")
    return ear.state === "deaf" ? entered("arming", now) : ear;
  if (ear.state === "deaf")
    return event.kind === "ready" ? entered("listening", now) : ear;
  if (event.kind === "sent") return entered("thinking", now);
  if (ear.state === "thinking")
    return event.kind === "replied" ||
      (event.kind === "tick" && now - ear.at >= THINK_FOR_MS)
      ? entered("listening", now)
      : ear;
  if (ear.state === "arming") {
    if (event.kind === "ready") return entered("listening", now);
    if (event.kind === "started")
      return ear.started ? ear : { ...ear, at: now, started: true };
    if (event.kind === "partial")
      return { ...entered("hearing", now), partialAt: now, quietSince: now };
    return event.kind === "tick" && ear.started && now - ear.at >= EAR_READY_MS
      ? entered("deaf", now)
      : ear;
  }
  if (event.kind === "partial")
    return ear.state === "hearing"
      ? { ...ear, partialAt: now, quietSince: ear.quietSince ?? now }
      : { ...entered("hearing", now), partialAt: now, quietSince: now };
  if (event.kind === "level" && ear.state === "listening") {
    const loudSince = event.level >= LOUD ? (ear.loudSince ?? now) : null;
    return loudSince !== null && now - loudSince >= LOUD_FOR_MS
      ? entered("hearing", now)
      : { ...ear, loudSince };
  }
  if (event.kind === "level")
    return heardOut(
      {
        ...ear,
        quietSince: event.level < QUIET ? (ear.quietSince ?? now) : null,
      },
      now,
    );
  return event.kind === "tick" ? heardOut(ear, now) : ear;
};

export const earWakesIn = (ear: EarClock, now: number): number | null => {
  if (ear.state === "arming")
    return ear.started ? Math.max(0, ear.at + EAR_READY_MS - now) : null;
  if (ear.state === "thinking") return Math.max(0, ear.at + THINK_FOR_MS - now);
  if (ear.state === "hearing" && ear.quietSince !== null)
    return Math.max(
      0,
      Math.max(ear.quietSince, ear.partialAt ?? ear.quietSince) +
        QUIET_FOR_MS -
        now,
    );
  return null;
};

const SECOND_MS = 1_000;

export const saidAfter = (line: HeardLine, since: number): boolean =>
  Date.parse(line.at) >= Math.floor(since / SECOND_MS) * SECOND_MS;

export type Wake = {
  readonly listen: boolean;
  readonly wakeWords: readonly string[];
};

export type Press = {
  readonly since: number;
  readonly wake: Wake;
  readonly ear: Ear;
  readonly woke: string | null;
};

export type Pressed =
  { readonly kind: "said"; readonly words: string } | { readonly kind: "home" };

export type Pressing = {
  readonly press: Press;
  readonly pressed: Pressed | null;
};

export const pressFrom = (since: number, wake: Wake): Press => ({
  since,
  wake,
  ear: AWAKE_NOT,
  woke: null,
});

const lapsed = (press: Press, now: number): boolean =>
  press.ear.wokeAt !== null && now - press.ear.wokeAt > WAKE_HOLD_MS;

export const pressWaited = (press: Press, now: number): Pressing =>
  press.woke !== null && lapsed(press, now)
    ? { press, pressed: { kind: "said", words: press.woke } }
    : { press, pressed: null };

export const pressHeard = (press: Press, line: HeardLine): Pressing => {
  const at = Date.parse(line.at);
  const waited = pressWaited(press, at);
  if (waited.pressed !== null || line.kind === "hearing") return waited;
  const caught = heard(press.ear, line.said, press.wake.wakeWords, at);
  const next = { ...press, ear: caught.ear };
  if (!saidAfter(line, press.since))
    return { press: { ...next, woke: null }, pressed: null };
  if (
    press.wake.listen &&
    (caught.caught.kind === "words" || caught.caught.kind === "command")
  )
    return { press: next, pressed: { kind: "home" } };
  if (caught.caught.kind === "woke")
    return {
      press: { ...next, woke: press.wake.listen ? null : line.said },
      pressed: null,
    };
  return {
    press: next,
    pressed: {
      kind: "said",
      words: press.woke === null ? line.said : `${press.woke} ${line.said}`,
    },
  };
};

export type Watching = Wake & {
  readonly watch: boolean;
  readonly excluded: readonly string[];
  readonly watchFor: number;
};

export const NOT_WATCHING: Watching = {
  watch: false,
  listen: false,
  wakeWords: listedWords(WAKE_WORDS_DEFAULT),
  excluded: [],
  watchFor: WATCH_FOR_DEFAULT_MS,
};

export const OVERLAY_ON = SettingId.spelled(OVERLAY_ON_SETTING);
export const OVERLAY_WATCH = SettingId.spelled(OVERLAY_WATCH_SETTING);
export const OVERLAY_LISTEN = SettingId.spelled(OVERLAY_LISTEN_SETTING);
export const OVERLAY_WAKE_WORDS = SettingId.spelled(OVERLAY_WAKE_WORDS_SETTING);
const OVERLAY_EXCLUDED = SettingId.spelled(OVERLAY_EXCLUDED_SETTING);
const OVERLAY_WATCH_FOR = SettingId.spelled(OVERLAY_WATCH_FOR_SETTING);

export const watchingIn = (
  valueOf: (id: SettingId) => Json | undefined,
): Watching => {
  const on = valueOf(OVERLAY_ON) === "on";
  const wakeWords = listedWords(valueOf(OVERLAY_WAKE_WORDS));
  const watchFor = valueOf(OVERLAY_WATCH_FOR);
  return {
    watch: on && valueOf(OVERLAY_WATCH) === true,
    listen: on && valueOf(OVERLAY_LISTEN) === true,
    wakeWords: wakeWords.length > 0 ? wakeWords : NOT_WATCHING.wakeWords,
    excluded: listedWords(valueOf(OVERLAY_EXCLUDED)),
    watchFor: typeof watchFor === "number" ? watchFor : WATCH_FOR_DEFAULT_MS,
  };
};
