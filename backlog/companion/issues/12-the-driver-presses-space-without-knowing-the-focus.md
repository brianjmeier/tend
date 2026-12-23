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

Found by reading. The two keys were seen in a trace of a real Chrome window, and
going astray has not been seen. Tend cannot tell where the focus is at that
moment, so this is the driver's to mend.

**What**:

- Tell the makers of cua-driver, with the place in the code: check that the field
  has the focus before the first key, as typing does, and press nothing when it
  has not.
- Take the version that does so, and change its number and digest together in
  `apps/pack/src/mac-driver.ts`.

**When to take it up**: when a key is seen to go astray after a value was set, or
with the next change of the driver's version.

**How to verify**: in a window with a document address, set a value in a field
that does not take the focus, while something else in the window has it. The
value is there, nothing else in the window has changed, and the answer says that
the document may not count as changed.
