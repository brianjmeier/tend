import {
  done,
  isRecord,
  refused,
  shownKey,
  stampOf,
  titled,
  type Answer,
  type AskId,
  type Tend,
  type Trouble,
} from "tend";
import {
  risksSection,
  schemaSections,
  scopeOf,
  section,
  text as paragraph,
  unlistedRow,
} from "../pr/decision";
import { LABELS, riskLine } from "../pr/explained";
import { PAST_THE_LIST, type Hazards } from "../pr/hazards";
import { schemaPicture } from "../pr/schema-picture";
import {
  holdingInput,
  reasonWords,
  type Explanation,
  type Held,
  type Shown,
} from "./hold";
import type { Facts, Labelled } from "./intake";
import { adrWhy } from "./words";
import { checkedWords } from "./compatibility";

const PREFIX = "held-approval-";
const DAY = 24 * 60 * 60 * 1000;
const UNREAD_FILES =
  "Tend could not read its files, so it cannot rule out a migration or infrastructure";
const UNSAVED = "Could not save the question.";

const picture = (facts: Explanation) =>
  `Diagram("What changes", "flow", [Node("before", ${JSON.stringify(facts.before)}, [], "Before", "same"), Node("after", ${JSON.stringify(facts.after)}, [], "After", "changed"), Edge("before", "after", "", "solid", "", "changed")])`;

export const decisionFor = (
  pull: Pick<Shown, "link" | "title" | "number">,
  held: Held,
  round: number,
  now: number,
  facts: Explanation | null,
  hazards: Hazards | null,
  checklist: readonly string[],
): Trouble => {
  const pr = titled(pull.title, `#${pull.number}`);
  const commit = held.head.slice(0, 7);
  const reasons = held.reasons.map(reasonWords);
  const files = hazards?.files ?? [];
  const sql = files.filter((one) => one.isSql);
  const schema = sql.length === 0 ? null : schemaPicture(sql);
  const others = files.filter((one) => !one.isSql);
  const unlisted =
    hazards === null ? UNREAD_FILES : hazards.whole ? null : PAST_THE_LIST;
  const checked =
    facts?.checked ?? "See Full details for the Reviewer’s evidence.";
  const request =
    facts?.request ??
    "Please show how you verified this change, including failure cases, and address any gaps before merging.";
  const input = holdingInput(pull.link, held, checklist);
  const badges = reasons.map((why) => `Badge(${JSON.stringify(why)}, "warn")`);
  const parts = [
    paragraph(pr),
    facts
      ? picture(facts)
      : paragraph("No comparison was supplied for this review."),
    ...schemaSections(schema),
    ...risksSection(held.risks, [
      ...scopeOf(others.length),
      ...(unlisted === null ? [] : [unlistedRow(unlisted)]),
    ]),
    ...section(LABELS.checked, [paragraph(checked)]),
    ...section("Why this needs you", [`Stack("row", [${badges.join(", ")}])`]),
    ...section("If you request changes", [paragraph(request)]),
  ];
  const decision = {
    holdsUp: `Review of ${pr} on GitHub`,
    visual: `root = Stack("stack", [${parts.join(", ")}])`,
    context: [
      `${pr} at ${commit} · ${pull.link}`,
      ...(facts ? [`Before: ${facts.before}\nAfter: ${facts.after}`] : []),
      `What was checked: ${checked}`,
      reasons.join(" · "),
      ...(held.risks.length === 0
        ? []
        : [
            [
              `${LABELS.risks}:`,
              ...held.risks.map((one) => `- ${riskLine(one)}`),
            ].join("\n"),
          ]),
      ...(schema === null ? [] : [schema.lines.join("\n")]),
      ...(others.length === 0
        ? []
        : [
            [
              "Files that may be a deploy risk:",
              ...others.map((one) => `- ${one.path}`),
            ].join("\n"),
          ]),
      ...(unlisted === null ? [] : [`Deploy risk: ${unlisted}`]),
      ...(checklist.length
        ? [`Included with either verdict:\n${checkedWords(checklist)}`]
        : []),
      `If you request changes:\n${request}`,
      `If you approve:\n${held.words}`,
    ].join("\n\n"),
    questions: [
      {
        question: `What should Tend do with the review of ${pr}?`,
        options: [
          {
            label: "Keep on hold",
            consequence:
              "Leave the review on the Reviewer’s board without posting it.",
            lean: false,
            whole: null,
            call: null,
          },
          {
            label: "Approve on GitHub",
            consequence: `Post the approval in Full details on GitHub under your name at ${commit}.`,
            lean: false,
            whole: null,
            call: { tool: "reviewers.approve", input },
          },
          {
            label: "Request changes",
            consequence: `Post the request shown above on GitHub under your name at ${commit}.`,
            lean: false,
            whole: null,
            call: {
              tool: "reviewers.requestChanges",
              input: { ...input, request },
            },
          },
        ],
        several: false,
      },
    ],
  } as const;
  const revision = shownKey(JSON.stringify(decision));
  return {
    ...decision,
    key: `${PREFIX}${pull.number}-${held.head}-${round}-${held.id}-${revision}`,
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
