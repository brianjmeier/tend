# Station foundation: built views, locked source, bound parameters

Date: 2026-10-07
Status: direction agreed by Brian on 2026-10-07; new SDK verbs are presented
before they ship. Decision record:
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
│ Builder session      │   │ person sees │   │ station source pinned by     │
│ writes React freely  │──▶│ desktop and │──▶│ digest; view drawn from it   │
│ in a session-owned   │   │ phone       │   │                              │
│ station, drawn on    │   │ preview and │   │ station agent binds declared │
│ the station's board  │   │ approves    │   │ parameters to rules and      │
└──────────────────────┘   └─────────────┘   │ monitors                     │
            ▲                                └──────────────┬───────────────┘
            │                                               │ person or station agent
            └──────── replacement drafted ◀─────────────────┘ proposes a change
                      (Allow replace · Refuse)
```

1. **Build.** A Builder session holds a session-owned station
   (`hostOwned`, `apps/daemon/src/stations/station-hosting.ts:3073`). It
   writes the controller, the view module and the view's parameter manifest
   with no restriction beyond the SDK and kit. Its views appear on the
   station's board as `kind: "view"` shapes, so the person watches the UI take
   shape in place.
2. **Approve.** The person sees the view at desktop and phone width and presses
   Approve. Approval is the existing promotion: a confirm ask, then
   `stations.load` create with the digest the person saw.
3. **Live and locked.** The whole loaded source — controller, view and
   manifest — is the lock. `stations.load` stays user-only over the wire
   (`apps/daemon/src/transport/procedures.ts:446-448`); an agent reaches a
   replacement only through a station action whose landing waits on the
   person's Allow press, as Workers' replacement already does
   (`stations/workers/replacement/station-replacement.ts:153-196`).
4. **Everyday work.** The station's own agent may read the view's manifest and
   write bindings: which rule or monitor each declared parameter follows.
   A binding is data in station state, never source, so writing one changes no
   digest and reloads nothing.
5. **Change.** Either the person or the station agent may propose a change to
   any part of the source. The proposal is a drafted replacement in a
   session-owned copy; the person reviews the same desktop and phone previews,
   and Allow replace lands it with a change message in the station change log.
   Nobody lands a change without Allow.

## Foundation layers

| # | Layer | Owner | Done when |
| --- | --- | --- | --- |
| F1 | Design tokens | `packages/kit/src/design-system.css`, `tokens.ts` | The approved language is the only theme, light and dark; `design-system.test.ts` and `tokens.test.ts` hold every text and control pair at AA; current stations change look with no station edit |
| F2 | Kit catalogue | `packages/kit` | Every family on the 22 canvases maps to a kit export or is listed as station-authored; a machine-readable catalogue (name, props, one example, canvas link) ships with the kit for the Builder to read |
| F3 | View manifest and lock | SDK (`packages/tend`), daemon station hosting | A view module declares its parameters; the daemon validates the manifest at build; approve-to-load and Allow-to-replace are the only source writes |
| F4 | Monitors | SDK, one daemon owner | Workers' monitors run on the core primitive with no behaviour change; a second station (PRs) runs a monitor and redraws from it |
| F5 | Parameter bindings | SDK, daemon state, station rules | A station agent under its grant binds a declared parameter to a value, a rule or a monitor; an undeclared name or a wrong kind is refused; the station reads bindings live |
| F6 | Companion presence | kit, renderer shell | Marker at 32/24/16 px with a 44 px target and four poses; the Leaf Tray replaces the notice presentation with Open/Clear parity; sprite sheet approved by Brian |
| F7 | Proof | isolated state | A Builder builds one station view from nothing, the person approves at both widths, the station agent binds one parameter to a rule and one to a monitor, a kit change triggers the repair check, and a direct source write by the agent is refused |

**The program pauses after F2** (Brian, 2026-10-09): F1 and F2 ship slowly
while Tend stays in daily use, and F3 starts only after Brian has lived with
them. [F1 and F2 in detail](foundation-f1-f2.md), with dark mode and the
accessibility and quality audit.

Order: F1 and the F6 sprite production start together; F2, F3 and F4 next (F4
does not wait for F3); F5 after F3 and F4; F7 last. Station ports, and the
refresh of `examples/stations/brian` from the setup they need, follow F7.

### F1 — Tokens

The palette on the [foundations canvas](../backlog/tendy-companion/design-system-2026-10-07/screens/00-foundations.html):
warm paper and surface, ink, soft lavender control surface with dark plum
foreground, and a palette of station colours. Status keeps its own dots and
words; a station colour never encodes state or authority.

Station colours work like labels (Brian, 2026-10-09): people pick their own
stations, so no colour belongs to a station and none is hardcoded. Tend rotates
through its palette deterministically and stores each station's colour in
daemon state; see [F1-E](foundation-f1-f2.md#f1-e--station-colours-work-like-labels).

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

### F4 — Monitors

Workers' monitors (`lib/worker-monitors.ts`, `lib/monitor-runtime.ts`) are a
general idea living in one station: a named check that runs on a cadence,
keeps its last result and says when the result changed. Brian, 2026-10-07: the
concept extends past Workers — the PRs station could learn when to update its
UI through one — so Tend takes it over, as it took over board authoring
([ST-08](../backlog/stations/issues/08-board-authoring-is-tends.md)). The noun
stays `monitor`: it is the check Tend runs. What consumers do with one is
`subscribe` — a bound parameter or a session subscribes to a monitor.

```ts
defineStation({
  monitors: { prHeads: monitor.every("1m", async (io) => ({ status: "ok", summary, data })) },
})

