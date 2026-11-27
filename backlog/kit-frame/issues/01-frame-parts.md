ID: FRAME-01
Status: done
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)

# Frame parts in the kit, shown on the kit page

**Why**: "The sidebar should be part of The Kit, not special … Same thing with the layout around the home board and the cmd k combobox, all part of the kit."

**What**: Generic `Shell`, `Sidebar`, `Bar`, each holding any part and saying so. Tend's own `Gardens` (the tree, folding), `Path` (where you are, Out), `Head`, `Tendy` (the bar's Tendy, its talk field and the talk overlay over a dimmed garden), `Jump` (⌘K), `Open` (a press to one of Tend's pages). Each has a sample on the kit page drawn on fixture data, and a frame sample that puts them together.

**How**: Parts in `packages/kit/src/parts/<name>/`, drawings in `apps/app/src/descriptions/parts/<name>/`. `Live` gains `here`. The talk overlay's inside is a seat the page fills. Tests: what the kit says about each part; the rendered part and the act it sends.

**Ref**: prototype `kit.js` (Shell, Sidebar, Head, Path, Tree, Tendy, Combobox), `shots/home-1440.png`, `shots/p2-talk.png`, `shots/palette-1440.png`.

## Comments
- 2026-11-27: Built in dcefc51020. Nine parts (generic Shell, Sidebar, Bar; Tend's own Gardens, Path, Head, Tendy, Jump, Open), each with a sample on the kit page and drawing tests. Jump opens the app's jump box (kept whole), not a new combobox. Left for slice 6: at 360 px the sidebar still stands open and squeezes the top bar.
