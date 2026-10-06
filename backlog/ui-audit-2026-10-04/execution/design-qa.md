# Scoped design QA — Backlog Wave 02

**Current result: scoped visual approval restored after complete-CSS recapture.** Astra Medium independently inspected all seven current before/after pairs (14 images), plus phone Project, general slash and phone URL-end images. No unresolved blocker was found for VIA-23, the implemented VIA-24 subset or VIA-26 in the captured states.

| Finding | Inspected result |
| --- | --- |
| VIA-23 | Desktop and phone Filters entry contains facets and saved-filter controls under “Backlog filters.” General slash still displays the broader commands in its separate capture. |
| VIA-24 | Project exposes Back with an immediate-apply explanation and current Any selection before remaining projects. Desktop and phone retain Back for a no-match query. Phone Project has clear, usable rows. |
| VIA-26 | Ticket Markdown renders headings, bullets, inline code and a code block in a consistent reading column. The long URL wraps within desktop and phone content; the phone-end image shows its ending and the composer below. |

Parent repeated real Back/Enter interaction returning to parent `proj` query and focus, retained general slash lane commands without activating them, and reached the URL end using PageDown. Parent measured Ticket width 760px desktop and 358px phone with scroll width equal to client width, retaining the complete 374-character URL. Reviewer inspected the artifacts and images; reviewer did not drive UI or repeat the runtime measurements.

`wave-02-outcome.json`, read again for this pass, records byte-identical original ticket body SHA256, both automation switches off, the original default filter, and `finalCompleteCssRecapture: true`. It identifies host graph `host-source-234f465b-767f-45e5-8505-ef858c0a2a84`. Parent reports the complete 1384-file CSS graph and private ES2022 sort bundle `10291732201142348193`. Tracker behavior was doubled; no external link or workflow command was used.

This recapture resolves the earlier verification-host CSS inventory omission and supersedes the withdrawn visual verdict. Missing utilities in the earlier host were not demonstrated product defects. The previously reviewed source and 73 passing targeted tests remain evidence; this pass did not rerun those tests or edit product code.

Sidebar fixture ages differ, and Markdown screenshots use different vertical positions to expose the target content. These are scoped comparisons rather than pixel-identical whole-page diffs. Raw cycle-date formatting and generic navigation-history redesign remain deferred. No native attachment, SSH, external tracker, whole-flow or accessibility-conformance pass is implied.

Changed review paths: `wave-02-backlog-review.json` and `design-qa.md`. Day and other waves are outside this review.
