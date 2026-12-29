import {
  decodeWith,
  list,
  nullable,
  shownKey,
  struct,
  text,
  titled,
  union,
  whole,
  type Answer,
  type Json,
  type Stored,
  type Tend,
  type TendyId,
} from "tend";

import type { PrFacts } from "../github/facts";
import {
  acceptedNow,
  agreementKey,
  changeOf,
  shownProof,
  termsId,
  type Agreement,
} from "./agreement";
import type { Names } from "./blocks";
import { NOBODY } from "./card";
import { carriedWrite } from "./old-trains";
import {
  pictureCodec,
  pictureLines,
  wrongPicture,
  type Picture,
} from "./picture";
import type { PrRef } from "./reads";
import { linkOf } from "./tender";

const MINUTE_MS = 60_000;

/** How long its Tendy has to explain a change before the card goes up without that: two looks, enough for one turn on a busy machine. */
export const ANSWER_MS = 30 * MINUTE_MS;

/** At most so many such letters go out in any two minutes, whichever changes they are about: an update meets all of them at once. */
export const LETTERS_AT_ONCE = 3;

export const LETTERS_WITHIN_MS = 2 * MINUTE_MS;

/** What already ran and answers the risk, or that nothing did and what would. What an agreed proof showed is its own result. */
export type Check =
  | { readonly kind: "check"; readonly check: string; readonly showed: string }
  | { readonly kind: "shown"; readonly what: string }
  | { readonly kind: "reviewer"; readonly showed: string }
  | { readonly kind: "none"; readonly untried: string; readonly would: string };

/** What the person reads before they say yes to one commit. */
type Explanation = {
  readonly head: string;
  readonly changes: string;
  readonly risk: string;
  readonly checked: Check;
};

const EXPLAINED = {
  head: text,
  changes: text,
  risk: text,
  checked: union<Check>({
    check: { check: text, showed: text },
    shown: { what: text },
    reviewer: { showed: text },
    none: { untried: text, would: text },
  }),
};

export type Explained = Explanation & { readonly picture: Picture };
export const explainedCodec = struct<Explained>({
  ...EXPLAINED,
  picture: pictureCodec,
});

type Said = Explanation & { readonly by: string };

type Asked = {
  /** When its card comes at the latest. New commits, new terms and another Tendy leave it as it is. */
  readonly until: number;
  /** The last letter that went out: about which commit and terms, and to whom. */
  readonly letter: { readonly about: string; readonly to: string } | null;
};

type Note = { readonly said: Said | null; readonly asked: Asked | null };

const noteCodec = struct<Note>({
  said: nullable(struct<Said>({ ...EXPLAINED, by: text })),
  asked: nullable(
    struct<Asked>({
      until: whole,
      letter: nullable(
        struct<NonNullable<Asked["letter"]>>({ about: text, to: text }),
      ),
    }),
  ),
});

// Kept apart from the agreement, which an earlier version would no longer read with it.
export const explainedKey = (agreement: string): string =>
  `explained:${agreement}`;

export const pictureKey = (agreement: string): string => `picture:${agreement}`;
const keptPicture = struct({ about: text, picture: pictureCodec });

const LETTERS = "explain:letters";

const noteOf = (kept: Json | null): Note => {
  const read = decodeWith(noteCodec, kept);
  return read.kind === "decoded" ? read.value : { said: null, asked: null };
};

/** Whether what it says was checked is, for a proof its Tendy showed, one that is still agreed. */
export const isAgreedProof = (
  checked: Check,
  terms: Agreement["terms"],
): boolean =>
  checked.kind !== "shown" ||
  terms?.proof.some(
    (one) => one.kind === "shown" && one.what === checked.what,
  ) === true;

/** Where the explanation of a change stands at a commit. */
export type Explaining =
  | {
      readonly kind: "said";
      readonly said: Said;
      readonly picture: Picture | null;
    }
  | { readonly kind: "unasked" }
  | { readonly kind: "queued" }
  | { readonly kind: "awaited" }
  | { readonly kind: "nobody"; readonly why: string };

const aboutOf = (head: string, { terms }: Agreement): string =>
  `${head} ${shownKey(termsId(terms))}`;

const isAbout = ({ letter }: Asked, about: string, tender: TendyId): boolean =>
  letter?.about === about && letter.to === tender;

