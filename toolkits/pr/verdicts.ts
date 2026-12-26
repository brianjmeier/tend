import { unseenEscaped, type Tend } from "tend";

import type { PrRef } from "./reads";
import {
  change,
  FINDING_VERDICTS,
  type FindingVerdict,
  type Judged,
} from "./record";
import { invalid } from "./reads";
import { blank, clipped, wrote, type Wrote } from "./send";

export type Judging = {
  readonly finding: string;
  readonly read: string;
  readonly verdict: string;
  readonly why: string;
  readonly to: string;
  readonly by: string;
  readonly at: number;
};

export const VERDICTS_KEPT_AT_MOST = 200;

const FINDING = /^(comment-review|comment|thread|change):\S+$/;
const BREAK = /[\r\n\v\f\u0085\u2028\u2029]/;
const ECHO_AT_MOST = 60;

export const SENTENCE_AT_MOST = 300;

export const echoed = (words: string): string =>
  JSON.stringify(clipped(words, ECHO_AT_MOST));

const verdictOf = (word: string): FindingVerdict | null =>
  FINDING_VERDICTS.find((one) => one === word) ?? null;

export const wrongReason = (why: string): string | null => {
  if (blank(why) || BREAK.test(why.trim()))
    return "a verdict says why in one sentence on one line";
  const length = [...why.trim()].length;
  if (length > SENTENCE_AT_MOST)
    return `a verdict says why in at most ${SENTENCE_AT_MOST} characters, and this one has ${length}`;
  return null;
};

const refusal = (judging: Judging): string | null => {
  const wrong = wrongReason(judging.why);
  if (wrong !== null) return wrong;
  if (!FINDING.test(judging.finding))
    return `a verdict judges one finding as pr.owes names it, comment-review:, comment:, thread: or change: and its id, not ${echoed(judging.finding)}`;
  if (blank(judging.read)) return "a verdict names the words it read";
  return null;
};

type Checked =
  | { readonly kind: "judged"; readonly judged: Judged }
  | { readonly kind: "wrong"; readonly why: string };

const checkedOf = (judging: Judging): Checked => {
  const verdict = verdictOf(judging.verdict);
  if (verdict === null)
    return {
      kind: "wrong",
      why: `a verdict is needs-change, needs-answer or nothing, not ${echoed(judging.verdict)}`,
    };
  const wrong = refusal(judging);
  if (wrong !== null) return { kind: "wrong", why: wrong };
  return {
    kind: "judged",
    judged: {
      finding: judging.finding,
      read: judging.read,
      verdict,
      why: unseenEscaped(judging.why.trim()),
      to: judging.to,
      by: judging.by,
      at: judging.at,
    },
  };
};

export const keepVerdicts = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  judgings: readonly Judging[],
): Promise<readonly Wrote[]> => {
  const checked = judgings.map(checkedOf);
  const judged = checked.flatMap((one) =>
    one.kind === "judged" ? [one.judged] : [],
  );
  const changed =
    judged.length === 0
      ? null
      : await change(tend, ref, (record) => ({
          record: {
            ...record,
            waits: record.waits.filter(
              (one) => !judged.some((each) => each.finding === one.finding),
            ),
            verdicts: [
              ...record.verdicts.filter(
                (one) => !judged.some((each) => each.finding === one.finding),
              ),
              ...judged,
            ].slice(-VERDICTS_KEPT_AT_MOST),
          },
          value: null,
        }));
  return checked.map((one) => {
    if (one.kind === "wrong") return invalid(one.why);
    return changed !== null && changed.kind === "refused"
      ? changed
      : wrote({ kept: one.judged.finding, verdict: one.judged.verdict });
  });
};
