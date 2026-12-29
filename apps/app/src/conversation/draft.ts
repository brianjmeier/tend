import type { Timers } from "../kit/timers";
import type { DraftHeld } from "../../../../packages/protocol/src/index";
import { ANSWER_PATIENCE_MS, retryIn } from "../retry";

export const DRAFT_SAVE_MS = 350;

export type DraftRefused = {
  readonly kind: "refused";
  readonly by: "line" | "machine" | "computer";
  readonly why: string;
};

export type DraftFound = { readonly kind: "held" } & DraftHeld;

export type DraftPorts = {
  readonly read: () => Promise<DraftFound | DraftRefused>;
  readonly replace: (
    version: string,
    words: string,
  ) => Promise<DraftFound | DraftRefused>;
  readonly canKeep: (words: string) => boolean;
  readonly refused: (why: string) => void;
  readonly changed: (words: string) => void;
};

export type DraftReplaced = {
  readonly words: string;
  readonly replaced: string;
};

export type Draft = {
  readonly value: () => string;
  readonly edit: (next: string) => void;
  readonly flush: () => void;
  readonly open: () => void;
  readonly leave: () => void;
  readonly look: () => void;
  readonly line: (up: boolean) => void;
  readonly composing: (now: boolean) => void;
  readonly replacing: (
    words: string,
    done: Promise<DraftReplaced | "refused" | "no answer">,
  ) => Promise<string | null>;
};

const GAP = "\n\n";

const isWordPart = (one: string | undefined): boolean =>
  one !== undefined && /[\p{L}\p{M}\p{N}]/u.test(one);

const endsAt = (text: string, at: number): boolean =>
  !isWordPart(text[at - 1]) || !isWordPart(text[at]);

const holds = (text: string, part: string): boolean => {
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1))
    if (endsAt(text, at) && endsAt(text, at + part.length)) return true;
  return false;
};

export const draftWithout = (draft: string, words: string): string => {
  if (draft === words) return "";
  return draft.endsWith(GAP + words)
    ? draft.slice(0, -(GAP + words).length)
    : draft;
};

const wentOnWith = (text: string, shared: string): string | null => {
  const rest = text.slice(shared.length);
  return shared.trim() !== "" && text.startsWith(shared) && /^\s/.test(rest)
    ? rest.trimStart()
    : null;
};

const joined = (found: string, box: string, before: string): string => {
  if (box.trim() === "") return found;
  if (found.trim() === "" || holds(box, found)) return box;
  const isShared = wentOnWith(found, before) !== null;
  const added = (isShared ? wentOnWith(box, before) : null) ?? box;
  return found.endsWith(GAP + added) ? found : found + GAP + added;
};

const NOT_TAKEN: DraftRefused = { kind: "refused", by: "line", why: "" };

const NOTHING_READ: DraftHeld = { version: "", draft: "" };

type Armed = { readonly handle: unknown };

