import { unnamedReference } from "tend";

export type Named = { readonly key: string; readonly brief: string | null };

const short = (words: string): string =>
  [...words].length > 90 ? [...words].slice(0, 89).join("") + "…" : words;

// A descriptive plan key is already a title. Older briefs may start with the
// identifier on its own line or before the goal.
export const ticketNamed = (
  { key, brief }: Named,
  cut: (goal: string) => string = short,
): string => {
  const id = /^(?:#|[a-z][a-z0-9]*-)?\d+(?=$|[\s:–—])/i.exec(key)?.[0];
  if (!id && unnamedReference([key]) === null) return cut(key);
  const prefix = id ?? key;
  for (const line of [key, ...(brief?.split("\n") ?? [])]) {
    const words = line.trim();
    if (words === prefix) continue;
    const rest = words.slice(prefix.length);
    const title =
      words.startsWith(prefix) && /^[\s:–—-]/.test(rest)
        ? rest.replace(/^[\s:–—-]+/, "")
        : words;
    if (title && unnamedReference([title]) === null) return cut(title);
  }
  return "Untitled ticket";
};
