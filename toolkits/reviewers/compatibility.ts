import { done, refused, type Json, type Tend } from "tend";
import type { Ref, Snapshot } from "./checklist";
import { legacyProgress, legacyRetire } from "./legacy-progress";

const commentKey = (key: string) => `comment ${key}`;
export const priorOf = async (tend: Tend, key: string) => {
  const id = await tend.store.get(commentKey(key));
  return typeof id === "number" ? id : null;
};

export const publishOn = async (
  tend: Tend,
  key: string,
  ref: Ref,
  snapshot: Snapshot,
  line: string,
) => {
  const prior = await priorOf(tend, key);
  const id = await legacyProgress(tend, ref, snapshot, prior);
  if (id === null)
    return refused(
      "unreachable",
      "GitHub could not update the review checklist.",
    );
  if ((await tend.store.put(commentKey(key), id)).kind !== "written") {
    if (prior === null) await legacyRetire(tend, ref, id);
    return refused("unreachable", "The comment could not be kept.");
  }
  await tend.stand(line);
  return done("updated", true);
};

export type GitHubVerdict = "approve" | "request-changes";

export const checkedWords = (checked: readonly string[]): string =>
  ["What we checked:", checked.join("  \n")].join("\n");

export const postOn = async (
  tend: Tend,
  key: string,
  ref: Ref,
  commit: string,
  verdict: GitHubVerdict,
  summary: string,
  comments: readonly Json[],
  checked: readonly string[],
  prior: number | null,
) => {
  const review = {
    ...ref,
    commit,
    verdict,
    requireVerdict: true,
    body: summary,
    comments: [...comments],
  };
  if (checked.length === 0) return tend.call("pr.review", review);
  const body = checkedWords(checked) + "\n\n" + summary;
  const sent = await tend.call("pr.review", { ...review, body });
  if (sent.kind === "done" && prior !== null) {
    if (await legacyRetire(tend, ref, prior).catch(() => false))
      await tend.store.remove(commentKey(key));
  }
  return sent;
};
