ID: AFTER-147
Status: needs-triage
Status was: todo
Type: task
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# The real-webview bed proves the app marks a phone and a sample stays in its box

**Why**: 30 Nov (FD-R299): the app's screen watcher moved into a file of its own. No test goes through the app's start, so deleting the call that marks a phone, or breaking what it measures, leaves every suite green. The kit page's test that the Tendy stands inside its sample's box checks nesting only, in a DOM with no layout: removing the styles that fix it keeps the test green.

**What**: Both fail when the thing breaks.

**How**: In the seal bed (a real webview): load the built page at 380 px with a coarse pointer and assert the root is marked as a phone, the screen height it sets equals the visible height, and the app is fixed to it; the same for the kit page's entry. In the kit row: the Tendy's corner layer is taller than nothing and lies inside its sample's box; a sample's box at 380 is no taller than its cap.
