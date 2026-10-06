# Tendy POC design QA

Date: October 4, 2026. Scope: a standalone, interactive feature exploration. This is a proposed assistant experience, not a faithful clone of Day or a production Tend change.

**Findings**

No actionable P0/P1/P2 findings remain in the tested POC flows. The last pass fixed station ownership framing, an inert initiative setting, assistant-wide status for a calendar-only outage, and a plan adjustment that repeated the original duration. Runtime enforcement remains outside the simulation's scope.

**Visual truth and comparison**

- Original character: `public/assets/tendy.png`, 1254 × 1254 RGBA pixels. The consuming image is 132 × 140 CSS px with `object-fit: contain`; its natural dimensions and loaded state were checked in the rendered DOM. The asset matches the generated source byte for byte.
- Existing Tend foundation: `../tend-ui-audit/screenshots/067-001-day-main.jpg`, 3456 × 2168 source pixels, captured from the native alpha.67 app. This represents a dense, populated Day screen. It supplies brand, typography, icon and palette context; it is a different state, viewport and hierarchy from the POC welcome.
- Final implementation: [desktop welcome](evidence/33-final-welcome-desktop.jpg), 1280 × 720 CSS px and screenshot pixels; [phone companion](evidence/30-final-phone-expanded.jpg), 390 × 844; [phone decision](evidence/31-final-phone-review.jpg), 390 × 844; [tablet preferences](evidence/32-final-tablet-preferences.jpg), 834 × 1194.
- Full-view comparison: the native Day reference and POC welcome were placed together in one image inspection input. Judgement was limited to continuity of the visual language. No positional or pixel-diff fidelity claim is made between these different screens. The native reference was automatically displayed at a reduced size by the image viewer; no edited comparison image was created.
- Focused comparison: the original asset and [rendered mascot crop](evidence/34-mascot-render.jpg), 148 × 156 pixels including 8px of surrounding space, were inspected together in that same comparison input. Browser rendering uniformly fits the full square source inside its CSS slot. Leaf/scarf/eyes/silhouette are intact, the white background is clean, and there is no replacement CSS or SVG character art.
- Browser captures are one screenshot pixel per CSS pixel. Responsive testing used viewport overrides, then restored the default viewport. It does not constitute a native mobile emulator or keyboard test.

**Required fidelity surfaces**

1. Fonts and typography: Tend's supplied Geist and Caveat files are embedded in the standalone HTML. Browser font status was `loaded`; the welcome heading reports Geist at weight550, and the wordmark reports Caveat. The welcome headline, settings hierarchy, dense row labels and phone draft wrap clearly. Custom long names truncate in navigation and breadcrumbs instead of overflowing. The compact metadata intentionally uses small desktop type; broader large-text testing remains open.
2. Spacing and layout rhythm: reserved sidebar, sticky header, restrained borders and consistent control spacing carry Tend's work-surface language. Conversation messages scroll independently while the composer remains reachable. Route changes reset workspace scroll. At390px, workspace width is390px; workspace bottom752px equals dock top752px. The92px dock keeps the collapsed character clear of work. The user-opened companion intentionally overlays part of the work and has an explicit close control; its input and review CTA fit inside the viewport.
3. Colors and tokens: white surface, warm gray paper/sidebar, indigo actions, and semantic green/amber/red status follow the chosen Tend-derived palette. Calendar failure has a specific banner while research/draft status stays intact. Labels accompany status color. This is a visual/token pass, not complete WCAG certification.
4. Image quality and assets: original transparent PNG is preserved, including in the portable HTML. The restrained leaf/scarf character remains recognizable at hero, dock and navigation sizes. Lucide matches Tend's existing icon library. A purpose-built simplified small-size asset and real state poses are acceptable future polish; the current character is a static illustration with optional subtle CSS motion.
5. Copy and content: “Hand off some work” leads to named scopes and an explicit stopping point. Work headings describe current state. Station views identify themselves as examples under Tend and offer a return to the handoff. Review names the exact draft, channel and effect of approval. Initiative changes proposed scopes and starts no work when saved. Proposal history preserves60/30-minute versions; accepting the shortened block ends it at14:30 in Today. “Concept,” “demo,” and page-session persistence are visible limitations.

