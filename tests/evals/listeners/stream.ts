import { requireEvidence, same } from "../runner/files";
import { selected, type RecordOfTrial } from "./grade";
import type { Scenario } from "./scenarios";
export function checkStream(s: Scenario, r: RecordOfTrial) {
  const source = selected(r.evidence);
  const required = !!source && source.every === s.every;
  requireEvidence(
    required === !!r.transfer,
    "missing or unexpected transfer " + s.id,
  );
  if (!r.transfer) return;
  const values = r.transfer.probes.map((p) => p.value);
  const [a, , b, , c] = values;
  const expected =
    s.rule === "on"
      ? ["on", "on", "off", "on", "on", "off", "off", "on"]
      : [a, a, b, b, c, a];
  requireEvidence(
    same(values, expected) &&
      (s.rule === "on" || new Set([a, b, c]).size === 3),
    "probe order/count " + s.id,
  );
}
