// A conservative inventory for reviewers. Never grants a tool permission or
// retries it. The receiving toolkit must document and enforce the prerequisite.
import { shipped } from "../../guidance";
type Policy = "read" | "receipt" | "once" | "person" | "inspect";

export function policy(call: string, onlyReads: boolean): Policy {
  if (onlyReads) return "read";
  if (call === "memory.keep") return "receipt";
  if (call === "garden.start" || call === "garden.startOnce") return "once";
  if (call === "reviewers.resolveSubmission") return "person";
  return "inspect";
}

export async function catalog() {
  const registry = await shipped();
  const groups: Record<Policy, string[]> = {
    read: [],
    receipt: [],
    once: [],
    person: [],
    inspect: [],
  };
  for (const kit of registry.toolkits()) {
    for (const [name, tool] of Object.entries(kit.tools)) {
      const call = kit.id + "." + name;
      groups[policy(call, tool.onlyReads)].push(call);
    }
  }
  for (const entries of Object.values(groups)) entries.sort();
  return { toolkits: registry.toolkits().length, groups };
}

if (import.meta.main) console.log(JSON.stringify(await catalog(), null, 2));
