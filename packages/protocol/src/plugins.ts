import type { Decoded } from "./decode"
import type { RoleId, ToolkitId } from "./ids"

export const MANIFEST = "plugin.json"

export const LOCK = "plugins.lock"

export type PluginManifest = { readonly name: string; readonly version: string; readonly writtenFor: number; readonly toolkits: readonly ToolkitId[]; readonly roles: readonly RoleId[] }

export type PluginSource = { readonly kind: "git"; readonly address: string; readonly revision: string; readonly folder: string } | { readonly kind: "folder"; readonly path: string }

export type LockLine = { readonly name: string; readonly version: string; readonly source: PluginSource; readonly toolkits: readonly ToolkitId[]; readonly roles: readonly RoleId[]; readonly files: readonly string[]; readonly sha256: string }

export type PluginsLock = { readonly plugins: readonly LockLine[] }

export const manifestOf = (_text: string): Decoded<PluginManifest> => ({ kind: "refused", why: "not read yet" })

export const lockOf = (_text: string): Decoded<PluginsLock> => ({ kind: "refused", why: "not read yet" })
