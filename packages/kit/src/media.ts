import { firstWordsOf } from "./language";
import { Media } from "./parts/media/media";

export type MediaSources =
  | { readonly kind: "read"; readonly sources: readonly string[] }
  | { readonly kind: "unquoted" };

export const mediaIn = (statements: string): MediaSources => {
  const calls = firstWordsOf(statements, Media.name);
  const sources = calls.flatMap((one) => (one === null ? [] : [one.words]));
  return sources.length < calls.length
    ? { kind: "unquoted" }
    : { kind: "read", sources: [...new Set(sources)] };
};

export const withMedia = (
  statements: string,
  kept: ReadonlyMap<string, string>,
): string =>
  firstWordsOf(statements, Media.name).reduceRight((out, one) => {
    const id = one === null ? undefined : kept.get(one.words);
    return one === null || id === undefined
      ? out
      : `${out.slice(0, one.start)}${JSON.stringify(id)}${out.slice(one.end)}`;
  }, statements);
