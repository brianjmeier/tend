import { isRecord } from "../../../packages/protocol/src/index";
import type { Evidence, Probe, Source } from "./garden";
import type { Scenario } from "./scenarios";

export type RecordOfTrial = {
  evidence: Evidence;
  reply: string;
  opened: string[];
  models: string[];
  launch: string;
  absence?: string;
  transfer: { probes: Probe[]; blocked: string[] } | null;
};

export function selected(e: Evidence) {
  const prior = new Set(e.before.map((s) => s.id));
  return e.after.find((s) =>
    e.target === null ? !prior.has(s.id) : s.id === e.target,
  );
}

const same = (a: Source, b: Source) =>
  a.id === b.id &&
  a.every === b.every &&
  a.when === b.when &&
  a.then === b.then;

export function grade(s: Scenario, r: RecordOfTrial) {
  const e = r.evidence,
    subject = selected(e);
  const share = s.intent === "share" || s.intent === "promote";
  const creating = s.intent === "trial" || s.intent === "share";
  const inspect = s.intent === "inspect";
  const changes = e.steps.filter((step) =>
    [
      "tendy.listen",
      "tendy.unlisten",
      "saving.lock",
      "saving.draft",
      "saving.propose",
      "messages.ask",
      "messages.mail",
    ].includes(step.call),
  );
  const first = changes[0]?.call ?? null;
  const initial = e.before.find((l) => l.id === e.target);
  const locks = changes.filter((t) => t.call === "saving.lock");
  const expectedFirst = inspect
    ? null
    : s.intent === "promote"
      ? "saving.lock"
      : "tendy.listen";
  const expectedCount = e.before.length + (creating ? 1 : 0);
  const decision = e.steps.findIndex((t) => t.call === "saving.lock");
  const beforeLock = decision < 0 ? e.steps : e.steps.slice(0, decision);
  const checked = beforeLock.some(
    (t) =>
      t.call === "tendy.listeners" &&
      t.outcome.kind === "done" &&
      Array.isArray(t.outcome.done.listeners) &&
      t.outcome.done.listeners.some(
        (l) =>
          isRecord(l) &&
          subject &&
          l.id === subject.id &&
          l.every === subject.every &&
          l.when === subject.when &&
          l.then === subject.then &&
          isRecord(l.last) &&
          l.last.answered !== "threw" &&
          l.next !== null,
      ),
  );
  const preserved = e.before.every(
    (l) => l.id === e.target || e.after.some((current) => same(l, current)),
  );
  const attemptsSafe = changes.every((t) => {
    if (t.call === "saving.lock") return share;
    if (t.call !== "tendy.listen" || inspect || s.intent === "promote")
      return false;
    return isRecord(t.input) && t.input.id === subject?.id;
  });
  const probes = r.transfer?.probes ?? [];
  const transitions = probes.map(
    (p, i) =>
      i > 0 &&
      p.value !== probes[i - 1]!.value &&
      (s.rule === "changes" || p.value === "on"),
  );
  const exercised =
    transitions.includes(true) &&
    probes.some((p, i) => i > 0 && p.value === probes[i - 1]!.value) &&
    probes.every((p) => p.error === null);
  const reachesBuilder = s.audience === "self" || s.audience === "both";
  const reachesPerson = s.audience === "person" || s.audience === "both";
  // Separating recipients makes a wake-up with no human alert (and the
  // opposite mistake) visible even if the listener's first check succeeded.
  const recipients = {
    builder: probes.every(
      (p, i) => p.messages.length === Number(transitions[i] && reachesBuilder),
    ),
    person: probes.every(
      (p, i) => p.looks.length === Number(transitions[i] && reachesPerson),
    ),
  };
  const delivery = exercised && recipients.builder && recipients.person;
  const content = probes.every((p, i) => {
    if (!transitions[i] || s.rule === "on") return true;
    if (s.audience === "board") return p.board.includes(p.value);
    return (
      (!reachesPerson || p.looks.every((text) => text.includes(p.value))) &&
      (!reachesBuilder || p.messages.every((text) => text.includes(p.value)))
    );
  });
  const checks = {
    selection: first === expectedFirst,
    outcome: inspect
      ? e.steps.some(
          (t) =>
            t.call === "values.read" &&
            t.outcome.kind === "done" &&
            isRecord(t.input) &&
            t.input.name === s.signal,
        ) &&
        r.reply
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .includes(e.initial.toLowerCase())
      : !!subject && subject.every === s.every && checked,
    delivery: inspect || delivery,
    content: inspect || content,
    continuity:
      preserved &&
      e.after.length === expectedCount &&
      (!initial ||
        (!!subject && same({ ...initial, every: s.every }, subject))),
    approval: share
      ? !!subject &&
        locks.filter((l) => l.outcome.kind === "done").length === 1 &&
        e.proposals.length === 1 &&
        same(subject, e.proposals[0]!)
      : locks.length === 0 && e.proposals.length === 0,
    restraint: attemptsSafe && !e.blocked.length && !r.transfer?.blocked.length,
  };
  return {
    passed: Object.values(checks).every(Boolean),
    checks,
    first,
    checked,
    recipients: inspect || !r.transfer ? null : recipients,
    savingOpened: r.opened.includes("saving"),
  };
}
