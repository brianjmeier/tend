# A scripted page off the app's thread

26 November 2026. For later. Not built.

## Why this is here

A scripted page (`board.scripted`) runs in a sandboxed `srcdoc` frame, and
WKWebView runs that frame on the same WebContent thread as the app's own page.
A page with an endless loop, or a plain bug, freezes the whole window. Brian
chose the cheap guard for now: a page runs automatically, and a page that froze
the app is not run again by itself. He asked what it would take to run the page
on another thread, and to keep the answer here.

## What was measured

macOS 27.2.1, a Swift harness with a parent page and a page that runs a 3 s busy
loop. During the loop: the parent's worst timer gap, the worst round trip of a
native `evaluateJavaScript("1")` into the parent, and how many real mouse-downs
the parent handled. The parent window was not frontmost, so WebKit throttles its
timers to about 1 s: a 1000 ms gap with a 0 ms round trip means live. iOS was not
measured.

| Way | Parent during the loop | Timer gap | Round trip | Clicks handled |
|---|---|---|---|---|
| Today: sandboxed `srcdoc` frame | frozen | 3248 ms | 2978 ms | 1 of 14 |
| Frame from another custom scheme | frozen | 3245 ms | 2977 ms | 1 of 15 |
| Second WKWebView, own configuration | live | 1000 ms | 0 ms | 14 of 15 |
| Second WKWebView, the parent's process pool and data store | live | 1001 ms | 0 ms | 14 of 15 |
| Second WKWebView, a copy of the parent's configuration | live | 1000 ms | 0 ms | 14 of 15 |
| Site isolation on, sandboxed `srcdoc` frame | frozen | 3247 ms | 2989 ms | 0 of 15 |
| Site isolation on, sandboxed custom-scheme frame | live | 1001 ms | 0 ms | 14 of 15 |
| Site isolation on, cross-site http frame | live | 1001 ms | 0 ms | 15 of 15 |

Each WKWebView gets its own WebContent process whatever the process pool. Site
isolation is the WebKit feature `SiteIsolationEnabled`, marked Unstable, off by
default, and set only through a private call on `WKPreferences`. Nothing else
moves a page's script off the thread: there is no script time limit a WKWebView
offers, and a Worker cannot touch the page.

The two probes are beside this file.

## The two ways that work

### A second WKWebView for the page

The only way that keeps the window live through a hang.

- **Making it.** Tauri's child webview (`Window::add_child`) needs the `unstable`
  feature and is desktop only; it also carries Tauri's own bridge. Cleaner: a
  plain WKWebView made in the shell with no bridge, its own scheme handler and a
  data store it shares with nothing, laid over the region. That is new native
  code, about 600 to 900 lines, written for macOS and again for iOS.
- **The seal is proved again.** The rows of `native/shell/tests/seal.rs` run
  against the child. New rows: it has no message handler but its own, its policy
  comes from its response header, it shares no storage with the app, it cannot
  reach the app's scheme, and a hang in it leaves the app live. A press or words
  from the page reach the app through a native handler named only on the child,
  which is a new seam with its own test.
- **What it costs the app's page.** A native view sits above all HTML. Menus,
  dialogs, tooltips and the Tendy pop-over are drawn under a page they overlap.
  Comments on a page cannot sit over it. The region's place, scroll and zoom are
  told to the shell every frame, so expect lag on scroll. Screenshots of the page
  miss the region, and the DOM tests no longer see the frame.
- **Size.** About ten times the cheap guard: 8 to 12 files, two native
  implementations, a reworked seal bed, and a check on the iOS simulator.

### Site isolation with the page on its own scheme

Smaller: the frame's source moves to a `tend-page://` handler and one private
preference is set. Not to rely on: WebKit marks the feature Unstable, the switch
is private (a risk in App Store review), and nothing yet shows the seal's
subframe guards still apply to a frame in another process.

## When to pick this up

When a page that keeps running while the app stays live is a real need, for
example a page meant to run for hours. Until then the guard holds. If WebKit
makes site isolation a public, stable switch, the second way becomes the cheap
one: check that first.

## Also left from the seal's review

None blocks; each is hardening.

| Left | What could go wrong | The fix, when wanted |
|---|---|---|
| The window's nonce is on the page's scripts, so a page can read it and send it to its Tendy. | Any place the app's own page later writes raw HTML would run as script with the Tauri bridge. No such place exists today. | A nonce per page if Tauri allows more than one. The tree check's pattern also misses `setHTMLUnsafe`, `document.writeln` and code in `node_modules`. |
| A page's words can contain a line that reads as a mail header ("Mail from the person: …"). | A Tendy could take the page's words for the person's. Mail between Tendies has the same weakness today. | A delimiter the words cannot forge, for all mail at once. |
| The one-letter-a-region limit is kept in memory. | A daemon restart resets it. It is bounded by the number of regions. | Keep it with the region. |
| Tend's press card appears just under the page. | A page can ask for a press as the pointer leaves its bottom edge. Any press it can ask for is one its agent declared. | A short delay before a new card takes a press. |
| The guard's note is cleared 5 seconds after the page loads. | A loop that starts later freezes the app again at every launch. | Keep the note while the page is on screen, once a clean quit can be told from a kill. Brian's to rule (PG2 in the decisions). |
| The note holds the page's whole text. | A note left by a crash on a board never shown again stays in the window's storage. | A short hash of the page. |
| The bed for the note builds its frame by hand (`native/shell/tests/kept.rs`). | It would pass with the guard's wiring in `page-frame.tsx` broken. | Mount the real frame in the bed. |
| The seal bed never mounts the app's real message handler. | If the check of which frame sent a message were removed, only the DOM test would notice. | One bed row that mounts `page-frame.tsx`. |
