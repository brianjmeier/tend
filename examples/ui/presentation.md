# Authored application presentation

A station's `tend.view.tsx` may export a pure `present` function typed as
`StationPresenter` from `tend/kit`. It receives `{ draw, sessions, now }` and returns
`StationPresentation`. `now` is the shell's minute stamp (epoch ms) for any age it
prints. The renderer calls it again when those facts change.
It never reads workflow fields inside `draw` itself.

Optional fields:

- `navigation`: a section label and rows with stable IDs, titles, optional states,
  and explicit `{ session: id }` or `{ desk: key }` targets. These rows replace
  default session rows in the sidebar and command palette.
- `subtitle`: the station page's subtitle.
- `menu`: named action declarations, optionally with a boolean toggle or string
  choice. The renderer supplies optimistic control state and dispatches the
  action only when the person activates it.
- `relatedSessions`: explicit parent relationships and display facts. Wire
  `parentId` remains authoritative when present.
- `boardIntake`: maps a selected board shape to the input vocabulary understood
  by this station's intake. Declaring it is a promise the view keeps: the
  shell offers Delegate… on a shape whenever it is present, so the view needs a
  `RegionIntake` whose `onRequest` reads the prefill (`prompt`, and `link` as
  `{ session, board, shape }`) and an action whose schema admits that `link`
  and passes it to `tend.sessions.spawn`. Without a consumer, leave it out —
  the shell then withholds Delegate…, which is the honest unavailable state.

Existing view modules remain valid. Missing, unavailable, or throwing presenters
leave the generic session presentation available; a presentation failure does
not prevent the station view from rendering.

The neighboring `pull-request-presentation.ts`, `delegated-presentation.ts`, and
`planner-presentation.ts` are examples owned by station authors. A view opts in:

```tsx
export { presentPullRequests as present } from "@ui/pull-request-presentation"
```

Copy and adapt these with the view that owns the matching draw shape. Tend does
not infer an opt-in from an identifier, title, action name, or draw contents.
