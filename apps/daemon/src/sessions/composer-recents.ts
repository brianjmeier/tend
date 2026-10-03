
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
