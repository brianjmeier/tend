ID: COMP-12
Status: backlog
Type: bug
Created: 2026-12-23
Project: companion

# The driver presses Space without knowing that the field has the focus

**Why**: An app does not count its document as changed when text is written into
it through accessibility. So after `computer.set`, and after typing that was
written that way, the driver presses Space and then Delete in a window that has
a document address, which pages in Chrome have too (`ensure_marked_after_ax_write`
in cua-driver 0.84.1, `document_edit.rs`). It asks for the focus on the field
first, but goes on without checking that the field got it. The two keys can then
go to something else in that window.

Found by reading. The two keys were seen in a trace of a real Chrome window. Tend
cannot tell where the focus is at that moment, so this is the driver's to mend.

**Seen since**: the driver's Space and Delete can cost a set value its last letter. On
GitHub's Macs, on 24 December 2026, short values were set in ordinary fields of a page.
In a Chrome window that another one covered wholly, 38 of 436 values lost their last
letter, and nothing else. None of 360 did so with Chrome in front or behind another app,
and none of 153 in TextEdit. That these two keys are the cause is very likely. They were
not followed themselves in those rounds.

**What**:

- Tell the makers of cua-driver, with the place in the code: check that the field
  has the focus before the first key, as typing does, and press nothing when it
  has not.
- Take the version that does so, and change its number and digest together in
  `apps/pack/src/mac-driver.ts`.

**When to take it up**: now. A Tendy hears after `computer.set` what the field
holds, so a value that did not stay whole is told and can be set again. The cause is
still there.

**How to verify**:

- Set a value 30 times in ordinary fields of a page that another window covers
  wholly, and write down the two keys as the page hears them. All 30 stay whole, or
  the page's own notes show which key was missing.
- In a window with a document address, set a value in a field that does not take the
  focus, while something else in the window has it. The value is there, nothing else
  in the window has changed, and the answer says that the document may not count as
  changed.
