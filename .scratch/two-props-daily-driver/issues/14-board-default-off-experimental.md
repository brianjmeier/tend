# 14 — The board defaults off and calls itself experimental

Type: task
Status: resolved

## Question

Flip prop 2's resting position (Brian, 2026-08-01, during the 0.1.2 smoke
round): "make the board disabled by default and the flag in settings mention
is 'experimental'". The board becomes opt-in — a fresh install shows no board
surfaces until the person turns them on — and the place they turn it on says
it is experimental.

## Spec

- **Default flips.** `boardEnabled` absent now means **false** everywhere the
  key is read: `src-tauri/src/settings.rs` (serde default +
  `skip_serializing_if` now skips the *false* default and serializes `true`),
  the renderer's `decodeNativeSettings` (`ui/src/client.ts`,
  `tauri-client.ts`), and the pi extension's tolerant `settings.json` read
  that gates `board_update`/`board_look` registration. One default, stated
  once per layer, all agreeing on false.
- **The flag surfaces in the Settings dialog** — ticket 08 kept it file-only;
  Brian's instruction supersedes that. A toggle in the existing settings form,
  labeled so the word **experimental** is what the person reads (exact copy:
  propose it, report verbatim for veto). `readSettingsForm` (`ui/src/App.tsx`)
  stops carrying the value invisibly and reads it from the control — the
  carry-through bug class ticket 08 guarded against now has a real field
  instead.
- **No migration coddling** (standing rule): a settings.json with no key goes
  dark on the next build. Brian opts back in through the new toggle if he
  wants the board; nothing rewrites his file for him.
- **Docs that state the old default** (ticket 08's answer, HANDOFF, anything
  saying "absent → true") get corrected in place.
- Rust is touched: full gates — `bun test`, `bun run check-types`,
  `bun run build:sidecar && bun run build`, `cargo test` from `src-tauri/`
  (110 today; judge by 0 fail).

## Tests

Settings serde: absent key decodes false, `true` round-trips, `false`/absent
serializes without the key · decodeNativeSettings default-false ·
settings-form: toggling writes the key, autosave carries it, the dialog shows
the experimental label · pi extension: no board tools registered when the key
is absent · existing 08 gate tests updated to the new default rather than
duplicated.

## Answer

Shipped in `f858f0b0`. The board rests off at every layer that reads the key,
and the only place that says the board exists while it is off is a checkbox in
Settings labelled **Shared board (experimental)**.

**Rust.** `board_enabled_default()` is gone — `#[serde(default)]` on a bool
already answers false — and `board_is_enabled` became `board_is_disabled`, so
`skip_serializing_if` now omits the *false* default and writes the key only for
someone who turned the board on. `TendSettings::defaults()` sets `false`, and
the four struct-literal fixtures cargo names (settings.rs ×2, `daemon.rs`,
`lib.rs`) carry the new default; `lib.rs`'s bootstrap test needed it, since its
expected document asserts the key is absent.

**Renderer.** `decodeNativeSettings` stops passing the key through optionally
and resolves the default at the decode boundary — `boardEnabled:
value.boardEnabled === true` — so nothing downstream can read an ambiguous
value; `boardEnabledIn` in `App.tsx` is now `settings?.boardEnabled === true`,
which answers the different question of a shell with no settings loaded at all.
The gate chokepoint from 08 is untouched: everything still collapses from the
board artifact being dropped out of what a session has written.

**The control.** A checkbox named `boardEnabled` at the foot of the settings
form (`grid-column: 1 / -1`, under the paths and the homes list), ticked from
`boardEnabledIn(settingsDraft)`, committing on change like every other control
in that autosaving form. `readSettingsForm` stops carrying the draft's value
and reads `fields.get("boardEnabled") !== null` — the carry-through 08 guarded
against is now a real field, and consulting the draft here would save the value
the toggle just left.

**Pi extension.** `defaultBoardRuntime` reads the same file and answers
`value.boardEnabled === true`; any failure to read now answers **false** too —
an unreadable settings file must not hand an agent an experimental surface
nobody asked for. That flipped error path is the one judgment call in the
ticket.

**No migration.** Nothing writes anyone's `settings.json`. A file with no key
goes dark on the next build, and Brian ticks the box if he wants the board.

**Tests (+2 net, 900 bun / 110 cargo).** cargo: the four board tests renamed and
inverted (absent → disabled; an *enabled* board round-trips with the key;
defaults still omit it; the `SettingsStore` file round trip proves both halves
the other way round). bun: `decodeNativeSettings` absent → `false`, and five
settings-shape expectations in `tauri-client.test.ts` now carry the definite
key; the 08 autosave test became "turns the board on from the dialog and
carries it through the next autosave" (unticked on open, tick → save with
`boardEnabled: true`, an unrelated appearance autosave keeps it on) plus a new
one proving a `true` file opens the dialog ticked; the board-chip fixture and
the live-socket canvas test now say the board is on, because an ordinary
settings file no longer has one; the dialog's input count went 3 → 4.

**Gates.** `bun test` 900 pass / 0 fail · `bun run check-types` clean on all
three projects · `bun run build:sidecar && bun run build` clean · `cargo test`
110 pass / 0 fail.

Owed live (next install round): a fresh build shows no board surfaces at all
until the new toggle is ticked — the 08 glance-check inverts, so the smoke is
now "board quiet by default, toggle brings it back".
