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

/** A model id in words: `claude-opus-4-8` is `Opus 4.8`,
 *  `claude-haiku-4-5-20251001` is `Haiku 4.5`. Any other spelling is its
 *  own name. */
export const modelNameOf = (id: string): string => {
  const parts = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  if (parts === null) return id
  const [, family = "", major = "", minor] = parts
  const version = minor === undefined ? major : `${major}.${minor}`
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version}`
}
