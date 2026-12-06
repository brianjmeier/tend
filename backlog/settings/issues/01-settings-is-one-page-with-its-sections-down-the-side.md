ID: SET-01
Status: in-review
Type: feature
Created: 2026-12-05
Project: settings
Spec: [Settings](../spec.md)

# Settings is one page, with its sections down the side and no tabs

**Why**: Brian, 5 Dec, ruling option C: one centralized Settings page, no tabs, sections down the side. "For settings in particular I dont want to keep the current screens, they suck" (27 Nov), and every setting that exists survives. Step 1 of [the flow](../prototype/settings-flow.html).

**What**: Settings opens as one page in a column, with a rail down the side naming seven sections in this order: Sign-ins (person icon), Secrets (key icon), Gardens, Machines, Phone, Look and keys, Updates. A press on the rail scrolls the page to that section. Every setting the tabs showed is on the page, once:

- Sign-ins: the accounts of every machine, with their sign-in panels.
- Secrets: the declared secrets, as today's secret rows, until SET-06 narrows them to kept ones.
- Gardens: Home's settings, with Programs, Fallbacks and "Stop a rested Tendy's program" among them, then Safety's reviewers, then the garden the page was opened for. The garden dropdown stays until SET-02.
- Machines: the health press, Move Home here, this machine and each linked machine, as today.
- Phone: each machine's phone. On a phone, only "This phone", as today.
- Look and keys: appearance, Home's Tendy over your other windows and its keys, the table of keys, and the press to the kit.
- Updates: as today, shown only where the app updates.

Settings reopens at the section it was left on.

**How**:

- In `apps/app/src/descriptions/parts/settings/settings-page.tsx`, replace the tab router: `TabKind`, `TAB_WORDS`, `TAB_OF`, `SECTION_OF`, `tabOf`, `sectionOf`, the tab state in `EverySetting` and the `TabsFace` in `SettingsFrame` go. `drawnOf`'s bodies become seven sections drawn one after another; the `HOMES_PROGRAMS` split and the "Programs and accounts" grouping go, as accounts move to Sign-ins and Home's programs to Gardens. Keep `OwnSettings` for the phone.
- The rail is a list of glyph presses with words, at the side when the page is wide and above it when narrow (container queries, as the kit README rules). Its press scrolls to the section's heading.
- `NamedSection` in `apps/app/src/descriptions/settings-port.tsx` becomes the seven section names; `programsOf` in `apps/app/src/garden-app.tsx` opens `gardens` for Home. `onShown` reports the section in view so the page reopens there (AFTER-16, restated).
- Add `person` and `key` to `ICONS` in `apps/app/src/kit/icons.tsx` (lucide `User` and `KeyRound`).
- `home-out.tsx` keeps drawing `SettingsFrame` and `MachinesSection` through `apps/app/src/descriptions/drawn.tsx`.
- Subtract: the tab helpers in `apps/app/src/settings/settings-page.test.tsx` (`TABS`, `MACHINES_TAB`, `tabNames`, `go`, `openSection`) become one `section(name)` helper that finds a section by its heading; the tab tests in `apps/app/src/shipped/settings.test.tsx` ("six tabs", "tab kept") are restated for sections.

**How it is proved**:

- The page draws the seven section headings in order and no tablist (`settings.test.tsx` in `shipped/`).
- Every row of `apps/app/src/settings/inventory.test.tsx` is read and set on the one page, with no press on a tab.
- Opening Settings from a garden's "Open settings" scrolls to Gardens with that garden shown; opening it again after leaving at Machines scrolls to Machines.
- A select writes `settings.change` and a secret goes to `settings.secret` and never shows in the page's text, as today.
- On a phone, only "This phone" is drawn (`apps/app/src/phone/phone-app.test.tsx`).
- Each test under 2 s. The design look at wide, narrow and phone, dark and light.

**Ref**: [FRAME-07](../../kit-frame/issues/07-settings-rebuilt.md) (superseded; its every-setting rule moves here), [settings-inventory.md](../../kit-frame/settings-inventory.md), [AFTER-16](../../after-first-install/issues/16-settings-reopens-on-the-tab-you-left.md).

## Comments

- 2026-12-06: built. `settings-page.tsx` draws one page: seven sections (Sign-ins, Secrets, Gardens, Machines, Phone, Look and keys, Updates only with an update port), each an `h2` region, and a rail of glyph presses named "Settings sections", beside the page at 720 px of room and wrapping above it when narrower (`@container/settings`). The tab router, `TAB_WORDS`, `TAB_OF`, `SECTION_OF`, `tabOf` and the `HOMES_PROGRAMS` split are gone; `TabsFace` is no longer used here. `NamedSection` is the seven names; `programsOf` and the settings act open `gardens` for Home and the garden's id for a garden. A rail press scrolls to the section; scrolling by hand reports the section whose heading reached the top (read through the `Scroll` port, so tests pass `fakeScroll`), and Settings reopens scrolled there. Gardens shows Home's settings (Programs, Fallbacks and Stop a rested Tendy's program among them), Safety's reviewers, then the dropdown and the garden picked, each listing in `[data-garden-settings]`; secrets are drawn only under Secrets, also left out of a garden's listing. Home's group of Tend's own settings is headed "Home", a garden's by its name. `person`, `key` and `phone` (lucide `Smartphone`, for the rail) join `ICONS`. `only` filters by the listed setting. Tests: `shipped/settings.test.tsx` (seven headings in order, no tablist, the rail scrolls, a garden's Open settings scrolls to Gardens with it shown, left at Machines reopens at Machines), `settings/inventory.test.tsx` (every row on the one page, no tab), `settings/settings-page.test.tsx` (`section(name)`, `showGarden`, `openGarden` replace `TABS`, `MACHINES_TAB`, `tabNames`, `go`, `openSection`; scrolled-by-hand reports), `phone/phone-app.test.tsx` (the Mac has the rail and no phone section). The look was taken on a scratch harness at 1280, 600 and 390 px, light and dark; the desktop's `min-width: 720px` on `html` means a narrow page only happens in a narrow pane.
