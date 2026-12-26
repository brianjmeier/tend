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
import { actingOf, byWatch } from "./acting";
import { keyOf } from "./record";
import type { PrRef } from "./reads";

// A review ID identifies one immutable GitHub review, even after later pushes.
// A new objection from the same reviewer has its own ID.
const PREFIX = "human-dismissal:";

export type Decider = "person" | "watch";

export const decisionKey = (
  ref: PrRef,
  review: string,
  was: ReviewState,
  login: string,
  by: Decider,
) =>
  `${PREFIX}${JSON.stringify([keyOf(ref), review, was, loginKey(login), ...(by === "watch" ? [by] : [])])}`;

// Under a person's key, true is an explicit human decision and false a watch
// attempt, including on machines whose GitHub login differs from this one.
// Under a watch key, true is a dismissal GitHub confirmed to pr's watch.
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
  const events = facts.dismissals.map(
    ({ review, by, was, byPush, viaTend }) => ({
      event: { review, by, was, byPush, ...(viaTend ? { viaTend } : {}) },
      keys:
        by && !by.bot && facts.tend !== null
          ? {
              person: decisionKey(ref, review, was, by.login, "person"),
              watch: decisionKey(ref, review, was, by.login, "watch"),
            }
          : null,
    }),
  );
  const { decisions, unread } = await decisionsFor(
    tend,
    events.flatMap(({ keys }) => (keys ? [keys.person, keys.watch] : [])),
  );
  const dismissals = events.map(({ event, keys }): Dismissal => {
    if (keys === null) return event;
    const decision = decisions.get(keys.person);
    const made = decisions.get(keys.watch) === true;
    return {
      ...event,
      ...(decision === undefined ? {} : { confirmedByPerson: decision }),
      ...(made ? { madeByTend: true } : {}),
      ...(decision === true || made || unread.length === 0 ? {} : { unread }),
    };
  });
  return { ...facts, dismissals };
};

const decides: { readonly [D in Decider]: (tend: Tend) => boolean } = {
  person: (tend) => actingOf(tend).kind === "person",
  watch: byWatch,
};

export const rememberDismissal = async (
  tend: Tend,
  ref: PrRef,
  review: string,
  was: ReviewState,
  login: string,
  by: Decider,
): Promise<boolean> =>
  decides[by](tend) &&
  (await tend.store.put(decisionKey(ref, review, was, login, by), true))
    .kind === "written";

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
