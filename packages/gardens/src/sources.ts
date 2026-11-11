import { sourceKey, type SourceBinding } from "./template"
import type { SourceView, Sources } from "./views"

export const sourcesOf = (entries: readonly (readonly [SourceBinding, SourceView])[]): Sources =>
  Object.fromEntries(entries.map(([binding, view]) => [sourceKey(binding), view]))
