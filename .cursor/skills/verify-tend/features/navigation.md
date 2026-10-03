# Navigation and search

The person moves between stations through the sidebar or Jump to search, keeps
pages in pane tabs, and can retrace the pane's history without changing daemon data.

## Sub-features

- `nav-sidebar`: a station row opens its page.
- `nav-search`: Jump to matches station names and opens a chosen destination.
- `nav-empty`: an unmatched query shows `No matches` without losing the page.
- `nav-history`: Back and Forward return through the pane's actual navigation.
- `nav-split`: Split right opens an independently navigable pane.

## How to get to it (user POV)

- Choose Verification receiver or Verification requester in the sidebar.
- Press ⌘K on macOS (Ctrl+K on other desktop platforms) to open Jump to.
- Use the pane's New tab control for the jump picker.
- Use Back, Forward, the tab itself or Split right in the pane header.

## Driving it with Playwright

Preconditions:

- Run the generated helper in `serve` mode and doctor its manifest.
- Open a fresh Playwright page at the printed URL, 1440×1000. The fixture
  stations have no sessions, so search assertions concern station titles only.
- Capture before/after actions and a trace as specified in the skill; `page`
  below is that owned page, not the daily app.

- **Sidebar.** Click
  `page.getByRole('button', {name: 'Verification receiver', exact: true})`.
  A selected tab includes Verification receiver, and its page heading is
  Verification receiver. Capture the page before further navigation.
- **Keyboard search.** Run `page.keyboard.press('ControlOrMeta+k')`. The
  dialog and combobox are named `Jump to`. Fill
  `page.getByRole('combobox', {name: 'Jump to', exact: true})` with
  `Verification requester`. Select its matching option, or press Enter with
  that match active. The dialog closes and the requester page is selected.
- **No match.** Reopen Jump to, fill `no-such-verification-station` and require
  `No matches`. Escape closes search and preserves the current page.
- **New tab entry.** Click the exact `New tab` button in the active pane. Drive
  its Jump to combobox with the same requester query and capture the resulting
  tab. Do not infer this entry worked from the keyboard path.
- **History.** With receiver then requester opened in one pane, click `Back`:
  receiver becomes active. Click `Forward`: requester becomes active again.
- **Split.** Click `Split right`. Scope subsequent `New tab`, Back and Forward
  locators to the intended pane's region; capture both panes and selected tabs.
- **No mutation.** Use the helper's `requests.list` call before and after these
  steps and compare the entire requests array. Navigation must not answer or
  forget any pending request.

## Gotchas

- An authored station can install its own command center. The generated
  stations do not; another station's palette may have a different title.
- Editable controls can own keyboard input. Focus the page before invoking a
  global shortcut; Escape inside a reason field first dismisses that field.
- Splitting introduces duplicate button names. Scope to a region before clicking.
- Browser workspace state is localStorage, while station/request state is the
  daemon's. A fresh context avoids inheriting a previous pane layout.
- This recipe is grounded in the shell's roles and labels; only station
  sidebar entry is exercised by the generated request proof. Search, history,
  split and New tab still need their own observed run.
