ID: AFTER-110
Status: done
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Signing an account in from Settings

**Why**: 30 Nov, showing the accounts on his other machine, both "signed out" with no press: "I should be able to sign in from here...on the old settings before gardens we had that feature. Look for it." The old app had it: a sign-in started from the account's row, for any program, on any linked machine. Main has only add, remove and schedule, so today he must type a command on that machine.

**What**: Every signed-out account row, on this machine or a linked one, has a "Sign in" press. It starts that program's own sign-in for that account where the account lives and shows the page to open and the code to type or give back. The row says where the sign-in stands, lets him start over, and reads signed in when done. The person's press only; Tend never sees or keeps a password and writes nothing of the exchange down. One interface with an adapter per program.

**How it is proved**: Against a stand-in program that prints what a real one prints, through the procedure and through the page: begin, a refused code, a taken code, start over, the program gone mid-way, the other machine not answering. Looked at in each state, wide and narrow. Not proved by tests: a real sign-in, which is his after the install.

**Ref**: FD-R246. Old code on `backup/main-before-gardens`: `packages/renderer/src/shell/AccountSettings.tsx`, `apps/daemon/src/conversations/agent-accounts.ts`, `apps/daemon/src/agents/pi-sign-in.ts`.

## Comments

- 2026-11-30: built on brian/sign-in: a signed-out account row, and a signed-out own sign-in, offer Sign in; Claude Code (code pasted back) and Codex (code shown) run their own sign-in in the account's home on its machine; refused, checking, Start over, gone mid-way and out of reach proved against stand-ins, through the procedures and the page; a real sign-in is the owner's after the install.
- 2026-11-30: review fixed on brian/sign-in: a sign-in wakes Tendies held for it, Cancel ends the program, a sign-in under way shows again, an older build's accounts list and say to update first, addresses read from whole lines away from loopback, the program's lines shown with secrets hidden, steps keep the row from going back, finished runs are dropped, and an unknown row offers Sign in.
- 2026-11-30: joined onto main 82b3f21b75 on brian/sign-in: names from main's one rule (Claude Code, not claude-code) in every sign-in sentence; main's command-to-copy sentence is gone where Sign in is offered, an older build keeps one sentence to update first; a signed-out row says so once; a home's folder keeps a gap from its name and breaks only after a slash.

- 30 Nov: joined onto the fallbacks build and on main at `f5d6c99b00` (FD-R278). Not yet in an installed build.
