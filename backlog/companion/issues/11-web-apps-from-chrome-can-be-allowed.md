ID: COMP-11
Status: backlog
Type: task
Created: 2026-12-23
Project: companion

# A person can allow a web app installed from Chrome

**Why**: Chrome makes a small app on the Mac for each web app a person installs.
It signs that app itself, without a developer's team, under an identifier such as
`com.google.Chrome.app.<id>`. Tend knows an app by its team, so a web app cannot
be allowed, though Chrome itself can. The person has to open the page in a browser
window.

**What**:

- Find out which process owns the windows of a web app, and whether its
  signature can be tied to the Chrome that made it.
- Then decide whether a yes to Chrome covers its web apps, or each asks by
  itself. Each by itself is narrower.
- Check the web apps of other browsers built like Chrome.

**When to take it up**: when a person asks a Tendy about a web app they installed.

**How to verify**: install a web app from Chrome, ask a Tendy about it, and allow
it on the card. The Tendy sees that app's window, and no window of Chrome.
