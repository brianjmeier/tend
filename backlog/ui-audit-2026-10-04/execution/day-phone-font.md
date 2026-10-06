# Phone Goal control text size

Root observed Simulator Safari autozoom and right-header cropping on autofocus without a pinch, saved as `ios-simulator-day-goal-before-focus-polish.jpg`. The separate reopened draft capture proves existing local draft retention, not successful submission or an autozoom fix.

Source inspection found Add/Edit Goal inputs at the named text-row-title voice (13px) and repository select at text-note/text-meta (12.5px), both below16px. The shared theme already imports Tailwind's text-base token (1rem); there is no HTML font-size override in the design-system. Applying `phone:text-base` at only these three controls selects the existing16px-default voice on phone while leaving desktop typography and current44px height treatment unchanged. The variant avoids competing unprefixed font-size utilities. No global voice, viewport meta, zoom setting or transform changes.

Existing Day behavior suite:170passed/0failed,603assertions. Examples typecheck passed; scoped whitespace and reverse-patch checks passed. No class-mirror test was added for the small typography change. Exact source hash/logs are in `day-phone-font-gates.json`; the incremental patch is `day-phone-font.patch`.

Root owns the safe no-form source-publication boundary, complete host CSS refresh (must include the new phone:text-base candidate), and Simulator after-focus measurement. Confirm full header remains in view, Add/Edit and repository computed text meet16px, and ordinary user zoom remains available. This artifact does not claim the native issue resolved before that check. The previous913c… Day-source gate is historical; this fresh170-test gate covers the new source hash.
