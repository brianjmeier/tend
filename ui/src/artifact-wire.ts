import type {
  TendArtifactComponent,
  TendArtifactDocument,
  TendArtifactJsonValue,
} from "./client"

// The shell's decoder for an artifact document on the wire. Documents arrive on
// two paths — fetched artifacts and context boards through the daemon RPC, and
// a context's inline presentation surface on the canvas snapshot stream — so
// the strictness lives here once rather than being written twice.

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const hasExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean =>
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key))

export const isArtifactIdentity = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 128 &&
  /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)

const isArtifactComponentType = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 64 &&
  /^[a-z][a-z0-9-]*$/.test(value)

export const isArtifactJson = (
  value: unknown,
): value is TendArtifactJsonValue => {
  let nodes = 0
  const visit = (candidate: unknown, depth: number): boolean => {
    nodes += 1
    if (nodes > 10_000 || depth > 32) return false
    if (
      candidate === null ||
      typeof candidate === "string" ||
      typeof candidate === "boolean"
    ) return true
    if (typeof candidate === "number") return Number.isFinite(candidate)
    if (Array.isArray(candidate)) {
      return candidate.every((entry) => visit(entry, depth + 1))
    }
    return isRecord(candidate) &&
      Object.entries(candidate).every(
        ([key, entry]) =>
          key.length <= 128 &&
          key !== "__proto__" &&
          visit(entry, depth + 1),
      )
  }
  return visit(value, 0)
}

const decodeArtifactComponent = (value: unknown): TendArtifactComponent => {
  if (!isRecord(value)) throw new Error("invalid artifact component")
  const keys = ["id", "type"]
  if (Object.hasOwn(value, "properties")) keys.push("properties")
  if (Object.hasOwn(value, "children")) keys.push("children")
  if (
    !hasExactKeys(value, keys) ||
    !isArtifactIdentity(value.id) ||
    !isArtifactComponentType(value.type) ||
    (value.properties !== undefined &&
      (!isRecord(value.properties) || !isArtifactJson(value.properties))) ||
    (value.children !== undefined &&
      (!Array.isArray(value.children) ||
        value.children.length > 512 ||
        !value.children.every(isArtifactIdentity)))
  ) {
    throw new Error("invalid artifact component")
  }
  return Object.freeze({
    id: value.id,
    type: value.type,
    ...(value.properties === undefined
      ? {}
      : { properties: Object.freeze({ ...value.properties }) }),
    ...(value.children === undefined
      ? {}
      : { children: Object.freeze([...value.children]) }),
  })
}

export const decodeArtifactDocument = (
  value: unknown,
  maximumComponents = 512,
): TendArtifactDocument => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "version",
      "rootComponentId",
      "components",
      "data",
    ]) ||
    value.version !== 1 ||
    !isArtifactIdentity(value.rootComponentId) ||
    !Array.isArray(value.components) ||
    value.components.length > maximumComponents ||
    !isRecord(value.data) ||
    !isArtifactJson(value.data)
  ) {
    throw new Error("invalid artifact document")
  }
  const components = value.components.map(decodeArtifactComponent)
  const ids = new Set(components.map(({ id }) => id))
  if (
    ids.size !== components.length ||
    !ids.has(value.rootComponentId) ||
    components.some((component) =>
      component.children?.some((childId) => !ids.has(childId)),
    )
  ) {
    throw new Error("invalid artifact document")
  }
  return Object.freeze({
    version: 1,
    rootComponentId: value.rootComponentId,
    components: Object.freeze(components),
    data: Object.freeze({ ...value.data }),
  })
}
