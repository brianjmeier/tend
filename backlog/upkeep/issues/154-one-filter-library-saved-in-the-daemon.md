# UPK-154 — One filter library, in ⌘K and the Filters button, saved by the daemon per page

ID: UPK-154
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-238. Questions, Backlog and PRs each grew their own filters: Questions had `questions-command-center.ts` and `filterAsks`, and Backlog and PRs kept facet toggles and matchers in station code. They looked and behaved differently, ⌘K did not show a page's filters, and nothing kept a choice once the page was left: Questions forgot it on unmount, and Backlog kept it in its own `backlog.filters.json`. Workers had no filters at all.

## What

Part 1 (this change, install-size):

- `packages/kit/src/filters.ts` is the one library, exported to station views through `tend/kit` (`station-view-surface.ts`):
  - the `Filter` model (OR'd clauses of facet → values, text, declared options);
  - `matchFilter`;
  - `filterCommandCenter`, with Filters / "or" clauses, facet submodes, Clear, Save as default and Reset.
  - `filters-view.tsx` adds `usePageFilter`, `FiltersButton` and `FilterReadout`.
  - Adapters supply facets, choices, a word for each value, and either an item matcher or a query.
- The daemon keeps one filter per page in `page-filters.json` under its state directory (`apps/daemon/src/state/page-filters.ts`), stored as `{current, saved}`.
  - It is read and written through the user-only `filters.read` / `filters.write` procedures.
  - The client port is `pageFilters`. A station's store is prefixed `stationId/`.
  - An unreadable file is left as it is, and every call refuses with the reason.
- Questions runs fully on the library and the store (page `questions`). Same-named sessions are told apart by machine, and sort and group are options.
- ⌘K on a page that registers a mode shows the page's sections above the usual palette sections. The Filters button opens the same mode.
- Workers filters by who started it, state, machine and text.
- Backlog, PRs and Workers detect `stage.filters` and the kit library (`examples/stations/brian/lib/filter-kit.ts`):
  - When present, they use the store, register ⌘K and show the button and readout.
  - When absent, they keep today's code.
  - Backlog's first read imports the filter its file holds, once.

Part 2 (follow-up): delete the station fallbacks once every Tend has the library.

Tests:
- `packages/kit/src/filters.test.ts` (matcher table, modes);
- `apps/daemon/src/transport/procedures.test.ts` ("page filters kept by the daemon");
- `packages/renderer/src/shell/QuestionsPage.test.tsx` (⌘K/button parity, twin sessions, options);
- `Shell.command-center.test.tsx`;
- `backlog|prs|workers/filters.view.test.tsx` (library present and absent);
- `packages/kit/src/filters-owned.test.ts` (no second copy in renderer or kit).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
