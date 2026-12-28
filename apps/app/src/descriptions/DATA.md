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

- `Live = { data, now, here, inView, act }`: the `Data` the daemon's stream
  gives the page, the moment it is drawn at, where it is drawn, and
  `presses.send`. A caller hands in only the `Moment` (`data`, `now`, `here`,
  `inView`); `Surface` adds `act` from the presses.
- `LiveData` provides it above the `Renderer`. The app builds it once in
  `garden-app.tsx` from what it already holds (`data`, `now`, `onAct`). The
  kit page builds it from `fixture()` in `packages/view/src/fake.ts`.
- `Reading` is how a drawing reads. Give it `find` (live → the thing, or
  `null`) and, for `missing`, the words and the name it was given; it draws its children with what it
  found. A name that finds nothing draws one plain line in those words, and no
  `LiveData` above draws a line saying nothing live reaches it. It never
  throws and never draws a value it did not find.

```tsx
export const DrawnNeed = drawn(Need, ({ props }) => (
  <Reading
    find={(live) => ownAskIn(live, props.ask)}
    missing={noAsk(useLive(), props.ask)}
  >
    {(ask, live) => <NeedLine need={neededOfAsk(ask)} own={null} live={live} />}
  </Reading>
));
```

A lookup two parts share is one function in `live.tsx` (`tendyIn`, `whoIn`,
`askIn`, `needsUnder`). Whether a Tendy calls on the person is `callsOf` in
`packages/view/src/calls.ts`, and its face is `faceIn` there. Build on the view
package's own helpers (`askViewOf`, `machineWords`, `ageOf`) rather than
restating them.

## Acting

Every press a part makes goes through one required pair, `Presses` in
`acts.ts`, which `Surface` takes as `ports.presses`:

- `send(act)` sends the app's own `Act` (`packages/view/src/index.ts`), the
  same one a board region sends: `{ kind: "open", subject }` steps into a
  garden, `{ kind: "answer", ask, replies }` answers. A part reads it as
  `live.act`, which `Surface` fills from `presses.send`. Await it when the
  press shows that it is sending: it rejects when the daemon refused, and the
  app has already shown why.
- `ask(question)` asks something that answers: `pressBoard`, `readFields`,
  `tellBoard`, `setRepository`, `browseFolders`, `replyComment`,
  `resolveComment`, `deleteComment`, `clearComments`, `sayTo`, `beginTendy`, `readLinks`, `readReport`, `readArchive`,
  `restoreTendy` and `forgetTendy`. It resolves with that question's own
  answer, a union in the domain's words (`PressAnswer`, `OpenFields`,
  `TellAnswer`, `RepositoryAnswer`, `FolderAnswer`, `CommentAnswer`,
  `SayAnswer`, `LinksAnswer`, `ReportAnswer`, `ArchiveAnswer`,
  `ArchivedAnswer`), and rejects when the call fails before the daemon
  answers; the part says what failed as it says a refusal. A part reads the
  pair with `usePresses()`.
  `sayTo` is the composer's own `tendies.say` with no files, which the
  daemon marks as typed. Only `region-kinds/say.tsx` asks it, from words the
  person typed into its field; no part's props or controls reach it. The
  field mints the line's id from `ids` when it opens and when its words
  change, and sends that id with each try, so a try whose answer was lost
  and the next one are heard once.
  `beginTendy` begins a draft on what its cards say. It answers as `sayTo`
  does.
- `ids` mints ids, handed in from where the page is put together.

`pressesOf(send, answering, ids)` is the one way to build the pair, so neither half
can be left out. The page answers with `answersOn(client.call)` in
`apps/app/src/answers.ts`, the adapter that turns each question into its
daemon call and the client's shapes into the answers; the kit page answers
with its own fixed answers.

A press the description itself names (`@Do`) is its own: it goes to
`ports.toTendy`, the press a description sends to its own Tendy.

## Testing

`drawnLive(text, fixture())` in `test-support/descriptions/seen-live.tsx` draws a description
(rooted in a Stack, like every description) with live data and gives back the view and what was pressed (`seen.acts` for
`Act`s and questions asked, `seen.said` for `@Do`).
