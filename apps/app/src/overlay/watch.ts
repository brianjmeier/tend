import { SettingId, type Json } from "../../../../packages/protocol/src/index";
import {
  OVERLAY_ON_SETTING,
  OVERLAY_WATCH_FOR_SETTING,
  OVERLAY_WATCH_SETTING,
  WATCH_FOR_DEFAULT_MS,
  type Glance,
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
  if (sight.app !== shown.app) return "app";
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
    glance.kind !== "seen" ||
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
  const { kind: _kind, ...sight } = glance;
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

export type Watching = {
  readonly watch: boolean;
  readonly watchFor: number;
};

export const NOT_WATCHING: Watching = {
  watch: false,
  watchFor: WATCH_FOR_DEFAULT_MS,
};

export const OVERLAY_ON = SettingId.spelled(OVERLAY_ON_SETTING);
export const OVERLAY_WATCH = SettingId.spelled(OVERLAY_WATCH_SETTING);
const OVERLAY_WATCH_FOR = SettingId.spelled(OVERLAY_WATCH_FOR_SETTING);

export const watchingIn = (
  valueOf: (id: SettingId) => Json | undefined,
): Watching => {
  const on = valueOf(OVERLAY_ON) === "on";
  const watchFor = valueOf(OVERLAY_WATCH_FOR);
  return {
    watch: on && valueOf(OVERLAY_WATCH) === true,
    watchFor: typeof watchFor === "number" ? watchFor : WATCH_FOR_DEFAULT_MS,
  };
};
