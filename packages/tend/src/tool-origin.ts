import type { CalledBy } from "./tool";

export function allowsOrigin(
  by: CalledBy | null,
  declaring: string,
  within: string | null,
): boolean {
  if (by === null || by === "anyone") return true;
  if (by === "toolkits") return within === declaring;
  return (
    within !== null && (by === "any-toolkit" || by === `toolkit:${within}`)
  );
}
