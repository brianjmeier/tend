ID: AFTER-261
Status: done
Landed: 78975a07e5
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# The banner's "Sign in" blanks the whole window

**Why**: Brian, 3 Dec, with a picture: "for the backlog, this is what I see when I click sign in". The window was blank but for one line, "Tend could not draw: Links and the clipboard are handed in at the app's root.", and a "Try again" press. While the sign-in stands, "Try again" fails the same way, so the window is dead and a machine out of reach cannot be signed in to from its banner.

**What**: Pressing "Sign in" on an out-of-reach banner shows the sign-in panel with its link, the window keeps its frame, and the link opens the sign-in page. Nothing the window draws can stand outside what the window hands in.

**How**: The out-of-reach banners are drawn above the frame (`apps/app/src/garden-app.tsx:781`), outside the one place that hands in the window's links and clipboard (`WindowGiven`, `apps/app/src/descriptions/window.tsx:89`, which wraps only the frame's surface). Once a sign-in has its page's address the panel draws a link (`apps/app/src/settings/sign-in.tsx:103`) that reads them (`apps/app/src/transcript/outside-link.tsx:6`) and throws. Since AFTER-158 every place follows the one sign-in under way, so the throw repeats. The banner's tests draw it by itself and never where the app draws it. The fix is one provider around all the window draws, and a test through the app's own composition. Brief: `signin-draw-BRIEF.md` in the lead's side folder.

**How it is proved**: A test, failing first with the words he saw: the app as it is composed, one machine out of reach, "Sign in" pressed, the answer carrying the page's address; the link is drawn, the frame stands, and pressing the link opens that address.

- 3 Dec, 10:03: filed on his word with its cause, and a builder started on it the same hour: it stops him signing in to a machine from the app, and the fix rides the next build.
- 3 Dec, 11:58: on main, 78975a07e5. The whole window stands inside the one place that hands in its ports, and a banner or update line that cannot draw costs only its own line. No picture: no harness fakes a machine that is signed out.
