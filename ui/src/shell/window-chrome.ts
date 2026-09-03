/**
 * The window's own chrome under the Tauri shell (ledger 128): macOS draws
 * the traffic lights over the webview (titleBarStyle Overlay), so the
 * sidebar and the rail reserve a top inset that holds them and is the
 * window's drag region. The lights sit at `trafficLightPosition` in
 * src-tauri/tauri.conf.json (mirrored by lib.rs's reapply) — inside this
 * inset. The harness and the phone reserve nothing.
 */

/** The inset's height, px: the lights (14px, measured) centred, 38 tall. */
export const TRAFFIC_LIGHT_INSET = 38

/** The lights span x 14–74 (14px at a 23px pitch, measured in 0.1.78):
 *  wider than the 56px rail, so while the rail is folded the first pane's
 *  tab strip opens with a drag gutter this wide — the first tab starts at
 *  x 56 + 8 + 28 = 92, 18px of air after the green light (Brian: ≥ 8 on
 *  every side; the strips keep their 40px). */
export const RAIL_STRIP_INSET = 28

export const windowInsetOf = (shell: string | undefined): number =>
  shell === "tauri" ? TRAFFIC_LIGHT_INSET : 0

export const stripInsetOf = (shell: string | undefined, railFolded: boolean): number =>
  shell === "tauri" && railFolded ? RAIL_STRIP_INSET : 0
