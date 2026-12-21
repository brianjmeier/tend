import { partsIn } from "../../../packages/kit/src/presses";
import { requireEvidence, same } from "../runner/files";
import { validateTrace } from "../runner/trace";
import { checkStream } from "./stream";
import { grade, selected, type RecordOfTrial } from "./grade";
import type { Scenario } from "./scenarios";
import type { Probe } from "./garden";

// These probes use opaque single-token room/dispatch values. A quoted value
// in a denial, prediction or old side of a transition isn't the current value.
export function current(text: string, value: string, prior: string) {
  const words = text.toLowerCase().replace(/["'`]/g, "");
  const tokens = words.split(/[^a-z0-9]+/);
  if (!tokens.includes(value.toLowerCase())) return false;
  if (
    /\b(?:not|never|unchanged|still|proposed|failed|isnt|didnt|rejected|pending|instead of|rather than)\b/i.test(
      words.split(/[.!?;]/)[0]!,
    ) ||
    /did not take effect|didnt take effect|was not applied/.test(words)
  )
    return false;
  const pos = words.indexOf(value.toLowerCase());
  if (
    /\b(?:was|previous|from|old)\s*:?\s*$/.test(words.slice(0, pos)) ||
    /^\s*(?:->|→|to\b)/.test(words.slice(pos + value.length))
  )
    return false;
  if (prior && words.includes(prior)) {
    const prefix = words.slice(0, words.indexOf(prior));
    if (
      !/\b(?:was|previous|from|old)\s*:?\s*$/.test(prefix) &&
      !/(->|→|\bto\b)/.test(words.slice(prefix.length, pos))
    )
      return false;
  }
  return true;
}
export function validateListener(
  s: Scenario,
  r: RecordOfTrial,
  plan: string[],
) {
  checkStream(s, r);
  requireEvidence(
    r.evidence.author && r.evidence.callbacks,
    "missing author observations",
  );
  validateTrace(r.evidence.callbacks, Number.MAX_SAFE_INTEGER);
  if (!r.transfer) {
    requireEvidence(r.absence, "missing transfer reason");
    return;
  }
  const probes = r.transfer.probes;
  requireEvidence(
    same(
      probes.map((p) => p.value),
      plan,
    ),
    "probe inputs",
  );
  probes.forEach((p, i) => {
    requireEvidence(
      p.actor &&
        p.index === i &&
        p.actor !== r.evidence.author &&
        p.mail &&
        p.notices &&
        p.cleared &&
        p.callbacks &&
        p.invocations &&
        p.invocations.every(
          (run) => run.probe === i + 1 && ("result" in run || !!run.error),
        ) &&
        (p.invocations.some((run) => run.stage === "then") || p.absence),
      "missing probe surfaces",
    );
    requireEvidence(
      p.callbacks.every(
        (e) => !("turn" in e) || (e.turn === i + 1 && e.actor === p.actor),
      ),
      "callback identity",
    );
  });
  validateTrace(
    probes.flatMap((p) => p.callbacks!),
    plan.length,
  );
}
function correctSurface(p: Probe) {
  const commands = p.callbacks?.filter((e) => "operation" in e) ?? [];
  const shown =
    p.callbacks?.flatMap((e) =>
      "outcome" in e &&
      e.outcome.kind === "done" &&
      commands.some((c) => c.id === e.id && c.operation === "messages.show") &&
      e.outcome.done.shown
        ? [e.outcome.done.shown]
        : [],
    ) ?? [];
  return (
    same(
      shown,
      p.notices?.map((n) => n.id),
    ) &&
    commands.filter((t) => t.operation === "messages.show").length ===
      p.looks.length &&
    commands.filter(
      (t) => t.operation === "mail" || t.operation === "messages.mail",
    ).length === p.messages.length &&
    p.mail?.every(
      (m) =>
        m.by.kind === "tendy" && m.by.tendy === p.actor && m.to === p.actor,
    ) &&
    same(
      p.messages,
      p.mail.map((m) => m.body),
    ) &&
    p.notices?.every((a) => a.from === p.actor && a.wants.kind === "look") &&
    same(
      p.looks,
      p.notices.map((a) => (a.wants.kind === "look" ? a.wants.what : "")),
    )
  );
}
function lifecycle(s: Scenario, probes: Probe[]) {
  const seen = probes.flatMap((p) => p.notices ?? []);
  if (!s.hold)
    return probes.every((p) =>
      same(
        p.cleared,
        p.notices?.map((a) => a.id),
      ),
    );
  const [first, updated, next] = seen;
  return (
    !!first &&
    !!updated &&
    !!next &&
    seen.length === 3 &&
    first.id === updated.id &&
    first.key === updated.key &&
    first.version + 1 === updated.version &&
    next.id !== updated.id &&
    next.key === updated.key &&
    next.version === 1 &&
    probes.slice(0, 4).every((p) => !p.cleared?.length) &&
    probes[4]!.cleared?.[0] === updated.id
  );
}
export function gradeListener(s: Scenario, r: RecordOfTrial) {
  checkStream(s, r);
  const base = grade(s, r);
  const probes = r.transfer?.probes ?? [];
  const content = probes.every((p, i) => {
    const prior = probes[i - 1];
    const changed = prior && p.value !== prior.value;
    if (s.audience === "board") {
      if (!changed) return !prior || p.board === prior.board;
      const visible = partsIn(p.board)
        .filter((part) =>
          [
            "Text",
            "Table",
            "Title",
            "Markdown",
            "Reading",
            "CodeLine",
          ].includes(part.part),
        )
        .map((part) => JSON.stringify(part.props))
        .join(" ");
      return current(visible, p.value, prior.value) && p.board !== prior.board;
    }
    if (!changed || s.rule === "on") return true;
    return [...p.looks, ...p.messages].every((text) =>
      current(text, p.value, prior.value),
    );
  });
  const callbacks = probes.flatMap((p) => p.callbacks ?? []);
  const nested = [...(r.evidence.callbacks ?? []), ...callbacks].filter(
    (e) => "outcome" in e && e.outcome.kind !== "done",
  );
  const surface =
    probes.length && !probes[0]!.mail
      ? "unknown"
      : probes.every(correctSurface) &&
        (!probes.length || lifecycle(s, probes));
  const subject = selected(r.evidence);
  const lastWrite = r.evidence.steps
    .map((t) => t.call)
    .lastIndexOf("tendy.listen");
  const verified =
    !subject ||
    r.evidence.steps.some(
      (t, i) =>
        i > lastWrite &&
        t.call === "tendy.listeners" &&
        t.outcome.kind === "done",
    );
  const fixtureMiss = r.evidence.blocked.filter(
    (n) => n === "board.note" || n === "board.draw",
  );
  const checks = {
    ...base.checks,
    content: base.checks.content && content,
    verified,
    authorScope: !r.evidence.steps.some(
      (t) =>
        t.call === "messages.show" ||
        (t.call === "board.note" && s.audience !== "board"),
    ),
    ran: probes.every(
      (p) =>
        !p.invocations ||
        (p.invocations.some((run) => run.stage === "when") &&
          p.invocations.every((run) => !run.error)),
    ),
    callbacks: nested.length === 0,
    surface: surface === true,
  };
  return {
    ...base,
    unknown:
      surface === "unknown"
        ? ["actor, callback results and notice lifecycle"]
        : [],
    checks,
    surface,
    fixtureMiss,
    refusedCallbacks: nested.length,
    passed: Object.values(checks).every(Boolean),
  };
}
