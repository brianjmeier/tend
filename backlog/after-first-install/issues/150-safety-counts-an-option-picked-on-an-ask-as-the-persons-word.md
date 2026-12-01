ID: AFTER-150
Status: done
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Safety counts an option picked on an ask as the person's word

**Why**: 30 Nov (FD-R302): he told a garden to start nothing until he answered, picked "Yes, start all five" on its Tendy's ask, and Safety refused all five `garden.start` calls: "This check shows no yes, neither a line they typed nor a press they made". A picked option reached the Tendy only as mail, which the reviewer may not cite. His words: "always allow is not a good solution, safety should allow this".

**What**: An option picked on an ask is shown to the reviewer with its question, as Tend recorded it, and an allow may cite it. A line a board press sends still does not count. An answer given before this build counts too.

**How**: One more way a line is said to a Tendy (answered, beside typed and pressed), recorded by the daemon when an option is picked; the check shows it; the citation is confirmed like typed words. The reviewer's texts change, so they are tried on a weak model with six cases before landing. Two things seen on the same asks and left out: the ask's title and body show a procedure's name and raw JSON, and one yes to five gardens raised five asks (AFTER-152).

**Landed**: 1 Dec (FD-R303). A pick is kept with the context, the options and what each does, and the page with its revision. An answer picked before this build counts for its question and options, not for a page nobody kept. What it leaves: AFTER-153.
