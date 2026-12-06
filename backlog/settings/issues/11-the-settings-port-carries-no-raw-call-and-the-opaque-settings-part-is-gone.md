ID: SET-11
Status: in-review
Type: task
Created: 2026-12-06
Project: settings
Blocked by: SET-04
Spec: [Settings](../spec.md)

# The settings port carries no raw call, and the one opaque Settings part is gone

**Why**: Brian, 5 Dec: every part of the page becomes a kit component on the OpenUI renderer. After [SET-04](04-the-settings-page-is-a-description-of-section-parts.md) the sections still reach the daemon through the port's raw `call`, and the old opaque `Settings` part with its hand-written page is still there. A board gets the same port in SET-05, so it should carry only what the sections use.

**What**: Nothing a person sees changes. The settings port carries the host's capabilities and the call adapters the sections use, and no raw `call`. `Settings(title)` and its drawing are gone, and the tests that rendered `<SettingsPage …/>` with 20 props draw the shipped description instead.

**How**:

- The settings port (`apps/app/src/descriptions/settings-port.tsx`) loses its raw `call`. It carries the host's capabilities it has today (appearance, updates, overlay, `opensOn`, `onShown`), the reader of SET-03, and `sections`: per-machine makers of the adapters the sections already use (`accountCalls`, `phoneCalls`, `mcpProxyCalls`, `yourFolderOn`, `machineSignInCalls`, `foldersOnMachine`).
- `sectionCallsOf(call)` in `settings-port.tsx` builds `sections`. A file under `descriptions/` may import a part's module and `apps/app/src/settings/`, so the construction stays there; `garden-app.tsx` calls `sectionCallsOf(client.call)` through `apps/app/src/descriptions/description.tsx` and imports nothing new from `apps/app/src/settings/` or a part's folder, so `tooling/render-carried.json` gains no entry.
- `apps/app/src/home-out.tsx` draws `MachinesSection()` in a description instead of importing `SettingsFrame` and `MachinesSection`; drop that re-export from `drawn.tsx`.
- Delete `Settings` from `OWN_PARTS` and its folder `packages/kit/src/parts/settings/`; restate `packages/kit/src/merge.test.ts`'s case for a Tend-only part with `Reports`. Delete `apps/app/src/descriptions/parts/settings/settings.tsx` and the leftovers of `settings-page.tsx`.
- Tests: the component tests that render `<SettingsPage …/>` (`apps/app/src/settings/inventory.test.tsx`, `mcp-proxy.test.tsx`, `your-folder.test.tsx`, `plugins.test.tsx`, `programs.test.tsx`, `starting.test.tsx`, `carrying.test.tsx`, `declared.test.tsx`, `apps/app/src/kit/folder-picker.test.tsx`) draw the shipped settings text through SET-04's `drawnShippedCalling` against their fake daemon; each moves beside the part that now holds what it tests.

**How it is proved**:

- `bun run check-deps` passes with `tooling/render-carried.json` unchanged: nothing outside `descriptions/` imports a part drawing, and `garden-app.tsx` imports nothing from `apps/app/src/settings/` beyond `appearance.ts`.
- `grep` finds no `call` field on `SettingsPort`.
- A garden description naming `Settings(...)` is refused as an unknown part.
- Every row of `inventory.test.tsx` is read and set through `drawnShippedCalling`.
- Each test under 2 s.

**Ref**: [RENDER-05](../../render-layer/issues/05-shipped-screens.md) (its Settings half), `tooling/check-boundaries.ts` (the host and drawings rules).

## Comments

- 2026-12-06: built. The settings port has no `call`: it carries `sections`, the per-machine adapters `sectionCallsOf(call)` in `settings-port.tsx` builds, and every section takes only the calls it uses (`linksOf`, `daemonCallsOf`, `homeMovesOf`, `hostingOf`, `secretKept`, `settingsHere`/`settingsOn`, `accounts`, `phone`, `mcpProxy`, `yourFolder`, `machineSignIn`, `folders`). garden-app reaches `sectionCallsOf` through `description.tsx`, so `render-carried.json` is unchanged. The `Settings` part is gone from `OWN_PARTS`, its kit folder, `parts/settings/settings.tsx` and `settings-page.tsx` are deleted, and `Settings(...)` is now refused as an unknown part (merge.test, surface.test). The screen shown when Home is out draws `MACHINE_SETTINGS` (`MachinesSection()`) through a Surface in garden-app; drawn.tsx re-exports nothing. The SettingsPage, inventory, programs, starting, carrying, declared, folder-picker, your-folder, mcp-proxy and plugins suites draw the shipped text through `drawnShippedCalling` and sit beside their parts. Open: the out screen's Surface stands on a placeholder Tendy id `t-home-out`, since no garden is there; and that screen now shows the section's "Machines" heading under the page title.
- 2026-12-06: review fixes. The out screen draws `MACHINE_SETTINGS` as `SettingsPage([machines])`: a page of one section draws the page's frame and title with no rail and needs no Home, so home-out.tsx copies none of the frame. Shell and the out screen build a shipped surface's ports through one `windowFactsOf` and `shippedPortsOf`; the out screen's notices land on its own refusal line, and its view says a page is in view, not a garden. Lean taken, for Brian to overturn: the out screen keeps the "Machines" section heading under "Settings", since a section draws its heading wherever it is drawn; garden-app's test pins it. Still open: `Moment.here` has no "no garden" case, so the out screen keeps the stand-in id; making it nullable puts a no-garden branch into about 20 garden-only parts.
