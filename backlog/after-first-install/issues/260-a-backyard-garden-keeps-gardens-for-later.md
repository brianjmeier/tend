ID: AFTER-260
Status: needs-info
Type: feature
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A Backyard garden keeps gardens for later, and any garden can be moved into another

**Why**: Brian, 3 Dec: "create a Backyard garden. A garden of things for later. Storage. Should be always at the bottom of the sidebar and its Gardener (is maybe a new role) that does not do anything. I only organizes whatever you put there. And you can \"throw\" other gardens (even nested ones) in the backyard and the Tendy there will pick them up, organize, dedup, check dependencies and keep everything in the correct shelf. When I want to pick something backup, they are out of there again. They can move to any garden. Of course we can take the oportunity to genralize and have the tool to move to another garden be generic." He ranked it: "first priority after upkeep".

**What**:

- A garden named Backyard, always the last entry of the sidebar.
- Its Gardener does no work of its own. It only organises what is put there: it picks up what arrives, sorts it onto shelves, folds duplicates, checks what depends on what, and keeps each thing on the right shelf.
- Any garden, nested ones too, can be thrown into the Backyard. Picking one back up takes it out again, into any garden.
- The move is one general tool of Tend's: a garden moves under another garden. The Backyard is one place it can go, not a special case of the tool. The page and an agent use the same tool.

**How**: Planned on 3 Dec (`backyard-PLAN.md` in the lead's side folder), not ruled yet. Tend gains two general things: the move that exists today for the person only (`tendies.adopt`, the "Grows in" choice of a row's menu) becomes one tool, `garden.move`, for the page and for an agent, with the reach `garden.end` and `garden.rename` have (one level down in your garden; the person moves any); and a role says where its garden stands in the sidebar, in order or last under Home, which also refuses moving such a garden. The Backyard's Gardener, its shelves (a named group on its board, a fact in its store, not a garden), its board with a "Take out" picker and the listener that tells it of a new arrival are a role and a toolkit in his folder. Five slices: the move as a tool; the role that stands last; the Backyard's role and toolkit; the facts for duplicates and dependencies (same repository and branch, a shared worktree, a pull request stacked on another stored garden's branch: what Tend can read, never a guess from names); a move to a garden on another machine, only if there is one Backyard for all machines. Earlier text of this line: Not settled. A planner reads how gardens, their nesting, the sidebar's order and roles work today and writes a plan with the open questions, each with options and a lean (`backyard-PLAN.md` in the lead's side folder). Known questions: whether the Backyard's Gardener is a role of Tend's or of his folder; what a shelf is; what happens to the Tendies, worktrees and open asks of a garden while it is stored; whether a stored garden's Automations stop.

**How it is proved**: To be written with the plan.

- 3 Dec, 10:01: filed on his word, and a planner started. It waits on the plan and on the rulings the plan asks for.
- 3 Dec, 10:09: the plan is written. Six product questions were put to him with a lean each: his folder or shipped (lean: his folder); one Backyard or one per machine (lean: one); whether stored work stops (lean: it calms by the Backyard's settings, nothing is ended); what "throw" is on the page (lean: the existing "Grows in" choice); whether the Backyard appears by itself (lean: he starts it once); whether an agent may move a garden without his yes (lean: yes, one level down in its garden, as for end and rename).
- 3 Dec, 12:14 (FD-R532): he saw "Grows in" in a garden's menu and said not to duplicate it but to unify, by subtracting before adding. Checked: it is the one move Tend has (`tendies.adopt`, the person's only). Slice 1 is rewritten to open that same act to a Tendy the way `garden.rename` reaches the roster, removing the person-only line and adding one tool. Cut from the plan: an answer listing which settings change, new words in `garden.explain`, the Backyard's own "Take out" press (taking a garden out is "Grows in"), a new name for the act on the wire. Slice 2 (a role that stands last) is read again the same way before it is built: first whether a fact a role already has can carry the order.
- 3 Dec, 13:30 (FD-R536): slice 1 is on main (9132aec1ff). `garden.move` is the "Grows in" act opened to a Tendy for a Tendy one level down in its garden. An independent review found two things, both fixed before it landed: the test garden accepted moves the daemon refuses, so the rule of where a Tendy may sit now lives once and the daemon, the test garden and the page's choices read it; and a moved Tendy is judged by Safety's setting in the garden it lands in, so a move by any hand but the person's is refused when it would take a Tendy from a garden where each call is reviewed to one that lets every call through. Slices 2 and 3 are not started.
