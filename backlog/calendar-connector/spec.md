# Calendar connector

Day's first alpha may read calendars but must not write them. A future connector
may enable writes only after it can protect outside edits with conditional
revisions, retain its own credentials on the hosting machine, and pass live
calendar QA. The connector belongs to authored station code or a reusable
library; Tend core must not acquire calendar workflow semantics.

Brian wants a deeper search for an existing solid library before Tend builds a
new one. If no suitable library exists, a small open-source connector may be a
separate project. That choice is not made by this spec. The research ticket is
the first step, ahead of implementation or a package addition.
