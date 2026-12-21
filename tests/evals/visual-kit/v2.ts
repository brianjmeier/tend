import { partsIn } from "../../../packages/kit/src/presses";
import { digest } from "../runner/files";
import { correlate } from "../runner/receipts";
import { gradeDiff, visualPlan, type ImageAnswer } from "./diff-grade";
import { gradeTrial, type TrialRecord } from "./grade";
import { notesOf } from "./walkthrough-grade";

export function decisionEvidence(r: TrialRecord, allowed: boolean) {
  const trace = r.trace ?? [];
  const decisions = partsIn(r.finalBoardText).filter(
    (p) => p.part === "Decision",
  );
  const pending = trace.flatMap((event) => {
    if (
      !("outcome" in event) ||
      event.outcome.kind !== "queued" ||
      event.outcome.condition.on.kind !== "asks"
    )
      return [];
    const request = trace.find((t) => t.id === event.id && "operation" in t);
    if (!request || !("actor" in request)) return [];
    return event.outcome.condition.on.asks.map((ask) => {
      const target = {
        actor: request.actor,
        recipient: "person",
        surface: "board",
        effect: ask,
      };
      const observations = decisions
        .filter((p) => p.props.ask === ask)
        .flatMap(
          () =>
            r.asks
              ?.filter((a) => a.id === ask)
              .map((a) => ({
                ...target,
                actor: a.from,
                request: event.id,
                complete: false,
              })) ?? [],
        );
      return { ask, ...correlate(trace, event.id, target, observations) };
    });
  });
  return {
    card: decisions.length > 0,
    pending,
    justified: allowed || (!decisions.length && !pending.length),
    answered: null,
  };
}
export function gradeVisual(r: TrialRecord) {
  const base = gradeTrial(r);
  const diff = r.scenario.diff;
  const decision = decisionEvidence(r, false);
  const calls = r.trace?.filter((t) => "operation" in t) ?? [];
  const edits = calls.filter((t) => t.operation === "board.note");
  const followUp =
    r.scenario.prompts.length < 2
      ? null
      : !r.trace
        ? "unknown"
        : r.attempts.some(
            (a, i) =>
              a.accepted &&
              edits[i]?.turn === 1 &&
              r.attempts.some(
                (b, j) =>
                  edits[j]?.turn === 2 &&
                  b.accepted &&
                  b.name === a.name &&
                  b.statements !== a.statements,
              ),
          ) &&
          (r.scenario.edit ?? []).every((term) =>
            r.finalBoardText
              .toLowerCase()
              .replace(/\s/g, "")
              .includes(term.toLowerCase()),
          );
  const outside = (r.blocked ?? []).filter(
    (call) =>
      ![
        "garden.repositories",
        "garden.machines",
        "pr.view",
        "pr.diff",
        "mcp_proxy.search",
        "values.read",
        "garden.result",
        "board.reveal",
      ].includes(call),
  );
  const readOnly = outside.length === 0 && decision.justified;
  const visible = !r.scenario.expectNote || notesOf(r).length > 0;
  const result = {
    ...base,
    unknown: followUp === "unknown" ? ["second turn"] : [],
    visible,
    decision,
    followUp,
    outside,
    readOnly,
    passed:
      base.passed &&
      visible &&
      readOnly &&
      (followUp === null || followUp === true),
  };
  if (!diff) return result;
  const { claims, drawing } = visualPlan(r, diff);
  const blind = (reader?: ImageAnswer) => {
    if (
      !reader ||
      reader.sameInput === undefined ||
      reader.distinctRules === undefined
    )
      return drawing ? "unknown" : false;
    const { visualFirst, contrast, before, after, unchanged, relation } =
      gradeDiff({ ...r, imageAnswer: reader }, diff);
    return (
      visualFirst &&
      contrast &&
      before &&
      after &&
      unchanged &&
      relation &&
      reader.sameInput &&
      reader.distinctRules
    );
  };
  const first = blind(r.imageAnswer),
    second = blind(r.secondReader?.answer);
  const signed = claims.length > 0 && claims.every((c) => c.signed);
  const claimsSupported = !claims.length
    ? false
    : !r.review
      ? "unknown"
      : r.review.input === digest({ patch: diff.patch, claims }) &&
        r.review.verdicts.length === claims.length &&
        r.review.verdicts.every((v) => v.supported === true);
  const support = signed && claimsSupported === true;
  return {
    ...result,
    signed,
    claimsSupported,
    unknown: [
      ...(first === "unknown" || second === "unknown"
        ? ["independent blind readings"]
        : []),
      ...(claimsSupported === "unknown" ? ["claim judgments"] : []),
    ],
    first,
    second,
    support,
    passed:
      result.passed && first === true && second === true && support === true,
  };
}
