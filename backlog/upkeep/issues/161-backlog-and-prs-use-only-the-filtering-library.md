# UPK-161 — Filters part 2: Backlog and PRs use only the filtering library; their own filter code is deleted

ID: UPK-161
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-245 (report 135). R-238 part 1 put the kit filtering library and the daemon's filter store in alpha.171, but Backlog and PRs kept their old filter code as a fallback for builds without them. So the duplication Brian asked to remove ("the filter aspect of it should be unified, no duplication") was still there, and the no-duplication test covered only renderer and kit.

Backlog's filter is also the station's ticket scope: `store.ts` lists tickets with `io.filter()`, so the spec and start lanes act on whatever it selects, even with no page open. Station code can't read the daemon store (`filters.read` requires the user), so the scope has to stay durable on the station side.

## What

- PRs: `pr-command-center.ts`, the `PrFilters` button and summary, and `matchesPrFilters` are deleted. The page uses only kit's `usePageFilter`, `filterCommandCenter`, `matchFilter`, `FiltersButton` and `FilterReadout` through `pr-filter-adapter.ts`. The author and project chips move to `chips.tsx`.
- Backlog: its own facet toggling, filter rows, Save as default / Reset filters, `filterChipsOf` and the region's `FilterReadout` are deleted. The page's `/` command center keeps only tickets, verbs and page rows. The facet choices and words move into `filter-adapter.ts`.
- Backlog's scope: `backlog.filters.json` becomes the station's ticket scope (`ticketScopeFile`, version 2 `{scope}`). Its only writer is the view's `filters` dispatch, sent when the library store's filter changes. A version 1 file is reshaped in place, and its selection becomes the scope. The `saveFilters` and `resetFilters` actions and the draw's `saved` and `isDefault` fields are gone, because the library owns the saved default and Reset.
- `lib/search-fields.ts` is deleted, so text queries use kit's `searchText` and `searchTerms`.
- With no `stage.filters` (a harness, the phone), a page keeps its filter in an in-memory store for the mount (`usePageFilterStore`). This is not a filter fallback.
- `packages/kit/src/filters-owned.test.ts` now scans `examples/stations` as well: no filter matcher, facet toggling or filter command-center builder outside `kit/filters.ts` and a page's `*filter-adapter.ts`.

Tests: `packages/kit/src/filters-owned.test.ts`; `prs/pr-filters.test.ts` (the old matching cases through the adapter); `prs/filters.view.test.tsx` and `backlog/filters.view.test.tsx` (library only); `backlog/tend.station.test.ts` (the scope is written by `filters` and read by a reloaded station with no page open, a version 1 file is reshaped, and there are no save or reset actions); `backlog/command-center.test.ts`; `backlog/presentation.test.ts`; `tooling/verification/ui-audit/wave-two.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
