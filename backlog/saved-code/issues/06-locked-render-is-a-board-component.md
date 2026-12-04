ID: SC-06
Status: wontfix
Type: task
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# A locked render is a board component filled from station state, with no model per refresh

**Why**: The status board still needed a woken model turn every 15 minutes to pass fresh data to its stored renderer (about 7 KB a refresh). Once the layout is agreed, no model belongs in that loop (live-board contract; TP-11).

**What**: A kit's locked `render` file mounts as a board component. A station projection supplies `data`, and the renderer runs the same `(data) => html` function the session saved. The bytes are not rewritten, so what was proposed is what renders.

**How**: Depends on the live-board `view` shape and the kit view loader. The locked file is trusted code only after the press. It runs in the renderer as a scriptless page from a pure function. It never runs in the daemon before lock.

**Ref**: `backlog/tendy-companion/live-board-elements/spec.md` ("Three owners", "Immediate UI"); TP-07, TP-11

**Now**: Waits on TP-11. Build it as the second kit view, after the status board.

**Toward Tendy**: The locked components of Q7 and Q9. A sprout's tile on Tendy's board is its locked renders filled from state.

## Comments

- 4 Dec: station app retired; a render is a page on a Tendy's board in Gardens, and a board region filled live is BOARD-01.
