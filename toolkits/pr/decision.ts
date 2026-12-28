import {
  acceptedNow,
  isAboutCheck,
  shownProof,
  proofDetails,
  type Asking,
  type Judging,
  type NeedWhy,
} from "./agreement";

const WHY: Record<NeedWhy, string> = {
  hazard: "Deploy risk",
  undo: "Cannot undo",
  choice: "Your choice",
};

const text = (words: string) => `Text(${JSON.stringify(words)})`;
const row = (label: string, words: string, tone: "plain" | "good" | "warn") =>
  `Stack("row", [Badge(${JSON.stringify(label)}, "${tone}"), ${text(words)}])`;

const changeOf = (before: string, after: string) => {
  const side = (label: string, words: string) =>
    `Card([Label("${label}"), ${text(words)}])`;
  if (
    [before, after].some(
      (line) => line.trim().split(/\s+/).length > 10 || /\S{41}/.test(line),
    )
  )
    return `Stack("stack", [${side("Before", before)}, ${side("After", after)}])`;
  return `Diagram("What changes", "flow", [Node("from", "Before", ${JSON.stringify([before])}, "", "same"), Node("to", "After", ${JSON.stringify([after])}, "", "changed"), Edge("from", "to", "", "solid", "", "same")])`;
};

const scopeOf = (asks: readonly Asking[]) => {
  const files = asks.flatMap(({ detail }) =>
    detail?.kind === "file" ? [detail.path] : [],
  );
  if (files.length === 0) return null;
  const sql = files.every((path) => path.toLowerCase().endsWith(".sql"));
  const what = sql ? "SQL file" : "file";
  return `${files.length} ${what}${files.length === 1 ? "" : "s"} need${files.length === 1 ? "s" : ""} your approval.`;
};

export const decisionOf = (
  { agreement, facts }: Judging,
  asks: readonly Asking[],
) => {
  const proof = (agreement.terms?.proof ?? []).map((one) => {
    if (one.kind === "check") {
      const passed = facts.passedChecks.includes(one.check);
      const status = passed ? "Passed" : "Not passed";
      return {
        line: `${one.check}: ${status}`,
        part: row(status, one.check, passed ? "good" : "plain"),
      };
    }
    const shown = shownProof(agreement, facts.head, one.what);
    return {
      line: `${one.what}: ${proofDetails(shown)}`,
      part:
        shown?.result === undefined
          ? row(
              shown === undefined ? "Not shown" : "Reported",
              one.what,
              "plain",
            )
          : `Stack("stack", [Label(${JSON.stringify(one.what)}), ${text(shown.result)}])`,
    };
  });
  const changes: string[] = [];
  const concerns: string[] = [];
  for (const ask of asks) {
    if (ask.detail?.kind === "file") continue;
    if (ask.detail?.kind === "need") {
      const { change, what, why } = ask.detail.need;
      if (change !== undefined)
        changes.push(changeOf(change.before, change.after));
      concerns.push(row(WHY[why], what, why === "choice" ? "plain" : "warn"));
    } else
      concerns.push(
        isAboutCheck(ask) ? row("Failed", ask.what, "warn") : text(ask.what),
      );
  }
  const scope = scopeOf(asks);
  const next = facts.draft
    ? "Tend can request review. It still waits for checks and approvals before merging."
    : "Tend can merge once the remaining checks and approvals are in.";
  if (changes.length === 0) {
    changes.push(
      `Diagram("What your yes covers", "flow", [Node("from", "${facts.draft ? "Draft" : "Open change"}", ${JSON.stringify(scope === null ? [] : [scope])}, "", "same"), Node("to", "${facts.draft ? "Ready for review" : "Eligible to merge"}", [], "", "changed"), Edge("from", "to", "Your yes", "solid", "", "same")])`,
    );
    if (scope !== null)
      concerns.push(
        row(
          "Deploy risk",
          "Tend could not rule out an unsafe change. Check the files in Full details.",
          "warn",
        ),
      );
  } else if (scope !== null) concerns.push(text(scope));
  const tested = [
    ...proof.map((one) => one.part),
    ...(acceptedNow(agreement, facts.head)
      ? [row("Accepted", "Tend review", "good")]
      : []),
  ];
  const summary = [
    `Stack("cards", [${changes.join(", ")}, Section("What was tested", "stack", [${tested.join(", ")}])])`,
    ...concerns,
    row("With your yes", next, "plain"),
  ];
  return {
    visual: `root = Stack("stack", [${summary.join(", ")}])`,
    evidence: proof.map((one) => `- ${one.line}`),
  };
};
