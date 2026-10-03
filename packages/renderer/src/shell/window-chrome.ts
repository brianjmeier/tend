
export const shellKindOf = (): string | undefined =>
  typeof document === "undefined" ? undefined : document.documentElement.dataset.shell

export const TRAFFIC_LIGHT_INSET = 38

export const RAIL_WIDTH = 84

export const windowInsetOf = (shell: string | undefined, zoom = 1): number =>
  shell === "tauri" ? TRAFFIC_LIGHT_INSET / zoom : 0

const lightsColumnOf = (shell: string | undefined, zoom = 1): number =>
  shell === "tauri" ? Math.max(RAIL_WIDTH, RAIL_WIDTH / zoom) : 0

export const railWidthOf = (shell: string | undefined, zoom = 1): number =>
  Math.max(RAIL_WIDTH, lightsColumnOf(shell, zoom))

export const DETACHED_HEAD_HEIGHT = 44

export const detachedHeadStyle = (
  shell: string | undefined,
  zoom: number,
  padding: number,
): { readonly height: number; readonly paddingLeft: number } => ({
  height: Math.max(DETACHED_HEAD_HEIGHT, windowInsetOf(shell, zoom)),
  paddingLeft: Math.max(padding, lightsColumnOf(shell, zoom)),
})
