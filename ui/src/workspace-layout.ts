/**
 * The workspace's own geometry: which context a tab stands for, and how a
 * pinned set of them tiles.
 *
 * The Board's row is one reading of the collection; tabs and a grid are two
 * more. All three are renderer state — the daemon never hears about views
 * (docs/views.md) — so everything here is plain data in, plain data out:
 * the tab strip's order, which tab stands active, and the grid's cols×rows
 * for a viewport and a count of pinned contexts.
 *
 * The grid law is the board-sizing law's cousin. The shell cannot see inside
 * a region, so a tile's floor is a fixed honest size — wide enough for a
 * column's cards, tall enough for a working glance — and the grid is the
 * most square-ish arrangement that keeps every tile at or above that floor.
 * More contexts than the floor allows do not shrink the tiles: the wall
 * grows past the viewport and scrolls, the way the Board's row always has.
 */

export type WorkspaceMode = "board" | "tabs" | "grid"

/**
 * The strip's order: contexts this person arranged first, newcomers after
 * in the board's own draw order — the same reading `applyCardOrder` gives a
 * region's cards. Ids that left the board drop out; a strip never names a
 * context that is not here.
 */
export const orderWorkspaceTabs = (
  visibleIds: readonly string[],
  rememberedOrder: readonly string[],
): readonly string[] => {
  const visible = new Set(visibleIds)
  const named = rememberedOrder.filter((id) => visible.has(id))
  const namedSet = new Set(named)
  return [...named, ...visibleIds.filter((id) => !namedSet.has(id))]
}

/**
 * The tab that stands active: the remembered one while it is still on the
 * strip, the strip's first otherwise. An empty strip has no active tab.
 */
export const resolveActiveTab = (
  tabIds: readonly string[],
  rememberedActive: string | null,
): string | null =>
  rememberedActive !== null && tabIds.includes(rememberedActive)
    ? rememberedActive
    : (tabIds[0] ?? null)

/** Ctrl+Tab's walk: one tab forward or back, wrapping at both ends. */
export const cycleActiveTab = (
  tabIds: readonly string[],
  current: string | null,
  delta: 1 | -1,
): string | null => {
  if (tabIds.length === 0) return null
  const index = current === null ? -1 : tabIds.indexOf(current)
  const next =
    (index < 0 ? 0 : index + delta + tabIds.length) % tabIds.length
  return tabIds[next] ?? null
}

/** The floor a tile never crosses: a column's honest working size. */
export const GRID_TILE_MIN_WIDTH = 480
export const GRID_TILE_MIN_HEIGHT = 360

/** The wall's bound: past 8×8 the grid stops growing cells and scrolls. */
export const GRID_MAX_COLS = 8
export const GRID_MAX_ROWS = 8

export type GridSize = {
  readonly cols: number
  readonly rows: number
  /** Rows outgrew the viewport's floor — the wall scrolls. */
  readonly scrolls: boolean
}

/**
 * The most square-ish cols×rows for `count` pinned contexts in a viewport
 * of `width`×`height`, every tile at or over the floor while one fits.
 * Square-ish loses a tie to the wider arrangement — screens are landscape,
 * and a row of tiles scans better than a tower. When no arrangement fits
 * the floor, the most square-ish one stands anyway and `scrolls` says the
 * wall runs past the viewport.
 */
export const gridSizeFor = (
  viewport: { readonly width: number; readonly height: number },
  count: number,
): GridSize => {
  if (count <= 1) return { cols: 1, rows: 1, scrolls: false }
  const maxCols = Math.min(
    GRID_MAX_COLS,
    Math.max(1, Math.floor(viewport.width / GRID_TILE_MIN_WIDTH)),
  )
  const maxRows = Math.min(
    GRID_MAX_ROWS,
    Math.max(1, Math.floor(viewport.height / GRID_TILE_MIN_HEIGHT)),
  )
  let best: { readonly cols: number; readonly rows: number } | null = null
  let bestFits = false
  let bestRatio = Number.POSITIVE_INFINITY
  for (let cols = 1; cols <= Math.min(count, maxCols); cols += 1) {
    const rows = Math.ceil(count / cols)
    const fits = rows <= maxRows
    const ratio = Math.max(cols, rows) / Math.min(cols, rows)
    const better =
      best === null ||
      (fits && !bestFits) ||
      (fits === bestFits &&
        (ratio < bestRatio || (ratio === bestRatio && rows < best.rows)))
    if (better) {
      best = { cols, rows }
      bestFits = fits
      bestRatio = ratio
    }
  }
  /* count > 1 guarantees the loop ran. */
  const size = best ?? { cols: 1, rows: count }
  return { ...size, scrolls: size.rows > maxRows }
}
