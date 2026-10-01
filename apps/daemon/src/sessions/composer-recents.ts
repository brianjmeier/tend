/**
 * The composer's model recents (ledger 59): the last five models the person
 * chose, newest first, kept on the reading daemon's document and read by
 * every renderer's model menu off the snapshot. Pure over the document;
 * `composer.recent` is the verb.
 */

import { modelValueOf, type AgentModel } from "../../../../packages/tend/src/index"
import {
  COMPOSER_RECENTS_MAX,
  type ComposerRecord,
  type StateDocument,
} from "../state/state-document"

export type ModelRef = AgentModel

const sameModel = (left: ModelRef, right: ModelRef): boolean =>
  modelValueOf(left) === modelValueOf(right)

const copyOf = (model: ModelRef): ModelRef =>
  "provider" in model ? { provider: model.provider, modelId: model.modelId } : { modelId: model.modelId }

/** The document with `model` at the head of the recents, deduplicated and
 *  capped; `undefined` when it already leads. */
export const noteRecentModel = (
  document: StateDocument,
  model: ModelRef,
): StateDocument | undefined => {
  const recents = document.composer?.recents ?? []
  if (recents[0] !== undefined && sameModel(recents[0], model)) return undefined
  return {
    ...document,
    composer: {
      recents: [
        copyOf(model),
        ...recents.filter((entry) => !sameModel(entry, model)),
      ].slice(0, COMPOSER_RECENTS_MAX),
    },
  }
}

export const sameComposer = (
  left: ComposerRecord | undefined,
  right: ComposerRecord | undefined,
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.recents.length === right.recents.length &&
    left.recents.every((entry, index) => sameModel(entry, right.recents[index]!)))
