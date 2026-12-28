import {
  done,
  isRecord,
  refused,
  stampOf,
  titled,
  type Answer,
  type AskId,
  type Tend,
  type Trouble,
} from "tend";
import { reasonWords, type Held, type Shown } from "./hold";
import type { Facts, Labelled } from "./intake";
import { adrWhy } from "./words";

const PREFIX = "held-approval-";
const DAY = 24 * 60 * 60 * 1000;
const UNSAVED = "Could not save the question.";

export const decisionFor = (
  pull: Pick<Shown, "link" | "title" | "number">,
  held: Held,
  round: number,
  now: number,
): Trouble => {
  const pr = titled(pull.title, `#${pull.number}`);
  const commit = held.head.slice(0, 7);
  return {
    key: `${PREFIX}${pull.number}-${held.head}-${round}-${held.id}`,
    holdsUp: `Approval of ${pr} on GitHub`,
    context: [
      pull.link,
      held.reasons.map(reasonWords).join(" · "),
      ...held.spots,
      held.words,
    ].join("\n\n"),
    questions: [
      {
        question: `Approve ${pr} on GitHub?`,
        options: [
          {
            label: "Keep on hold",
            consequence:
              "Leave the approval on the Reviewer’s board without posting it.",
            lean: false,
            whole: null,
            call: null,
          },
          {
            label: "Approve on GitHub",
            consequence: `Post this approval under your name for #${pull.number} at ${commit}.`,
            lean: false,
            whole: null,
            call: {
              tool: "reviewers.approve",
              input: { pullRequest: pull.link, head: held.head, hold: held.id },
            },
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "blocks" },
    answerBy: stampOf(now + DAY),
  };
};

export const closeDecision = async (
  tend: Tend,
  key: string,
  why: string,
): Promise<Answer> => {
  const record = await tend.store.get(key);
  if (!isRecord(record) || typeof record.ask !== "string")
    return done("checked", true);
  const ask = record.ask as AskId;
  const answer =
    tend.caller.kind === "person"
      ? await tend.withdraw(ask, why)
      : await tend.close(ask, why, null);
  if (answer.kind === "refused" && answer.refusal.kind.kind !== "gone")
    return answer;
  return done("closed", ask);
};

const asking = new Set<string>();

/** Asks once. Only a card that was raised is recorded, so a stop in between asks again instead of never. */
const askOnce = async (
  tend: Tend,
  key: string,
  current: Trouble,
): Promise<Answer> => {
  if (asking.has(key)) return done("checked", true);
  asking.add(key);
  try {
    const prior = await tend.store.get(key);
    if (isRecord(prior) && prior.key === current.key)
      return done("checked", true);
    const read = tend.openAsks();
    if (read.kind !== "asks") return refused("denied", read.why);
    let ask = read.asks.find((one) => one.key === current.key)?.ask;
    if (ask === undefined) {
      const raised = await tend.trouble(current);
      if (raised.kind === "refused") return raised;
      if (raised.kind === "queued" && raised.condition.on.kind === "asks")
        ask = raised.condition.on.asks[0];
    }
    if (ask === undefined) return refused("unreachable", UNSAVED);
    const saved = await tend.store.put(key, { key: current.key, ask });
    return saved.kind === "written"
      ? done("asked", ask)
      : refused("unreachable", UNSAVED);
  } finally {
    asking.delete(key);
  }
};

export const syncDecision = async (
  tend: Tend,
  key: string,
  current: Trouble | null,
): Promise<Answer> => {
  const read = tend.openAsks();
  if (read.kind !== "asks") return refused("denied", read.why);
  const ours = read.asks.filter((one) => one.key.startsWith(PREFIX));
  for (const old of ours) {
    if (old.key !== current?.key) {
      const closed = await tend.withdraw(
        old.ask,
        "This approval is no longer waiting for a decision.",
      );
      if (closed.kind === "refused" && closed.refusal.kind.kind !== "gone")
        return closed;
    }
  }
  return current === null ? done("checked", true) : askOnce(tend, key, current);
};

const LABELLED = "labelled ";

const recordOf = (card: string): string =>
  card.slice(LABELLED.length, card.lastIndexOf(" at "));

const labelledOpen = (tend: Tend) => {
  const read = tend.openAsks();
  return read.kind === "asks"
    ? read.asks.filter((one) => one.key.startsWith(LABELLED))
    : [];
};

export const hasLabelled = (tend: Tend): boolean =>
  labelledOpen(tend).length > 0;

/** The record goes before its card, so a stop in between never silences a head nobody answered for. */
export const closeLabelled = async (
  tend: Tend,
  over: (record: string, card: string) => boolean,
): Promise<Answer> => {
  for (const { key, ask } of labelledOpen(tend)) {
    const record = recordOf(key);
    if (!over(record, key)) continue;
    const forgot = await tend.store.remove(LABELLED + record);
    if (forgot.kind !== "written") return refused("unreachable", UNSAVED);
    const closed = await tend.withdraw(
      ask,
      "This pull request no longer waits on your review.",
    );
    if (closed.kind === "refused" && closed.refusal.kind.kind !== "gone")
      return closed;
  }
  return done("checked", true);
};

const labelledCard = (
  record: string,
  one: Facts,
  { label, holds, verdicts }: Labelled,
  now: number,
): Trouble => {
  const pr = titled(one.title, `#${one.number}`);
  return {
    key: `${LABELLED}${record} at ${one.head} after ${verdicts}`,
    holdsUp: `Your review of ${pr} on GitHub`,
    context: [
      one.url,
      `${pr} waits on your review.`,
      ...(holds ? ["Your change request holds it."] : []),
      `Tend leaves it to you: ${adrWhy(label)}, which marks a decision record.`,
    ].join("\n\n"),
    questions: [
      {
        question: `Will you review ${pr}?`,
        options: [
          {
            label: "I review it",
            consequence:
              "Tend asks again only at a new commit, or once you are asked after your next review.",
            lean: false,
            whole: null,
            call: null,
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "blocks" },
    answerBy: stampOf(now + DAY),
  };
};

/** One card for each head its label leaves to the person. */
export const syncLabelled = async (
  tend: Tend,
  record: string,
  waits: { readonly one: Facts; readonly intake: Labelled } | null,
): Promise<Answer> => {
  const card =
    waits === null
      ? null
      : labelledCard(record, waits.one, waits.intake, tend.world.clock.now());
  const closed = await closeLabelled(
    tend,
    (of, key) => of === record && key !== card?.key,
  );
  return closed.kind === "refused" || card === null
    ? closed
    : askOnce(tend, LABELLED + record, card);
};
