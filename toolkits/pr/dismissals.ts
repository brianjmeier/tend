import {
  titled,
  askedOn,
  defineTool,
  doneAll,
  flag,
  list,
  text,
  struct,
  type Tend,
} from "tend";
import {
  loginKey,
  mention,
  type Review,
  type Dismissal,
  type PrFacts,
  type ReviewState,
} from "../github/facts";
import { actingOf } from "./acting";
import { keyOf } from "./record";
import type { PrRef } from "./reads";

// A review ID identifies one immutable GitHub review, even after later pushes.
// A new objection from the same reviewer has its own ID.
const PREFIX = "human-dismissal:";
export const decisionKey = (
  ref: PrRef,
  review: string,
  was: ReviewState,
  login: string,
) => `${PREFIX}${JSON.stringify([keyOf(ref), review, was, loginKey(login)])}`;

// True is an explicit human decision. False identifies a watch attempt,
// including on machines whose GitHub login differs from this one.
type Receipt = { readonly key: string; readonly person: boolean };

const decisionsHere = async (tend: Tend, keys: readonly string[]) => {
  const answers = await Promise.all(
    keys
      .filter((key) => key.startsWith(PREFIX))
      .map(async (key) => {
        const person = await tend.store.get(key);
        return typeof person === "boolean" ? [{ key, person }] : [];
      }),
  );
  return answers.flat();
};

export const dismissalsHere = defineTool({
  says: "Read the requested review decisions on this machine for the PR toolkit on a linked machine.",
  onlyReads: true,
  calledBy: "toolkits",
  input: { keys: { type: "array", items: "string" } },
  call: async (tend, input) =>
    doneAll({ decisions: await decisionsHere(tend, input.keys) }),
});

const answerShape = struct<{ decisions: readonly Receipt[] }>({
  decisions: list(struct<Receipt>({ key: text, person: flag })),
});

type Decisions = {
  readonly decisions: ReadonlyMap<string, boolean>;
  readonly unread: readonly string[];
};

const decisionsFor = async (
  tend: Tend,
  keys: readonly string[],
): Promise<Decisions> => {
  const decisions = new Map(
    (await decisionsHere(tend, keys)).map(({ key, person }) => [key, person]),
  );
  const missing = new Set(keys.filter((key) => decisions.get(key) !== true));
  if (missing.size === 0) return { decisions, unread: [] };
  const linked = tend.linked();
  const unread = linked.flatMap((peer) =>
    peer.kind === "notConnected"
      ? [`${peer.name} is not answering (${peer.why})`]
      : [],
  );
  const answers = await Promise.all(
    linked.flatMap((peer) =>
      peer.kind === "notConnected"
        ? []
        : [
            askedOn(
              tend,
              peer.machine,
              "pr.dismissalsHere",
              { keys: [...missing] },
              "review decisions",
              answerShape,
            ),
          ],
    ),
  );
  for (const answer of answers) {
    if (answer.kind === "unread") {
      unread.push(answer.why);
      continue;
    }
    for (const { key, person } of answer.there.decisions) {
      if (!missing.has(key) || decisions.get(key) === true) continue;
      decisions.set(key, person);
      // Human decisions are immutable. Keep the exact verified receipt so
      // a restart or a sleeping peer cannot revoke a decision already seen.
      if (person) await tend.store.put(key, true);
    }
  }
  return { decisions, unread };
};

export const withDismissals = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
): Promise<PrFacts> => {
  if (!facts.dismissals.length) return facts;
  const events = facts.dismissals.map(({ review, by, was, viaTend }) => ({
    event: { review, by, was, ...(viaTend ? { viaTend } : {}) },
    key:
      by && !by.bot && facts.tend !== null
        ? decisionKey(ref, review, was, by.login)
        : null,
  }));
  const { decisions, unread } = await decisionsFor(
    tend,
    events.flatMap(({ key }) => (key ? [key] : [])),
  );
  const dismissals = events.map(({ event, key }): Dismissal => {
    const decision = key === null ? undefined : decisions.get(key);
    return {
      ...event,
      ...(decision === undefined ? {} : { confirmedByPerson: decision }),
      ...(decision === true || key === null || unread.length === 0
        ? {}
        : { unread }),
    };
  });
  return { ...facts, dismissals };
};

export const rememberDismissal = async (
  tend: Tend,
  ref: PrRef,
  review: string,
  was: ReviewState,
  login: string,
): Promise<boolean> =>
  actingOf(tend).kind === "person" &&
  (await tend.store.put(decisionKey(ref, review, was, login), true)).kind ===
    "written";

// A PR card and a request from its tender must offer the very same operation.
export const dismissalAction = (
  ref: PrRef,
  { head, title }: Pick<PrFacts, "head" | "title">,
  review: Review,
  reason: string,
) => {
  const input = { ...ref, head, review: review.id };
  const who = mention(review.by);
  const where = `${titled(title, `${ref.owner}/${ref.repo}#${ref.number}`)} at ${head.slice(0, 7)}`;
  const what = `${who}'s change request on ${where}`;
  return review.state === "DISMISSED"
    ? {
        label: "Confirm dismissal",
        question: `Do you authorize the dismissal of ${what}?`,
        consequence:
          "Count this dismissal on this garden's machine and its linked machines. Nothing is posted to GitHub.",
        call: { tool: "pr.confirmDismissal", input },
      }
    : {
        label: "Dismiss it",
        question: `Dismiss ${what}?`,
        consequence:
          "Dismiss this review on GitHub and count your decision on this garden's machine and its linked machines.",
        call: { tool: "pr.dismiss", input: { ...input, message: reason } },
      };
};