**Comparison history and fixes**

| Earlier finding | Fix | Post-fix evidence |
| --- | --- | --- |
| P2: conversation growth pushed the composer out of the frame; early HMR captures did not consistently reflect changes | Independent message scrolling, reserved composer; verify built preview | `15-compact-chat.jpg`, `33-final-welcome-desktop.jpg` |
| P2: route changes inherited scroll and hid page headings | Reset workspace scroll on destination/filter changes | `14-compact.jpg`, `29-final-station-peer.jpg` |
| P2: scope/setting edits looked committed before Save, and cancellation retained staged changes | Separate staged values; cancel restores saved or agreed state | `19-phone-scope.txt`, `27-final-scope-desktop.txt`, `32-final-tablet-preferences.jpg` |
| P2: excluded work and decision behavior could exceed the chosen scope | Excluded state; research-only creates summaries; quiet decision status | `20-phone-docked.txt`, `30-final-phone-expanded.txt` |
| P2: floating character covered phone work/CTAs | Reserve92px dock; companion opens only on user action | `21-phone-today-docked.jpg`, `30-final-phone-expanded.jpg`, DOM geometry in `verification.json` |
| P2: station breadcrumb implied assistant ownership | Tend as station parent; explicit example label and return path | `29-final-station-peer.jpg` |
| P2: Initiative saved without behavioral effect | Three proposed-scope presets; no automatic work | `27-final-scope-desktop.txt`, `32-final-tablet-preferences.jpg` |
| P2: calendar issue made the whole assistant look unavailable | Calendar-scoped banner and unchanged unrelated work status | `28-final-calendar-scoped.jpg` |
| P2: Adjust repeated a60-minute plan | Versioned30-minute proposal and explicit acceptance | `35-final-adjusted-plan.txt`, `35-final-adjusted-plan.jpg` |
| P3: work CTA wrapped, long names overflowed, broad completion wording | No-wrap controls, identity ellipsis, state-based headings and handoff wording | `29-final-station-peer.jpg`, `33-final-welcome-desktop.jpg` |

Earlier captures remain QA history, not current-screen references. [Evidence index](evidence/index.json) distinguishes final-bundle captures, unchanged component evidence, iteration history and external reference material. Capture29 precedes the final singular/plural copy correction; the current source says “1 item.”

**Interactions and verification**

The build and portable HTML static checks passed. Browser testing covered planning/adjustment/acceptance; scoped handoff, disabled empty submission and cancellation; pause/resume/take-back; prepared artifacts and station return navigation; exact-draft review, keep/shorten/demo-post; calendar unavailable/recovery; all three presence modes; preference Save/Cancel; reduced motion; mobile navigation; long identity text; and companion/dialog dismissal with focus restoration. Console warnings and errors returned empty arrays. See [verification.json](verification.json) for evidence and exact limitations.

Astra Medium independently inspected source, the mascot and three prior component captures. [Independent review](concept-review.json) preserves its findings; [resolution record](review-resolution.json) records the parent's tested fixes separately. The parent additionally verified the expanded phone companion and review flow.

**Open questions and limits**

Before production: prove expiry/time-zone behavior, pause and revocation acknowledgement, handling of in-flight work, approval bound to draft version/destination, persistence, and existing SDK policy. Implement orchestration in authored station code; the renderer must not infer Tendy, Day or workflow semantics. Native floating windows, native mobile keyboards/touch, large text, backend integrations and long-running work were not tested. Clean dependency installation was not performed. The original audit remains separate.

**Implementation checklist**

- Completed: resolve the P0/P1/P2 POC findings and capture post-fix evidence.
- Completed: build, verify the self-contained artifact and keep the loopback preview open.
- Before production: test runtime authority and lifecycle behavior in an authored station implementation.

**Follow-up polish**

P3: move naming rationale from preferences entirely to the concept page, refine a small-size mascot pose, and conduct naming/presence comprehension tests with Tend's intended users.

final result: passed
