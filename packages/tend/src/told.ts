import { decodeWith, list, text, type TendyId } from "../../protocol/src/index";
import type { Tend } from "./tend";

const TOLD_AT_MOST = 200;

export const quoted = (words: string): string =>
  words
    .split(/\r\n|[\r\n\u2028\u2029\u0085]/)
    .map((line) => `> ${line}`)
    .join("\n");

export type ToldOnce =
  | { readonly kind: "told" }
  | { readonly kind: "before" }
  | { readonly kind: "unsaid"; readonly why: string }
  | { readonly kind: "unkept" };

const toldIn = (kept: unknown): readonly string[] => {
  const told = decodeWith(list(text), kept);
  return told.kind === "decoded" ? told.value : [];
};

export const tellOnce = async (
  tend: Pick<Tend, "mail" | "store">,
  book: string,
  to: TendyId,
  entry: string,
  words: string,
): Promise<ToldOnce> => {
  if (toldIn(await tend.store.get(book)).includes(entry))
    return { kind: "before" };
  const mailed = await tend.mail(to, words);
  if (mailed.kind !== "done")
    return {
      kind: "unsaid",
      why:
        mailed.kind === "refused"
          ? mailed.refusal.why
          : "the letter waits to be let through",
    };
  const kept = await tend.store.update(book, (now) =>
    [...toldIn(now), entry].slice(-TOLD_AT_MOST),
  );
  return kept.kind === "written" ? { kind: "told" } : { kind: "unkept" };
};
