/**
 * A model as a program names it. A program that routes its models through
 * providers (Pi) names one by its provider and the id there; a program that
 * names its models by a bare id (Claude Code, Codex) names no provider.
 */

export type AgentModel = { modelId: string } | { provider: string; modelId: string }

/** The program's `model` setting value: `provider/id`, or the bare id. */
export const modelValueOf = (model: AgentModel): string =>
  "provider" in model ? `${model.provider}/${model.modelId}` : model.modelId

/** A `model` setting value as a model, split at its first slash; a value
 *  with no slash inside it is a bare id. */
export const modelOfValue = (value: string): AgentModel => {
  const slash = value.indexOf("/")
  return slash > 0 && slash < value.length - 1
    ? { provider: value.slice(0, slash), modelId: value.slice(slash + 1) }
    : { modelId: value }
}