tend.monitors.subscribe("prHeads")   // a session asks for mail on change
```

A monitor is owned by a station, has a name, a cadence or trigger, a
bounded run and a last result `{ status, summary, data }` with its time. Tend
runs it in one daemon owner under the one runtime
([runtime ownership](daemon-runtime-ownership.md)), bounds its time and
failures, and publishes each new result to:

- the owning station's controller, which may redraw or act;
- any parameter bound to it (F5);
- the session that asked for it, when one did, as mail on change — Workers'
  behaviour today.

Workers' per-Worker monitors become core monitors owned by Workers with the
Worker's session subscribed; their limits (five per Worker, 60 s, pause
after three failures) become Workers' declared limits, not core constants.
A PRs monitor over its GitHub facts is the second user that proves the shape.

### F5 — Bindings

A binding gives a parameter its value from somewhere other than its initial:
a fixed value, a rule's verdict, or a monitor's latest result; a binding to a
monitor subscribes the parameter to it.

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
The daemon validates every write against the manifest and checks that a named
monitor exists. Rule names resolve in station code: the station's rules
engine (tend#516) produces the value. Tend core never evaluates a rule.

### F6 — Companion presence

The approved marker grammar and Leaf Tray from
[the color and size study](../backlog/tendy-companion/notification-states/local-leaf/README.md):
32 px inherited companion, 24 px station instance, 16 px session tender, each
with a 44 px target; Quiet, Attentive, Working and Presenting poses chosen from
the session's own state, with the state word always shown. The tray takes over
the bottom-right notices with their exact source, Open and Clear meanings;
opening it sends nothing.

Sprites are generated from the approved study, cleaned into a body layer and a
tintable scarf layer per pose and size, and shown to Brian as one sheet before
they ship. The scarf takes the station's assigned colour.

### Kit changes under locked views

A kit release that changes a component triggers a repair check across every
installed station: Tend rebuilds each station's view against the new kit and
renders its board views in a headless pass. A station that builds and renders
cleanly stays as it is. A station that fails gets a repair: a Builder drafts
the fix in a session-owned copy and the person allows it like any other
replacement. Until then the station keeps running on its last good build and
says why its view is stale.

### F7 — Proof

In isolated state (owned temporary socket, stations and provider fixture; no
installed app, no `~/.config/tend/`):

1. A Builder session hosts a new station and draws one view on its board.
2. The view exports two parameters.
3. The person approves after seeing both widths; the station loads.
4. The station agent binds one parameter to a rule and the other to a
   monitor; view and controller see both values without a reload.
5. The station agent proposes a controller change; it lands only after Allow,
   and the change log records it. A direct source write by the agent is
   refused.
6. A kit component the view uses changes; the repair check flags the station
   and a Builder repair lands after Allow.

## What does not change

- Station code owns workflow. Builder and station agent are ordinary sessions
  distinguished only by their grants; neither is a session kind in core.
- Ordinary UI updates and actions make no model call. A locked view runs as
  plain React.
- `stations.load` and `stations.configure` stay user-only over the wire.
- Native stations are customized before they can be replaced, as today.

## Decisions, 2026-10-07

| Question | Brian's answer |
| --- | --- |
| What the lock covers | The whole station source, controller included |
| Who may propose source changes | Both the person and the station agent; every change lands only through Allow |
| Rules and monitors in the first slice | Both. Monitors become a Tend primitive, generalised beyond Workers |
| The name | `monitor` for the check Tend runs; `subscribe` for what parameters and sessions do with one (settled by debate, 2026-10-08) |
| Kit changes under a locked view | Trigger a repair that checks every installed station |

## Open question

**Where monitor code comes from.** Workers' monitors run a body an agent wrote
at runtime, in Tend's isolate (`tend.isolate.run`), reaching only its `api`
and with every `api.run` judged as the Worker's own shell call. Monitors
declared in locked station source are trusted the way the controller is.
The isolate's child now runs inside an OS boundary (`sandbox-exec` on macOS,
`bwrap` or `unshare` on Linux; `docs/architecture.md`). Should agent-written
monitors stay?
