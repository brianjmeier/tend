# BD-53 rendered text contrast repair

This is a fresh local Chromium run from `codex/bd53-dark-contrast`, with the
Mermaid 12.0.0 dependency already pinned by #346. The harness uses the phone
page's CSP. `desktop` is 1440×1000; `ipad` is a 1024×1366 Chromium touch
viewport, not a physical Safari device. Every image shows the actual board
canvas after the diagram reached `drawn`.

| Diagram | Desktop light / dark | iPad light / dark |
| --- | --- | --- |
| Event Modeling | [light](26-eventmodeling-desktop-light.png) · [dark](26-eventmodeling-desktop-dark.png) | [light](26-eventmodeling-ipad-light.png) · [dark](26-eventmodeling-ipad-dark.png) |
| Kanban | [light](23-kanban-desktop-light.png) · [dark](23-kanban-desktop-dark.png) | [light](23-kanban-ipad-light.png) · [dark](23-kanban-ipad-dark.png) |
| Venn | [light](28-venn-desktop-light.png) · [dark](28-venn-desktop-dark.png) | [light](28-venn-ipad-light.png) · [dark](28-venn-ipad-dark.png) |
| Sankey assessment | [dark](19-sankey-desktop-dark.png) | [dark](19-sankey-ipad-dark.png) |

The new `mermaid-types.gate.ts` cases measure actual text paint against the SVG
fill beneath named labels. On #346 before the repair, Event Modeling's dark
lane title was 1.07:1, Kanban's dark task text 1.37:1, and Venn's dark set
label 2.35:1. Kanban and Venn also failed in light. All 8 real-render cases
now pass AA (at least 4.5:1), and the complete 106-case Mermaid gate passes.
The renderer changes only text whose contrast fails; no diagram-type branch or
new package was added. The screenshots show Event Modeling's hardcoded white
lanes with dark words, Kanban's amber card with dark words, and readable Venn
set labels in both appearances.

Sankey still takes its node and link hues from d3's Tableau scale rather than
the board tokens. Its tested labels read on the paper in both appearances, but
the 640×400 fixture is dense and some words overlap. This repair does not
claim a token-based Sankey palette or solve that layout. It also does not
address #346's daemon-size criterion or the real-adapter try-it.