const saidAt = (
  said: Said | null,
  drawn: Json | null,
  agreement: Agreement,
  head: string,
): Extract<Explaining, { kind: "said" }> | null => {
  if (said?.head === head && isAgreedProof(said.checked, agreement.terms)) {
    const read = decodeWith(keptPicture, drawn);
    const picture =
      read.kind === "decoded" &&
      read.value.about === shownKey(JSON.stringify(said)) &&
      wrongPicture(read.value.picture) === null
        ? read.value.picture
        : null;
    return { kind: "said", said, picture };
  }
  return null;
};

export const explainingOf = (
  kept: Json | null,
  drawn: Json | null,
  agreement: Agreement,
  head: string,
  tender: TendyId | null,
  now: number,
): Explaining => {
  const { said, asked } = noteOf(kept);
  const current = saidAt(said, drawn, agreement, head);
  if (current !== null) return current;
  if (tender === null)
    return { kind: "nobody", why: "no Tendy works on it now" };
  if (asked === null) return { kind: "unasked" };
  const isAsked = isAbout(asked, aboutOf(head, agreement), tender);
  if (now < asked.until) return { kind: isAsked ? "awaited" : "queued" };
  return {
    kind: "nobody",
    why: isAsked
      ? "the Tendy working on it was asked and has not answered yet"
      : "Tend has not reached the Tendy working on it about this version yet",
  };
};

/** Whether a change is explained at a commit, or at the last one its Tendy named. */
export const isExplained = async (
  tend: Pick<Tend, "store">,
  agreement: string,
  { terms }: Agreement,
  head: string | null,
): Promise<boolean> => {
  const { said } = noteOf(await tend.store.get(explainedKey(agreement)));
  return (
    said !== null &&
    (head === null || said.head === head) &&
    isAgreedProof(said.checked, terms)
  );
};

export const writeExplanation = (
  store: Stored,
  writes: Map<string, Json | null>,
  key: string,
  kept: Agreement,
  explanation: (Said & { readonly picture: Picture }) | null,
): boolean => {
  const words = explainedKey(key);
  const drawing = pictureKey(key);
  const note = noteOf(store.get(words));
  const reviewed = kept.review;
  const before =
    reviewed === null
      ? null
      : saidAt(note.said, store.get(drawing), kept, reviewed.head)?.picture;
  if (explanation === null) {
    writes.set(words, { ...note, said: null });
    writes.set(drawing, null);
    return before?.kind === "drawn";
  }
  const { picture, ...said } = explanation;
  writes.set(words, { ...note, said });
  writes.set(drawing, {
    about: shownKey(JSON.stringify(said)),
    picture,
  });
  return (
    reviewed?.head === said.head &&
    JSON.stringify(before?.kind === "drawn" ? before : null) !==
      JSON.stringify(picture.kind === "drawn" ? picture : null)
  );
};

/** Ends the wait for an explanation once one counts, or the person answered without: what comes to need their yes later waits anew. */
export const endWait = async (
  tend: Pick<Tend, "store">,
  agreement: string,
): Promise<void> => {
  const key = explainedKey(agreement);
  if (noteOf(await tend.store.get(key)).asked !== null)
    await tend.store.update(
      key,
      (now) => ({ ...noteOf(now), asked: null }) as unknown as Json,
    );
};

export const EXPLAIN_IT =
  "The person says yes to this change before it lands, and says none blindly. Once the commit you hand in stands, call pr.agree with explain alone, and again at each new commit: what it changes for people, what could go wrong, and what already ran that answers that.";

const letterOf = (ref: PrRef, { title, head }: PrFacts): string =>
  `${titled(title, linkOf(ref))} waits for the person's yes, and they say none blindly. Tell them what they decide on: from the worktree of its branch, call pr.agree with explain alone, at the head ${head}. Its description says how to write each part. Name only what already ran, or say that nothing answers the risk and what would: start no new proof for this. If it takes you longer than about ${ANSWER_MS / MINUTE_MS} minutes, they are asked with a card that says nobody explained the change.`;

const lettersIn = (kept: Json | null): readonly number[] => {
  const read = decodeWith(list(whole), kept);
  return read.kind === "decoded" ? read.value : [];
};

