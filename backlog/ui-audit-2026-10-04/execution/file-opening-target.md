# Explicit target while a file switch is pending

Root's actual failed-A → held-B evidence correctly removed A's error strip but still showed A's unread identity next to Opening, without naming B. This bounded correction uses the existing recorded requested resource and FileEditor status, not buffer reassignment.

When the requested resource matches an unready editor status and differs from the last shown resource (or no resource has been shown), the existing polite Files status strip says `Opening machine · root/path`. Long targets wrap locally. When the read settles, parent onOpened records shown/failed normally and the pending target line disappears. Existing shown/editor identity, error attribution, Saved wording and Save eligibility remain intact. Retrying the same file already has visible identity; this change does not add another request state or change controller semantics.

Behavior-first verification: extended the held-B test to require explicit target text, no Saved badge, disabled Save, no failure attributed to B, and removal of the pending label after B resolves. It failed before the source edit. Full WorkerDesk suite now passes **107 tests**,1,020assertions. Examples typecheck passes. Logs and hash are in `file-opening-target-gates.json`; incremental source patch is `file-opening-target.patch`.

Previous readable-buffer preservation remains deferred. No root substitution, generic file API change, runtime activation, CUA operation or new visual claim. Root will include this source with the other header/row/board corrections in one final owned host refresh and capture the pending target at desktop/phone widths.
