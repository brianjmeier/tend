# Backlog wave 02 — applied after root baseline captures

Findings: VIA-23 filters versus workflow controls, VIA-24 facet return, VIA-26 Markdown descriptions. Root authorized APPLY after all matching baseline captures; production source is now changed. Root owns baseline/after captures and isolated fixture refresh. VIA-07 count semantics are deferred rather than guessed within this slice.

Prepared patch: `wave-02-backlog.patch`, against the already applied wave-01 source. Scope includes Backlog command-center.ts, region.tsx entry wiring, desk.tsx, and the approved additive padded option in shared MarkdownPreview. Tests may change before captures because they do not affect rendered source.

Decisions:

- Filters and the existing search-catalog Filters destination open a filters-only authored mode. It contains facets and saved-filter controls. It cannot list lane switches, ticket actions, refresh, or navigation into a ticket. General Backlog commands remain available through the existing `/` gesture and retain their existing behavior. Core sees ordinary opaque modes.
- Every nested facet shows Back to filters independently of the query. It returns without applying a selection and restores the parent query through existing mode.query. Selection still applies immediately; the Back subtitle says so. The current selection and Any lead nested choices. No new generic focus/history contract is introduced; root can verify existing focus reset behavior separately.
- Ticket bodies use the existing safe MarkdownPreview parser. New optional padded=false removes its file-view inset; existing callers remain padded. The authored section and prose are shrinkable, long words wrap, and code/table horizontal overflow stays local. Original ticket body is unchanged. Raw HTML and image syntax remain text; no renderer/parser dependency is added.

RED: `/opt/homebrew/bin/bun test examples/stations/brian/stations/backlog/command-center.test.ts examples/stations/brian/stations/backlog/tend.view.test.tsx examples/stations/brian/stations/backlog/desk.test.tsx` yielded **66 pass / 6 expected failures**, 259 assertions across 72 tests. Failures cover filter scope, persistent facet Back/query return, selected/Any ordering, Markdown reading structure, and both filter entry points. Existing general commands, filter dispatch composition, empty descriptions, and no-unsafe-render assertions pass. Log: `/private/tmp/tend-wave02-red.log`.

Capture targets for root:

1. Backlog toolbar `button[aria-label="Filters"]`, opening dialog with two OR clauses, saved defaults, and current lane states. Before includes lane controls; after is filter-scoped. No live switches activated.
2. From Filters open Project for clause 1. Capture initial long list (selected late project plus Any), then enter a no-match query. After retains a visible button/option named Back to filters. Activate Back; parent query is restored and no filters or automation actions dispatched.
3. General commands via `/` over `[data-ticket-row]`: verify lane command entries remain present, without activating them.
4. Ticket `[data-ticket-body]` using synthetic heading, list, code, safe link, HTML-looking text, image syntax and long URL at desktop and phone. After contains `[data-markdown-preview]`, semantic heading/list and no script/image element; its left edge aligns to Ticket heading without file-pane padding. Source body must remain byte-for-byte unchanged.

After APPLY run the same targeted tests; root handles browser evidence and broader shared-kit/build gates. No commits or private fixture sync by this agent.


After APPLY, targeted tests exposed an existing shared MarkdownPreview defect: the GFM parser emits bare URLs as URL nodes, previously suppressed as syntax markers. Rendering ticket Markdown would lose these visible addresses. The approved renderer scope now preserves standalone URLs through the existing safe-href rule, while Link/Image destination URL nodes remain suppressed. A direct kit regression verifies a long bare address, explicit label-only link, and no remote image mounting. This changes no parser or dependencies.

GREEN: `/opt/homebrew/bin/bun test examples/stations/brian/stations/backlog/command-center.test.ts examples/stations/brian/stations/backlog/tend.view.test.tsx examples/stations/brian/stations/backlog/desk.test.tsx packages/kit/src/markdown-preview.test.tsx` reports **73 pass / 0 fail**, 284 assertions across 4 files. Log: `/private/tmp/tend-wave02-green.log`. Scoped diff whitespace check passes. Original body bytes are asserted unchanged. General command tests remain passing. Root refreshes the isolated station SDK and host graph before after captures.

Independent prepared-patch review found no blocker. Remaining explicit limits: cycle date formatting is not changed (VIA-24 partial); Back is the first focusable result in nested modes by design; root must inspect actual return focus, padding, local overflow and relative link handling. No app/core link policy is changed.

Actual-diff review caught stripped whitespace after a newly rendered bare URL. URL is now excluded from inline syntax-marker whitespace removal; the kit regression includes ordinary words following the URL and asserts their exact spacing. The same 73-test suite is green after this correction.

ES2022 integration correction: nested facet ordering now uses sort on the fresh array returned by valueRows (its filter/map allocate a new array), preserving the same stable comparator/order without mutating authored choices or changing the TypeScript lib target. Combined Backlog/Day/WorkerDesk verification passes 349 tests; integration-compat-green.log records 1,896 assertions.
