# Station foundation: built views, locked source, bound parameters

Date: 2026-10-07
Status: draft for Brian's review. Decision record:
[built views and bound parameters](adr/2026-10-07-built-views-and-bound-parameters.md).

## Why

The approved Tendy language ([design canvases](../backlog/tendy-companion/design-system-2026-10-07/README.md))
reshapes the whole product. Brian ruled on 2026-10-07 that the foundations come
before any station is ported: the design system, how station UI is made, and
who may change it. Stations move onto the foundation afterwards, one at a time.

Brian's direction, the same day:

> At setup, Tendy knows the available components, the DS, and all and builds a
> nice ui in place, in the board. No limits. Once the user approves it, is
> locked. Tendy can no longer change it without the user requesting it and
> approving it. This "Station Builder" Tendy is special. […] The other Tendy
> that will live everyday on that Station is only going to be able to hook up
> the parameters that view exposes to rules and monitors.

## The lifecycle of a station view

```text
 build (unlocked)            approve                 live (locked)
┌──────────────────────┐   ┌─────────────┐   ┌──────────────────────────────┐
│ Builder session       │   │ person sees  │   │ station source pinned by     │
│ writes React freely   │──▶│ desktop and  │──▶│ digest; view drawn from it   │
│ in a session-owned    │   │ phone preview│   │                              │
│ station, drawn on the │   │ and presses  │   │ station agent writes          │
│ station's board       │   │ Approve      │   │ parameter bindings only       │
└──────────────────────┘   └─────────────┘   └──────────────┬───────────────┘
            ▲                                                │ person asks for a change
            └──────────── Builder drafts a replacement ◀─────┘ (Allow replace · Refuse)
```

1. **Build.** A Builder session holds a session-owned station
   (`tend.stations.host`, `station-hosting.ts:3073`). It writes the controller,
   the view module and the view's parameter manifest with no restriction beyond
   the SDK and kit. Its views appear on the station's board as `kind: "view"`
   shapes, so the person watches the UI take shape in place.
2. **Approve.** The person sees the view at desktop and phone width and presses
   Approve. Approval is the existing promotion: a confirm ask, then
   `stations.load` create with the digest the person saw. Nothing else can
   create the station.
3. **Live and locked.** The loaded source is the lock. `stations.load` stays
   user-only over the wire (`transport/procedures.ts:446-448`); an agent reaches
   a replacement only through a station action whose landing waits on the
   person's Allow press, as Workers' replacement already does
   (`stations/workers/replacement/station-replacement.ts:153-196`).
4. **Everyday work.** The station's own agent may read the view's manifest and
   write bindings: which rule or monitor each declared parameter follows. A
   binding is data in station state, never source, so writing one changes no
   digest and reloads nothing.
5. **Change.** When the person asks for a different view, a Builder drafts a
   replacement in a session-owned copy, the person reviews the same desktop and
   phone previews, and Allow replace lands it with a change message in the
   station change log.

## Foundation layers

| # | Layer | Owner | Done when |
| --- | --- | --- | --- |
| F1 | Design tokens | `packages/kit/src/design-system.css`, `tokens.ts` | The approved language is the only theme, light and dark; `design-system.test.ts` and `tokens.test.ts` hold every text and control pair at AA; current stations change look with no station edit |
| F2 | Kit catalogue | `packages/kit` | Every family on the 22 canvases maps to a kit export or is listed as station-authored; a machine-readable catalogue (name, props, one example, canvas link) ships with the kit for the Builder to read |
| F3 | View manifest and lock | SDK (`packages/tend`), daemon station hosting | A view module declares its parameters; the daemon validates the manifest at build; approve-to-load and Allow-to-replace are the only source writes |
| F4 | Parameter bindings | SDK, daemon state, station rules | A station agent under its grant binds a declared parameter; an undeclared name or a wrong kind is refused; the station reads bindings live |
| F5 | Companion presence | kit, renderer shell | Marker at 32/24/16 px with a 44 px target and four poses; the Leaf Tray replaces the notice presentation with Open/Clear parity; sprite sheet approved by Brian |
| F6 | Proof | isolated state | A Builder builds one station view on a board from nothing, the person approves at both widths, the station agent binds one parameter to a rule, and a source write by that agent is refused |

Order: F1 and the F5 sprite production start together; F2 and F3 next; F4
after F3; F6 last. Station ports, and the refresh of `examples/stations/brian`
from the setup they need, follow F6.

### F1 — Tokens

The palette on the [foundations canvas](../backlog/tendy-companion/design-system-2026-10-07/screens/00-foundations.html):
warm paper and surface, ink, soft lavender control surface with dark plum
foreground, and four accents — sage, lavender, ochre, rose. Status keeps its
own dots and words; an accent never encodes state or authority.

