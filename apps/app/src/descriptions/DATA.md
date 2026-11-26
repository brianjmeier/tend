# Live data in the kit

A description is literal: no live value is ever written into its text. A part
that shows live data **names** what it shows (`Plot("t-fern")`,
`Need("ask-cap")`) and its drawing reads the value.

## In `packages/kit`

A data part is only its name and its props (a `children` prop when it holds
parts), like any other part. The prop that names the thing is plain `words`: a Tendy's id, an ask's
id. Nothing there knows React or the daemon.

## Reading

`live.tsx` holds the one seam:

- `Live = { data, now, act }`: the `Data` the daemon's stream gives the page,
  the moment it is drawn at, and the app's `Acts`.
- `LiveData` provides it above the `Renderer`. The app builds it once in
  `garden-app.tsx` from what it already holds (`data`, `now`, `onAct`). The
  kit page builds it from `fixture()` in `packages/view/src/fake.ts`.
- `Reading` is how a drawing reads. Give it `find` (live → the thing, or
  `null`) and the words for `missing`; it draws its children with what it
  found. A name that finds nothing draws one plain line in those words, and no
  `LiveData` above draws a line saying nothing live reaches it. It never
  throws and never draws a value it did not find.

```tsx
export const DrawnNeed = drawn(Need, ({ props }) => (
  <Reading find={(live) => askIn(live, props.ask)} missing={`No question called "${props.ask}" waits on you.`}>
    {(ask, live) => <NeedLine ask={ask} live={live} />}
  </Reading>
))
```

A lookup two parts share is one function in `live.tsx` (`tendyIn`, `whoIn`,
`askIn`, `asksUnder`). Build on the view package's own helpers (`askViewOf`,
`faceOf`, `machineWords`, `ageOf`) rather than restating them.

## Acting

A press a person makes on live data calls `live.act` with the app's own `Act`
(`packages/view/src/index.ts`), the same one a board region sends:
`{ kind: "open", subject }` steps into a garden, `{ kind: "answer", ask,
replies }` answers. `garden-app.tsx` already turns each `Act` into its daemon
call, so a part adds no call of its own. Await it when the press shows that it
is sending: it rejects when the daemon refused, and the app has already shown
why.

A press that has no daemon call behind it today reports through the
description's own `@Do` and does nothing more.

## Testing

`drawnLive(text, fixture())` in `parts/seen-live.tsx` draws a description
(rooted in a Stack, like every description) with live data and gives back the view and what was pressed (`seen.acts` for
`Act`s, `seen.said` for `@Do`).