/** Asks whoever works on a change, once for each commit and its terms, to explain it to the person. */
export const askToExplain = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
  agreement: Agreement,
  tender: TendyId,
): Promise<Answer | null> => {
  const key = explainedKey(agreementKey(changeOf(ref, facts)));
  const about = aboutOf(facts.head, agreement);
  const now = tend.world.clock.now();
  const found: { was: Asked | null; isDue: boolean } = {
    was: null,
    isDue: false,
  };
  const kept = await carriedWrite(tend, (store) => {
    const note = noteOf(store.get(key));
    const was = note.asked ?? { until: now + ANSWER_MS, letter: null };
    const lately = lettersIn(store.get(LETTERS)).filter(
      (at) => at <= now && now - at < LETTERS_WITHIN_MS,
    );
    found.was = was;
    found.isDue =
      !isAbout(was, about, tender) && lately.length < LETTERS_AT_ONCE;
    // The first letter in time leaves whoever gets it that long to answer. No later one does.
    const until =
      was.letter === null && now < was.until ? now + ANSWER_MS : was.until;
    const asked: Asked = found.isDue
      ? { until, letter: { about, to: tender } }
      : was;
    return new Map<string, Json | null>([
      ...(asked === note.asked
        ? []
        : [[key, { ...note, asked } as unknown as Json] as const]),
      ...(found.isDue ? [[LETTERS, [...lately, now]] as const] : []),
    ]);
  });
  if (!found.isDue || kept.kind !== "written") return null;
  const told = await tend.mail(tender, letterOf(ref, facts));
  if (told.kind === "refused")
    await tend.store.update(
      key,
      (stored) => ({ ...noteOf(stored), asked: found.was }) as unknown as Json,
    );
  return told;
};

const sentence = (words: string): string =>
  /[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`;

export const LABELS = {
  changes: "What changes for people",
  risk: "What could go wrong",
  checked: "What was checked",
} as const;

const LABEL =
  /what\s+(?:changes\s+for\s+people|could\s+go\s+wrong|was\s+checked)\s*:/iu;

/** Why words may not stand on the card, or null: one of its own labels among them would read as Tend's line. */
export const labelRefusal = (words: string): string | null =>
  LABEL.test(words)
    ? `leave out ${Object.values(LABELS)
        .map((one) => `“${one}:”`)
        .join(", ")}: Tend writes those on the card itself`
    : null;

const NOTHING_ANSWERS = "Nothing yet that answers this.";

/** How each check a card shows ended, among those agreed and the one its Tendy named. */
export const checksShown = (
  explaining: Explaining,
  { terms }: Agreement,
  facts: PrFacts,
): string => {
  const checked = explaining.kind === "said" ? explaining.said.checked : null;
  const names = [
    ...(terms?.proof ?? []).flatMap((one) =>
      one.kind === "check" ? [one.check] : [],
    ),
    ...(checked?.kind === "check" ? [checked.check] : []),
  ];
  return names.map((name) => checkState(facts, name)).join(" ");
};

/** How a check stands on GitHub now. One that was skipped keeps nothing waiting and shows nothing. */
export const checkState = (
  { passedChecks, succeededChecks }: PrFacts,
  name: string,
): "passed" | "skipped" | "open" => {
  if (succeededChecks.includes(name)) return "passed";
  return passedChecks.includes(name) ? "skipped" : "open";
};

/** What the card says of the check, and whether that answers the risk. */
type Checked = { readonly answers: boolean; readonly words: string };

const answer = (words: string): Checked => ({ answers: true, words });

const noAnswer = (words: string): Checked => ({ answers: false, words });

const checkedOf = (
  explaining: Extract<Explaining, { kind: "said" }>,
  agreement: Agreement,
  facts: PrFacts,
  who: string,
): Checked => {
  const { checked } = explaining.said;
  if (checked.kind === "none")
    return noAnswer(`${sentence(checked.untried)} ${sentence(checked.would)}`);
  if (checked.kind === "check") {
    const state = checkState(facts, checked.check);
    if (state === "passed")
      return answer(
        `${sentence(checked.showed)} The check “${checked.check}” passed on this version.`,
      );
    return noAnswer(
      `${who} named the check “${checked.check}”, which ${
        state === "skipped"
          ? "was skipped or ended without a result"
          : "has not passed"
      } on this version.`,
    );
  }
  if (checked.kind === "shown") {
    const result = shownProof(agreement, facts.head, checked.what)?.result;
    return result === undefined
      ? noAnswer(`${who} named a proof with no result on this version.`)
      : answer(`${sentence(result)} ${who} ran this on this version.`);
  }
  return acceptedNow(agreement, facts.head, explaining)
    ? answer(
        `${sentence(checked.showed)} The garden's own Reviewer accepted this version.`,
      )
    : noAnswer(
        `${who} named the garden's own Reviewer, who has not accepted this version.`,
      );
};

