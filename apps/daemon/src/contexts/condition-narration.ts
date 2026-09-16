/**
 * One writer's narration on a context's condition list (§7).
 *
 * Conditions are shared territory: the reconciler owns `duplicate-id`,
 * `reload-failing`, `context-unavailable`; the loop host owns `loop-failing`;
 * arrivals and adapters own theirs. This helper is how a single-kind owner
 * speaks — it replaces exactly the kind it is given and leaves every other
 * writer's narration alone, so per-kind ownership holds by construction.
 * An unchanged detail (or an already-clear condition) writes nothing at all:
 * the board only hears about a condition when it has something to say.
 *
 * The loop host, the session host, and hosting each wrap this with their own
 * kind; a caller may only narrate kinds it owns.
 *
 * `beforeCommit` is the caller's last look from inside the writer's turn:
 * returning false withdraws the narration silently (a stopped loop has
 * nothing more to say), and a throw refuses it loudly (a retired
 * activation's lease must not paint).
 */

import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { FrameKind } from "../../../../packages/protocol/src/wire-vocabulary"

/** The one line a recorded detail may fill. Anything composing a message
 *  that must survive `clampDetail` (`loop-host.ts`) whole budgets against
 *  this bound. Declared on this leaf so the view builder — evaluated in the
 *  discovery worker child as well as the daemon — reads it without loading
 *  the loop host's graph. */
export const MAXIMUM_DETAIL_LENGTH = 240

export const narrateCondition = async (
  writer: StateWriter,
  contextId: string,
  kind: FrameKind,
  failure: string | null,
  beforeCommit?: () => boolean | void,
): Promise<void> => {
  await writer.writeIfChanged((document: StateDocument) => {
    if (beforeCommit?.() === false) return undefined
    const context = document.contexts.find(
      (candidate) => candidate.id === contextId,
    )
    if (context === undefined) return undefined
    const standing = context.conditions.find(
      (condition) => condition.kind === kind,
    )
    if (
      failure === null
        ? standing === undefined
        : standing?.detail === failure
    ) {
      return undefined
    }
    return {
      ...document,
      contexts: document.contexts.map((candidate) =>
        candidate.id === contextId
          ? {
              ...candidate,
              conditions: [
                ...candidate.conditions.filter(
                  (condition) => condition.kind !== kind,
                ),
                ...(failure === null ? [] : [{ kind, detail: failure }]),
              ],
            }
          : candidate,
      ),
    }
  })
}