Core owns an accent *palette*, never an assignment. A station declares its
accent in `defineStation` (`accent: "sage"`); Today being sage is Brian's
station choice, not a Tend rule. A station that declares none renders neutral.

The board palette (`packages/boards/src/board-palette.ts`) keeps its own
contrast and ΔE rules and is retuned against the new paper, not merged into the
UI accents.

### F2 — The catalogue the Builder knows

The Builder's freedom is only as good as what it knows. The kit already exports
the controls, rows, plates, menus, conversation pieces and settings forms the
canvases draw; F2 restyles them to F1 and fills the gaps the canvases show
(context cue, marker, Leaf Tray, density variants). The catalogue is generated
from the kit's exports and the specimen manifest, so it cannot drift from the
code: one entry per family with its props, an example and the canvas it came
from. The Builder's brief points at the catalogue and the design-system doc;
no prompt restates them.

### F3 — The manifest

A view module that is drawn on a board exports `parameters` beside
`boardViews`:

```ts
export const parameters = {
  staleAfter: parameter.duration({ label: "Stale after", initial: "2h" }),
  showDrafts: parameter.switch({ label: "Show drafts", initial: false }),
  lane: parameter.choice({ label: "Lane", of: ["fix", "review"], initial: "fix" }),
} satisfies Parameters
```

Kinds start with `switch`, `choice`, `number`, `duration` and `text`; each
carries a label and an initial value, and the daemon refuses a manifest that
omits either. The view reads current values through `useParameters()`; the
controller reads them as `tend.parameters`. Parameters are what the view
exposes; settings (`setting.*`) remain the person's configuration of the
station and stay in its source.

### F4 — Bindings

A binding gives a parameter its value from somewhere other than its initial:
a fixed value, a rule's verdict, or a monitor's latest result.

```ts
type Binding =
  | { kind: "value"; value: ParameterValue }
  | { kind: "rule"; rule: string }
  | { kind: "monitor"; monitor: string }
```

Bindings live in daemon station state beside the station, not in its source
tree. The station agent writes them through one generic grantable operation,
`parameters.<station>.bind`; the person writes them from the view's parameter
sheet through the same route ([one action seam](adr/2026-10-01-one-action-seam.md)).
The daemon validates every write against the manifest. Rule and monitor names
resolve in station code: Tend stores the name and hands it to the station, and
the station's rules engine (tend#516) or monitor runtime produces the value.
Tend core never evaluates a rule.

### F5 — Companion presence

The approved marker grammar and Leaf Tray from
[the color and size study](../backlog/tendy-companion/notification-states/local-leaf/README.md):
32 px inherited companion, 24 px station instance, 16 px session tender, each
with a 44 px target; Quiet, Attentive, Working and Presenting poses chosen from
the session's own state, with the state word always shown. The tray takes over
the bottom-right notices with their exact source, Open and Clear meanings;
opening it sends nothing.

Sprites are generated from the approved study, cleaned into a body layer and a
tintable scarf layer per pose and size, and shown to Brian as one sheet before
they ship. The scarf takes the station's declared accent.

### F6 — Proof

In isolated state (owned temporary socket, stations and provider fixture; no
installed app, no `~/.config/tend/`):

1. A Builder session hosts a new station and draws one view on its board.
2. The view exports two parameters.
3. The person approves after seeing both widths; the station loads.
4. The station agent binds one parameter to a rule; the view and controller see
   the bound value without a reload.
5. The station agent tries to replace the view source and is refused; the
   Builder drafts a replacement, the person presses Allow, and the change log
   records it.

## What does not change

- Station code owns workflow. Builder and station agent are ordinary sessions
  distinguished only by their grants; neither is a session kind in core.
- Ordinary UI updates and actions make no model call. A locked view runs as
  plain React.
- `stations.load` and `stations.configure` stay user-only over the wire.
- Native stations are customized before they can be replaced, as today.

## Open questions for Brian

1. **Scope of the lock.** The design locks the whole station source, controller
   included. Locking only the view module would let a station agent change
   behaviour under an approved face.
2. **Who builds the controller.** The Builder writes controller and view
   together at setup. Should a station agent ever propose controller changes
   through the same Allow, or is every source change a Builder session?
3. **Monitors.** Monitors are Workers' authored code today
   (`lib/worker-monitors.ts`), run per Worker. Binding a parameter to a monitor
   needs a station-level monitor owner. Is that in F4, or do F4 bindings start
   with values and rules only?
4. **Kit upgrades under a locked view.** When F2 changes a component a locked
   view uses, the view either keeps an older kit or needs re-approval. The draft
   proposes re-approval through a Builder repair with Allow.