const NOT_YET_WHY = {
  unasked: "the Tendy working on it is asked once only your yes is left",
  queued:
    "the Tendy working on it is asked soon, as many changes came up at once",
  awaited: "the Tendy working on it was asked and is still to answer",
} as const;

/** What the person reads first wherever they say yes, in words or drawn: the three parts, or that nobody wrote them. The check is told by what is kept of it, not by who wrote the rest. */
export type Opening =
  | {
      readonly kind: "said";
      readonly changes: string;
      readonly risk: string;
      readonly checked: Checked;
      readonly by: string;
    }
  | { readonly kind: "unsaid"; readonly why: string };

export const openingOf = (
  explaining: Explaining,
  agreement: Agreement,
  facts: PrFacts,
  nameOf: Names,
): Opening => {
  if (explaining.kind === "nobody")
    return {
      kind: "unsaid",
      why: `Nobody explained the whole change: ${explaining.why}.`,
    };
  if (explaining.kind !== "said")
    return {
      kind: "unsaid",
      why: `Nobody explained the whole change yet: ${NOT_YET_WHY[explaining.kind]}.`,
    };
  const { changes, risk, by } = explaining.said;
  const who = nameOf(by);
  return {
    kind: "said",
    changes: sentence(changes),
    risk: sentence(risk),
    checked: checkedOf(explaining, agreement, facts, who),
    by: `${who}, who works on it, wrote this.`,
  };
};

export const explanationAt = async (
  tend: Pick<Tend, "store">,
  key: string,
  agreement: Agreement,
  head: string,
): Promise<Explaining> => {
  const [note, picture] = await Promise.all([
    tend.store.get(explainedKey(key)),
    tend.store.get(pictureKey(key)),
  ]);
  return (
    saidAt(noteOf(note).said, picture, agreement, head) ?? { kind: "unasked" }
  );
};

export const reviewedAt = async (
  tend: Pick<Tend, "store">,
  key: string,
  agreement: Agreement,
  head: string,
): Promise<boolean> =>
  agreement.review?.kind === "accepted" &&
  agreement.review.head === head &&
  acceptedNow(agreement, head, await explanationAt(tend, key, agreement, head));

export const reviewLines = (now: Explaining): readonly string[] => {
  if (now.kind !== "said") return [];
  const { changes, risk, checked } = now.said;
  const proof =
    checked.kind === "none"
      ? `${sentence(checked.untried)} ${sentence(checked.would)}`
      : checked.kind === "shown"
        ? checked.what
        : `${checked.kind === "check" ? checked.check : "Reviewer"}: ${checked.showed}`;
  return [
    "What its Tendy says for the decision:",
    `${LABELS.changes}: ${changes}`,
    ...(now.picture?.kind === "drawn" ? pictureLines(now.picture) : []),
    `${LABELS.risk}: ${risk}`,
    `${LABELS.checked}: ${proof}`,
  ];
};

export const openingLines = (opening: Opening): readonly string[] =>
  opening.kind === "unsaid"
    ? [opening.why]
    : [
        `${LABELS.changes}: ${opening.changes}`,
        "",
        `${LABELS.risk}: ${opening.risk}`,
        "",
        `${LABELS.checked}: ${opening.checked.answers ? "" : `${NOTHING_ANSWERS} `}${opening.checked.words}`,
        "",
        opening.by,
      ];

/** What the words of a card are known by, so that new ones come on a new card. */
export const explainedMark = (now: Explaining): string | null => {
  if (now.kind === "nobody") return NOBODY;
  if (now.kind !== "said") return null;
  const { changes, risk, checked } = now.said;
  return shownKey(
    JSON.stringify([
      changes,
      risk,
      checked,
      ...(now.picture?.kind === "drawn" ? [now.picture] : []),
    ]),
  );
};
