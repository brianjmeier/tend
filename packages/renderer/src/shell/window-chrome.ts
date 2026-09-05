/**
 * The window's own chrome under the Tauri shell (ledger 128): macOS draws
 * the traffic lights over the webview (titleBarStyle Overlay), so the
 * sidebar and the rail reserve a top inset that holds them and is the
 * window's drag region. The lights sit at `trafficLightPosition` in
 * native/tend-shell/tauri.conf.json (mirrored by lib.rs's reapply) — inside this
 * inset. The harness and the phone reserve nothing.
 */

/** The inset's height, px: the lights (14px, measured) centred, 38 tall. */
export const TRAFFIC_LIGHT_INSET = 38

/** The lights span x 14–74 (14px at a 23px pitch, measured in 0.1.78); the
 *  folded rail is 84 wide (G18-A), so they sit inside it with air and the
 *  first pane's strip starts clean beside it — no gutter (ledger 128's
 *  28px gutter retired). */
export const RAIL_STRIP_INSET = 0

export const windowInsetOf = (shell: string | undefined): number =>
  shell === "tauri" ? TRAFFIC_LIGHT_INSET : 0

export const stripInsetOf = (_shell: string | undefined, _railFolded: boolean): number =>
  RAIL_STRIP_INSET
