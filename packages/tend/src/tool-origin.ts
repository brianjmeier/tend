import type { CalledBy } from "./tool";

// This is the source restriction only. The caller still needs its role
// and reach checks. A missing declaration imposes no source restriction.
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
