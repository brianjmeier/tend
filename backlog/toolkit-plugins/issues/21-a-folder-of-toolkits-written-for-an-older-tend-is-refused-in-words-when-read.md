ID: PLUG-21
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-12-01
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# A folder of toolkits written for an older Tend is refused in words when it is read

**Why**: On 1 Dec the one start (GDN-07) took `tend.startHandedOnce` out of the SDK while the person's own folder still called it. Only the install's type check, run by hand before a build, caught it. Installed, each start of a Builder or a Reviewer would have failed at the call with a program's error, on every machine whose copy of the folder was not pulled. A person's folder lives in a repository of its own and reaches each machine by a pull, so it lags the app on some machine at every install.

**What**:

- A toolkit in the person's folder that uses something this Tend's SDK does not have is refused when the folder is read, by name, in words that say what it uses and what to write instead. The rest of the folder serves, as with a toolkit missing a required field (AFTER-189).
- The machine's settings, where the folder is named, say which toolkits were refused and why, and a Tendy that carries one is told the same once.
- An install says before it is pressed that the folder on this machine has a toolkit the new version refuses.

**How**: Find first what reading a folder can know without a type check: the SDK's signature file lists what it exports, and a toolkit's bundle names what it calls on `tend`. If that is not enough, a type check of the folder when it changes, off the path of a start. A test first: a folder holding one toolkit that calls a function the SDK lacks and one that does not; the first is refused in words and the second serves. No function is kept in the SDK under an old name for this.

**How it is proved**: A scratch folder with the review loop as it stood on 30 Nov, read by a daemon from main: the refusal's words in Settings and to the Tendy, and the Reviewers toolkit beside it still serving.
- 2026-12-02: AFTER-189 landed without raising the SDK's interface number (it stays 6): a handed start with no `from` is refused in words that name the toolkit. A folder written before it is still not refused as a whole when read; that is this ticket.
- 2026-12-07: SDK 23 ([Remove handing](../../own-toolkits/remove-handing.md)) removed `startHanded`, `hand`, `takeBack`, `holds`, `parts` and open tools, and records `fill` and `voiceOf` as gone in the signature's `GONE` table. The loader reads nothing from `GONE`: a folder that still declares `parts` fails on the type or the import, as before. Brian's folder was updated in the same push. This ticket's refusal in words is still open.
