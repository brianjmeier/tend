ID: FRAME-33
Status: ready-for-agent
Type: bug
Created: 2026-11-29
Project: kit-frame
Spec: [The app drawn from the kit](../spec.md)

# A page is never named by its id, while it loads or where it did not cross

**Why**: Two places still name a page by its id. While a page's words are being read, the card says "Loading the page" and then the page's id (`apps/app/src/pages/shown.tsx`), on the desktop and now on the phone too. And on the phone a scripted page, which does not cross, is headed by its region's title or by its id spelled as a name, while the computer heads the same card by the page's own title: "Sowing" on the phone is "Seed plan" on the Mac. Brian's ruling: no raw id on a surface a person reads.

**What**:
1. The loading line names the page as its card's head does, or names nothing ("Loading this page").
2. A page that did not cross to the phone is headed by the title the computer shows. The daemon holds the source but cannot read its title today: the one reader (`htmlTitleOf`) uses the browser's parser and the daemon has none. Two ways, his pick or the builder's lean with the reason written down: a reader that needs no browser, used by the desktop too (never a second copy); or a required title when a Tendy draws a scripted page.

**How it is proved**: A page test reads the loading line and finds no id; the phone's garden test reads the head of a scripted page and finds the title the desktop shows.

**Ref**: AFTER-37, FD-R176, FD-R179. `/Users/brianmeier/dev/tend-worktrees/night-phonepage-REPORT.md`, "Review fixes", items 3 and 6.

## Comments
2026-11-29: filed from the fix round of words pages on the phone.
