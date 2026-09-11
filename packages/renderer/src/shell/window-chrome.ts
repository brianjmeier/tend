/**
 * The window's own chrome under the Tauri shell (ledger 128): macOS draws
 * the traffic lights over the webview (titleBarStyle Overlay), so the
 * sidebar and the rail reserve a top inset that holds them and is the
 * window's drag region. The lights sit at `trafficLightPosition` in
 * native/tend-shell/tauri.conf.json (mirrored by lib.rs's reapply) — inside this
 * inset. The harness and the phone reserve nothing.
 *
 * The lights are native: ⌘+/⌘− page zoom rescales every CSS px around
 * them while they hold their physical place and size. So the room they
 * need is measured in physical px and handed out divided by the zoom.
 */

/** The inset's height, physical px: the lights (14px, measured) centred, 38 tall. */
export const TRAFFIC_LIGHT_INSET = 38

/** The folded rail's width (Brian's rulings 3, page 5 G18-A): the traffic
 *  lights (x 14–74) sit inside it with air, and 40px cells centred in 84
 *  keep the icon column at x 42 — the open sidebar's column. Zoomed out
 *  the rail widens (below) and its cells centre in the wider column. */
export const RAIL_WIDTH = 84

/** The inset the sidebar / rail reserves, CSS px at this zoom. */
export const windowInsetOf = (shell: string | undefined, zoom = 1): number =>
  shell === "tauri" ? TRAFFIC_LIGHT_INSET / zoom : 0

/** The folded rail's width, CSS px at this zoom: never narrower than the
 *  lights' own 84 physical px. Zoomed in, the design's 84 already holds
 *  them; the open sidebar (244, so 122 physical at the 0.5 floor) always does. */
export const railWidthOf = (shell: string | undefined, zoom = 1): number =>
  shell === "tauri" ? Math.max(RAIL_WIDTH, RAIL_WIDTH / zoom) : RAIL_WIDTH
