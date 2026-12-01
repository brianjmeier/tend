ID: AFTER-158
Status: doing
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A "Sign in" press where a machine's sign-in has run out

**Why**: 1 Dec (FD-R306), his words: "another missing feature we had before the port, if the devbox lost connection due to an expired token we would get a sign in button right from there." That morning the sign-in to his far machine had run out, the app read "Reconnecting" for two minutes, and he had to sign in from a terminal. The state and the words "needs you to sign in" exist; the press does not, and the message ssh printed that night may not be among the ones the link recognises.

**What**: Where Tend says a machine's sign-in has run out (the conversation's banner, the top banner, the Machines row in Settings) a press "Sign in" starts it: the page opens in the browser of the device that pressed, a code is asked for only if the sign-in wants one, and the link redials when it is done. The night's message is recognised as a sign-out. A Tendy can start it too and never sees the code.

**How**: On the sign-in machinery accounts already use (`apps/daemon/src/models/sign-in.ts`). The module that recognises a sign-out (`packages/pipe/src/ssh.ts`) names the sign-in that ends it, so no caller names the vendor. Branch `brian/machine-sign-in`. The old app is on `backup/main-before-gardens`.
