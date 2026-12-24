ID: COMP-13
Status: backlog
Type: task
Created: 2026-12-24
Project: companion

# The driver compares the element it holds right before it writes into it

**Why**: Right before it writes into a field, Tend compares what stands at that place
with the row of the look, through its own Mac helper. The driver then writes into the
element it read in that look. It is the driver that holds this element, so it can
compare it with what it read and write into it in one step. cua-driver 0.84.1 does so
before a click on an element.

**What**:

- Tell the makers of cua-driver, with the place in the code (`click.rs`,
  `observed_identity_is_current`): compare the element before `set_value`,
  `type_text`, `press_key` and `hotkey` as well, by its role, its names and whether
  it takes a password.
- Take the version that does so, and change its number and digest together in
  `apps/pack/src/mac-driver.ts`.
- See then whether Tend's own comparison still adds something, and take it out where
  it does not.

**When to take it up**: with the next change of the driver's version, together with
COMP-12, which is for the same makers.

**How to verify**: in the driver's own tests, an element that differs from what was
read is refused before anything is written, as one is before a click.
