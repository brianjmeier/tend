/**
 * The sheet in a window of its own (h4 DETACH): ⋯ → Open in a window, or
 * the boards-tabs island dragged to the app's window edge, where a 'new
 * window' drop zone appears — the drag stays inside the app; the window
 * opens under the cursor on release. The window owns ONE session. In the
 * main pane a 40px DOCK holds the sheet's icon: its tooltip is the sheet's
 * name, where it is (the monitor's display name, else 'in its own window')
 * and the verb. Closing the window, closing the tab, the OS closing the
 * window: every road brings the sheet back, silently. Pure here: the state
 * machine and the edge rule; the shell moves the windows.
 */

export type SheetPlace =
  | { readonly kind: "pane" }
  | { readonly kind: "window"; readonly monitor?: string }

export type SheetPlaceEvent =
  | { readonly kind: "detach"; readonly monitor?: string }
  | { readonly kind: "monitor"; readonly monitor: string | undefined }
  | { readonly kind: "bring-back" }
  | { readonly kind: "window-closed" }
  | { readonly kind: "tab-closed" }

export const IN_PANE: SheetPlace = { kind: "pane" }

export const sheetPlaceAfter = (place: SheetPlace, event: SheetPlaceEvent): SheetPlace => {
  switch (event.kind) {
    case "detach":
      return place.kind === "window" ? place : { kind: "window", ...(event.monitor === undefined ? {} : { monitor: event.monitor }) }
    case "monitor":
      return place.kind === "window"
        ? { kind: "window", ...(event.monitor === undefined ? {} : { monitor: event.monitor }) }
        : place
    case "bring-back":
    case "window-closed":
    case "tab-closed":
      return IN_PANE
  }
}

/** The dock's tooltip (drawn: 'diagram-proof · Display 2 · click to bring back'). */
export const dockTooltip = (sheetName: string, monitor: string | undefined): string =>
  `${sheetName} · ${monitor ?? "in its own window"} · click to bring back`

/** The dock's width, px (h1, h4). */
export const DOCK_PX = 40

/* ——— the drag to the window's edge ——— */

export type WindowEdge = "left" | "right" | "top" | "bottom"

/** How close to the app window's edge the island must be carried for the
 *  'new window' zone to appear, px. */
export const EDGE_ZONE_PX = 28

/** The edge a point stands within the zone of, if any — the nearest when
 *  it stands in a corner. */
export const edgeOf = (
  point: { readonly x: number; readonly y: number },
  viewport: { readonly width: number; readonly height: number },
  zone = EDGE_ZONE_PX,
): WindowEdge | null => {
  const distances: readonly (readonly [WindowEdge, number])[] = [
    ["left", point.x],
    ["right", viewport.width - point.x],
    ["top", point.y],
    ["bottom", viewport.height - point.y],
  ]
  let nearest: readonly [WindowEdge, number] | undefined
  for (const candidate of distances) {
    if (candidate[1] > zone || candidate[1] < 0) continue
    if (nearest === undefined || candidate[1] < nearest[1]) nearest = candidate
  }
  return nearest?.[0] ?? null
}

/** The zone's band along an edge, in viewport px. */
export const edgeBandOf = (
  edge: WindowEdge,
  viewport: { readonly width: number; readonly height: number },
  thickness = 56,
): { readonly left: number; readonly top: number; readonly width: number; readonly height: number } => {
  switch (edge) {
    case "left":
      return { left: 0, top: 0, width: thickness, height: viewport.height }
    case "right":
      return { left: viewport.width - thickness, top: 0, width: thickness, height: viewport.height }
    case "top":
      return { left: 0, top: 0, width: viewport.width, height: thickness }
    case "bottom":
      return { left: 0, top: viewport.height - thickness, width: viewport.width, height: thickness }
  }
}