export const draftKeeper = (
  ports: DraftPorts,
  words: string,
  timers: Timers,
): Draft => {
  let value = words;
  let held = NOTHING_READ;
  const unanswered = new Set<string>();
  let settling: readonly string[] = [];
  let tucked: { readonly all: string; readonly theirs: string } | null = null;
  let isTouched = false;
  let isOpen = false;
  let isUp = true;
  let isPaused = false;
  let isComposing = false;
  let isBusy = false;
  let looks = false;
  let isTold = false;
  let cuts = 0;
  let saving: Armed | null = null;
  let retry: Armed | null = null;

  const disarmed = (armed: Armed | null): null => {
    if (armed !== null) timers.clearTimeout(armed.handle);
    return null;
  };

  const isUnsaved = (): boolean =>
    (value !== held.draft || unanswered.size > 0) && ports.canKeep(value);

  const refused = ({ by, why }: DraftRefused): void => {
    if (by !== "line" && isUnsaved() && !isTold) {
      ports.refused(why);
      isTold = true;
    }
    if (!isUnsaved() && (!isOpen || by === "computer")) return;
    if (!isOpen && by === "computer") return;
    retry = disarmed(retry);
    retry = {
      handle: timers.setTimeout(() => {
        cuts += 1;
        void run();
      }, retryIn(cuts)),
    };
  };

  const knows = (words: string): boolean =>
    words === held.draft || unanswered.has(words);

  const mayHold = (words: string): void => {
    unanswered.add(words);
    settling = settling.filter((one) => one !== words);
  };

  const answered = (found: DraftHeld): void => {
    held = found;
    isTouched = value !== found.draft;
    settling.forEach((one) => unanswered.delete(one));
    looks = false;
    cuts = 0;
    isTold = false;
  };

  const theirsIn = (found: string): string =>
    found === tucked?.all ? tucked.theirs : found;

  const joinedUnseen = async (found: DraftHeld): Promise<void> => {
    if (!isUp || value === held.draft) return;
    const theirs = theirsIn(found.draft);
    const all = joined(theirs, value, held.draft);
    tucked = { all, theirs };
    const answer = await ports.replace(found.version, all);
    if (answer.kind === "refused") return refused(answer);
    if (answer.draft !== all) await joinedUnseen(answer);
  };

  const took = async (found: DraftHeld): Promise<boolean> => {
    if (knows(found.draft)) {
      answered(found);
      return true;
    }
    if (isComposing || isPaused) return false;
    if (!isOpen) {
      const box = value;
      await joinedUnseen(found);
      return isOpen || value !== box;
    }
    const next =
      value === held.draft && !isTouched
        ? found.draft
        : joined(theirsIn(found.draft), value, held.draft);
    const isChanged = next !== value;
    value = next;
    answered(found);
    if (isChanged) ports.changed(next);
    return true;
  };

  const asked = async (): Promise<DraftFound | DraftRefused> => {
    if (!isUnsaved()) return ports.read();
    const { version } = held;
    const words = value;
    unanswered.add(words);
    settling = [...unanswered];
    const answer = await ports.replace(version, words);
    return answer.kind === "held" &&
      answer.version === version &&
      answer.draft !== words
      ? NOT_TAKEN
      : answer;
  };

  const run = async (): Promise<void> => {
    retry = disarmed(retry);
    if (isBusy) return;
    isBusy = true;
    try {
      while (isUp && !isPaused && (looks || isUnsaved())) {
        const answer = await asked();
        if (answer.kind === "refused") return refused(answer);
        if (!(await took(answer))) return;
      }
    } finally {
      isBusy = false;
    }
  };

  const flush = (): void => {
    saving = disarmed(saving);
    void run();
  };

  const saveSoon = (): void => {
    saving = disarmed(saving);
    saving = { handle: timers.setTimeout(flush, DRAFT_SAVE_MS) };
  };

  const look = (): void => {
    looks = true;
    void run();
  };

  return {
    value: () => value,
    look,
    edit: (next) => {
      value = next;
      isTouched = true;
      if (next !== "") return saveSoon();
      isComposing = false;
      flush();
    },
    flush,
    open: () => {
      isOpen = true;
      look();
    },
    leave: () => {
      isComposing = false;
      flush();
      isOpen = false;
    },
    line: (up) => {
      if (isUp === up) return;
      isUp = up;
      if (up) look();
      else retry = disarmed(retry);
    },
    composing: (now) => {
      isComposing = now;
      if (!now) saveSoon();
    },
    replacing: async (words, done) => {
      const isKnown = knows(words);
      isPaused = true;
      mayHold(words);
      const goesOn = (): void => {
        isPaused = false;
        look();
      };
      const patience = timers.setTimeout(goesOn, ANSWER_PATIENCE_MS);
      const put = await done;
      timers.clearTimeout(patience);
      if (put === "refused" && !isKnown) unanswered.delete(words);
      const isUnseen =
        typeof put === "object" &&
        put.replaced.trim() !== "" &&
        !knows(put.replaced);
      if (typeof put === "object") mayHold(put.words);
      goesOn();
      return isUnseen ? put.replaced : null;
    },
  };
};
