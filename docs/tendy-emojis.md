# Tendy changes into its emojis

`apps/site/tendy/morph.js` turns a picture of Tendy on the page into the rocket, the party, the
avatar, the stars and the heart, in that order and round again. Leaves, eyes,
scarf and hands move from one drawing to the next. A change takes 760 ms. Tendy
changes back by itself after seven seconds.

It needs no styles and no markup. The page tells it which picture to change.

## Load it late

The art is about 500 KB, so load it when a visitor reaches for the button, never
with the page:

```js
let tendy = null,
  loading = null;
const load = () =>
  (loading ??= import("./tendy/morph.js")
    .then(({ loadTendy }) => loadTendy())
    .then((ready) => (tendy = ready))
    .catch(() => {}));
```

Art that did not come is not asked for again.

Call `load()` on `pointerover`, `pointerdown` and `focusin` of the button. A
finger gives no warning, so on touch screens call it once the page has loaded,
unless `navigator.connection?.saveData` is set. Until `tendy` is there, and if
it never comes, leave every link alone.

## Put it on Tendy

A view is the picture in sight and the pose it shows, or `null` when no Tendy is
in sight:

```js
{ picture: document.querySelector("#peek"), pose: "peek" }
{ picture: document.querySelector("#tendy .sprite"), pose: "standing" }
```

`peek` fits `peek.webp` and `standing` fits `standing.png`. The picture is hidden
while the canvas beside it stands in, and shown again afterwards. The picture's
parent has to be the element it is positioned in.

| Call                 | What it does                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tendy.next(view)`   | Changes into the next emoji. Says `true` if there is something to see. A call halfway goes on from where Tendy is.                               |
| `await tendy.home()` | Changes back into the picture, in 320 ms. It is kept only when the picture is back: after a press on the way, that is up to eight seconds later. |
| `tendy.stand()`      | Puts the picture back at once.                                                                                                                   |
| `tendy.worn`         | The picture Tendy stands in for, or `null`.                                                                                                      |

Anything that moves the picture has to wait for `tendy.home()` first, or call
`tendy.stand()` if it cannot wait. On the front page that is `run`, which walks
Tendy through the story, `ease` and `descend`, which take it to the download
card and back, and `put`, which places it at once.

## A link that leaves the page

Give the click to `press`. It changes Tendy, holds the link for a moment so that
the change is seen, and then follows it:

```js
document.addEventListener("click", (event) => {
  const link = event.target.closest(DOWNLOADS);
  if (link !== null) tendy?.press(event, link, view());
});
```

Never call `preventDefault` or change the address yourself. `press` keeps these
rules:

- A plain press by mouse, touch or keyboard waits 0.8 seconds, never
  longer. The number is `SEEN` in `leaving.js`.
- A second press goes at once.
- A press on another link or button, or leaving another way, ends the wait, and the
  first link is forgotten. A tap on an empty part of the page changes nothing.
- Nothing waits when there is nothing to see: no view, reduced motion, a change
  that fails, or graphics the browser has dropped.
- Nothing waits for Command, Control, Shift or Option, for the middle button, or
  for a link that opens another tab or saves a file.
- A page the browser keeps for the Back button is at rest again.

If Tendy already changed just before the click, as when it swings up to the
header to tap the link, say so, and the link waits only for what is left:
`tendy.press(event, link, null, { changed: true })`.

`tendy.holding` is `true` while a link waits, and for the click that ends the wait.
A handler that stops clicks, as the header's does to let Tendy swing up first, has
to let them through then. It also has to give up its swing when the same link is
pressed again. Otherwise the second press does not go at once.

## Change the drawings

`morph.json` and `morph.webp` are made by `tooling/tendy-emojis/draw.py` from the
drawings beside it. Its first lines say how to run it.
