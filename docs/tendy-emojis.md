# Tendy changes into its emojis

`apps/site/tendy/morph.js` turns a picture of Tendy on the page into the rocket, the party, the
avatar, the stars and the heart, in that order and round again. Leaves, eyes,
scarf and hands move from one drawing to the next. A press changes Tendy in 440 ms. Tendy
changes back by itself after seven seconds.

It needs no styles and no markup. The page tells it which picture to change.

## Get ready for the first press

The landing page preloads the animation module, rig and image while it opens.
With Data Saver enabled it waits for a visitor to reach for a download with
`pointerover`, `pointerdown` or `focusin`. The small link handler loads in
both cases. With reduced motion the page skips the animation and its art.
Pass that same handler to `loadTendy(leaving)` so the first press
can wait for the art. On return from the back-forward cache the page retries
an interrupted load.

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

On the landing page, `leaving.press(event, link, changeInSight, seenFor)`
calls `changeInSight` to change Tendy. It returns `true` when the change
starts, `false` when the link should go immediately, or `null` while the
art is loading or Tendy is moving. The page uses `SEEN` for `seenFor`.

Never call `preventDefault` or change the address yourself. `press` keeps these
rules:

- A plain press usually shows the change for 800 ms. While waiting for the
  art or Tendy, the link handler tries every 50 ms for up to 450 ms. It
  shortens the display time to keep the total planned delay within 950 ms.
- A second press goes at once.
- A press on another link or button, or leaving another way, ends the wait, and the
  first link is forgotten. A tap on an empty part of the page changes nothing.
- The link goes immediately when a stationary Tendy is off screen, the
  visitor prefers reduced motion, or the graphics fail.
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
