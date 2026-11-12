import { sourceKey, type SourceBinding } from "../../protocol/src/garden-template"
import type { SourceView, Sources } from "../src/views"

export const sourcesOf = (entries: readonly (readonly [SourceBinding, SourceView])[]): Sources =>
  Object.fromEntries(entries.map(([binding, view]) => [sourceKey(binding), view]))
