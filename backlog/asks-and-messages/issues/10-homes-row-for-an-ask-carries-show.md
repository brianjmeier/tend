ID: ASK-10
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-29
Project: asks-and-messages
Spec: [Asks and messages](../spec.md)

# Home's row for an ask carries Show, and Home's own pages get the same press

**Why**: An ask that names a page has a Show press in its garden (AFTER-39, on the second line). Home's row for that Tendy does not carry it, and Home has no way to its own pages. Brian picked, 29 Nov: "Show on Home's row too".

**What**: An ask's row on Home carries Show, which opens that garden on the page; an ask of Home's own that names a Home page gets the same press, which brings that page in.

**How it is proved**: Tests through Home on the fake for both; a look in the real window.

**Ref**: FD-R175, FD-R180, FD-R190. Waits for the second line (`brian/next-line`) to be on main, where Show lives.

## Comments
2026-11-29: ruled with the ask tool. Blocked by the second line reaching main.
