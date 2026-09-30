# Search supplied by station views

The shell owns Cmd K, keyboard selection, matching, and previews. A view's
`present(ctx)` supplies data through `search`, independently of `navigation`.
This lets a station keep a short sidebar while making its full inventory
searchable. No draw fields or workflow-specific identifiers are read by core.

```ts
import type { StationPresenter } from "tend/kit"

export const present: StationPresenter<MyDraw> = ({ draw }) => ({
  navigation: { label: "Pinned", rows: pinnedRows(draw) },
  search: [{
    label: "Documents",
    rows: draw.documents.map(document => ({
      id: document.id,
      title: document.title,
      subtitle: document.owner,
      keywords: [document.owner, "documents"],
      target: { desk: document.id },
      preview: { fields: [{ label: "Owner", value: document.owner }] },
    })),
  }],
})
```

IDs must be unique across a station's search sections. Targets use either
`{ desk: string }` or `{ session: string }`. A catalog can include ordinary
destinations such as a filtered list; the station's `Desk` interprets its key.
Opening a result never dispatches a station action implicitly.

Search is local and synchronous over the current presentation. It folds case,
accents, and `@`/`#` prefixes, requires every term to match a declared field,
and ranks title matches ahead of metadata matches. Each section shows up to
12 results; stations can supply a separate “show all” destination. Preview
summaries and fields are display-only, so mentioning a reviewer in a preview
does not imply author ownership in search.

Omitting `search` preserves navigation/session search for existing views.
Returning `search: []` opts out of those fallback results. Catalogs are
validated with the rest of the presentation; malformed catalogs use the
existing presentation fallback. Titles and state for search-only desks are
also available to the shell's tabs.

The PR example supplies its whole board, author/status filter destinations,
and preview facts. Its exact author filtering, status vocabulary, filter keys,
and list rendering remain authored station code.

## Station-owned command-center modes

A view can open the same command center through `stage.openCommandCenter(mode)`.
The optional renderer-local port accepts a `CommandCenterMode` from `tend/kit`:

```ts
const dispose = stage.openCommandCenter?.({
  title: "Document tools",
  placeholder: "Find a document action…",
  search: query => [{
    label: "Documents",
    rows: matchingDocuments(query).map(document => ({
      id: document.id,
      title: document.title,
      onSelect: () => stage.open(document.id),
    })),
  }],
})
// Retain dispose and call it when this view unmounts.
```

`search(query)` is synchronous and pure; it owns matching, section ordering,
and result limits. Rows can supply an icon, subtitle, preview, disabled state,
and a `checked` mark independent of the keyboard cursor. `onSelect()` returns
nothing to close, or another mode to continue editing or drill into a choice.
A replacement mode uses its optional `query`, defaulting to an empty field.
The disposer only closes the opening it belongs to, never a newer one.

The shell owns focus, keyboard navigation, rendering, and opening lifetime.
Mode callbacks own domain state and actions. Nothing in core interprets author,
status, filter, document, or PR semantics. Modes are ephemeral renderer-local
closures; they add no daemon action, SDK verb, or persisted wire field. Global
Cmd K continues to use the presentation catalogs. A station CTA can open its
own mode without changing that global behavior.
