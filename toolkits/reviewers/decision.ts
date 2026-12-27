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

const PREFIX = "held-approval-";
const DAY = 24 * 60 * 60 * 1000;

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
  if (current === null || ours.some((one) => one.key === current.key))
    return done("checked", true);
  const prior = await tend.store.get(key);
  if (isRecord(prior) && prior.key === current.key)
    return done("checked", true);
  let claimed = false;
  const saved = await tend.store.update(key, (was) => {
    claimed =
      was !== current.key && !(isRecord(was) && was.key === current.key);
    return claimed ? current.key : was;
  });
  if (saved.kind !== "written")
    return refused("unreachable", "Could not save the approval question.");
  if (!claimed) return done("checked", true);
  const raised = await tend.trouble(current);
  const ask =
    raised.kind === "queued" && raised.condition.on.kind === "asks"
      ? raised.condition.on.asks[0]
      : undefined;
  const written = await tend.store.update(key, (was) => {
    if (was !== current.key) return was;
    return ask === undefined ? null : { key: current.key, ask };
  });
  if (raised.kind === "refused") return raised;
  return written.kind === "written" && ask !== undefined
    ? done("asked", ask)
    : refused("unreachable", "Could not save the approval question.");
};
