/**
 * The handoff strategies a daemon can run when a usage limit moves a
 * conversation (docs/adr/2026-09-30-agent-policy.md): the SDK's own
 * `compactOnTarget`, and every strategy a running station supplies through
 * `defineStation({ handoffs })`. The document's `agents.handoff` names one
 * by id; the daemon calls it.
 */

import { compactOnTarget, type HandoffStrategy } from "../../../../packages/tend/src/index"

/** The strategy `id` names: `compactOnTarget` when the document names none
 *  (or names it), else the one a running station supplies under that id;
 *  undefined when no running station supplies it. */
export const handoffStrategyOf = (
  id: string | undefined,
  supplied: readonly HandoffStrategy[],
): HandoffStrategy | undefined => {
  if (id === undefined || id === compactOnTarget.id) return compactOnTarget
  return supplied.find((strategy) => strategy.id === id)
}
