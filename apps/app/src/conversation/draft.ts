import type { Timers } from "../kit/timers";
import type { DraftHeld } from "../../../../packages/protocol/src/index";
import { ANSWER_PATIENCE_MS, retryIn } from "../retry";

export const DRAFT_SAVE_MS = 350;

/** A line that is down is waited for in silence, as the page says so itself. Any other no to a save is said once. All are asked again at a slowing pace, but for a plain no to only looking. */
export type DraftRefused = {
  readonly kind: "refused";
  readonly by: "line" | "machine" | "computer";
  readonly why: string;
};

/** What the computer holds now. */
export type DraftFound = { readonly kind: "held" } & DraftHeld;

export type DraftPorts = {
  readonly read: () => Promise<DraftFound | DraftRefused>;
  /** The computer takes the words only while it still holds that version. */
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
  /** Another screen may have changed the draft: ask what it is now. */
  readonly look: () => void;
  readonly line: (up: boolean) => void;
  readonly composing: (now: boolean) => void;
  /**
   * The computer is putting words in the draft's place itself, so nothing is
   * asked or saved until it is done. Resolves to the draft it replaced, if this
   * page had never seen it.
   */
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

// Whole words only: "a" is not in "banana".
const holds = (text: string, part: string): boolean => {
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1))
    if (endsAt(text, at) && endsAt(text, at + part.length)) return true;
  return false;
};

/** What is left in the box once words typed there have gone: a draft that arrived meanwhile stands before them. */
export const draftWithout = (draft: string, words: string): string => {
  if (draft === words) return "";
  return draft.endsWith(GAP + words)
    ? draft.slice(0, -(GAP + words).length)
    : draft;
};

/** What a text went on with after the words it shares with another. Null in the middle of a word, or where it does not begin with them. */
const wentOnWith = (text: string, shared: string): string | null => {
  const rest = text.slice(shared.length);
  return shared.trim() !== "" && text.startsWith(shared) && /^\s/.test(rest)
    ? rest.trimStart()
    : null;
};

/**
 * What was found on the computer comes first, then what was typed here. The
 * person may be in the middle of a word, so nothing typed on either screen is
 * ever left out. Words both went on from stand there once.
 */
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

/**
 * Keeps the box's words on the computer. The box is unsaved whenever it differs
 * from what the computer is known to hold, or a save has not been answered.
 */
export const draftKeeper = (
  ports: DraftPorts,
  words: string,
  timers: Timers,
): Draft => {
  let value = words;
  /** What the computer held when it last answered. */
  let held = NOTHING_READ;
  /** Words that may have got there since, as no answer came. */
  const unanswered = new Set<string>();
  /** Those of them that the next answer settles: it knows nothing of what was added after it was asked for. */
  let settling: readonly string[] = [];
  /** What the computer was given while the box could not change, and the words of another screen in it. */
  let tucked: { readonly all: string; readonly theirs: string } | null = null;
  /** The person typed since then, even if the text is the same again. */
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
    // A plain no is no line that comes back, so nobody waits for it in a chat that is closed.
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

  // A box nobody has open is left as it is. Its words still reach the computer, after the ones found there.
  const joinedUnseen = async (found: DraftHeld): Promise<void> => {
    if (!isUp || value === held.draft) return;
    const theirs = theirsIn(found.draft);
    const all = joined(theirs, value, held.draft);
    tucked = { all, theirs };
    const answer = await ports.replace(found.version, all);
    if (answer.kind === "refused") return refused(answer);
    if (answer.draft !== all) await joinedUnseen(answer);
  };

  /** Whether to go on: another screen's words may have to wait until the box can take them. */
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
    // It holds the version that was named and still did not take the words: asking at once would ask for ever.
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
      // An emptied field composes nothing any more, and may not say so.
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
      // The last characters can reach the box just after composing ends.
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
      // However late its answer, saving goes on.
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
