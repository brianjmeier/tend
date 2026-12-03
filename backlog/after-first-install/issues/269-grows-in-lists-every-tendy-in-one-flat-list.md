ID: AFTER-269
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# "Grows in" lists every Tendy on the machine in one flat list

**Why**: Brian, 3 Dec, with a picture of a garden's menu and its "Grows in" choice open, about forty rows running the height of the window: "yeah, that's bad ui, make it a ticket". The list holds every Tendy on the machine that the garden could sit under: gardens, their Builders, Reviewers and one-off Tendies alike, in no order he can read, with nothing to tell a garden from a Tendy that only builds one ticket. Finding the garden he means is reading the whole list. It is also the way a garden is thrown into a Backyard and taken out again (AFTER-260), so it will be used more.

**What**: Choosing where a garden grows is as easy as finding it in the sidebar. He sees the gardens as the sidebar shows them, nested and in the same order, can narrow them by typing, and the one it grows in now is marked. What is not offered is not shown, and nothing that can be chosen is hidden.

**How**: The choices are built flat in `movesOf` (`packages/view/src/fill.ts:206`): Home, then every Tendy `maySit` allows, by name alone. The menu draws them as one plain choice (`apps/app/src/descriptions/region-kinds/regions.tsx:349`). The sidebar's own tree already orders and nests the same Tendies (`gardenTreeOf` in the same file), and Jump already narrows gardens by typing: use what exists before drawing anything new. To decide, with pictures, before it is built: whether a Tendy with nothing under it is offered at all or only folded away (any Tendy may hold a garden today); and whether the choice stays a submenu or opens the kit's picker. The act behind it does not change (`tendies.adopt`), and an agent's `garden.move` takes a name, so only the page is touched.

**How it is proved**: A view test: a machine with three gardens, two of them nested, and five Tendies inside them gives the choices in the sidebar's order with their depth, the present one marked, and none the move would refuse. Pictures of the open choice at 1440 and at phone width, light and dark, with forty Tendies, looked at by a design reviewer before it lands.

- 3 Dec, 12:15: filed on his word.
