# UX-09 / UX-18 — independent Codex review

Reviewer: Codex, 2026-09-25. Reviewed PR #298 at `b79ba713f` and its
current-main replay `4fe1399aa` on `main@204a529c8`. The replay retains
main's already-landed single-mount visual harness fix and adds #298's Vite
regression test, last-good fixture and evidence. This review also made the
two evidence repairs below.

## Code and behaviour

- The Vite test follows each desktop and mobile harness entry through the
  transformed page and React Refresh self-import. Both reach the entry by
  one `/@fs/` URL. The existing relative import and removed alias on main
  match the original PR's fix.
- The last-good fixture starts with the built Workers view, publishes a new
  fingerprint on the person's Reload context press, then holds that bundle.
  RegionView retains its previous compatible module while the new href loads;
  Shell marks the interior busy and inert until presentation settles. The
  browser probe on this replay confirms this at 1440, 390, 834 and 1024 px,
  in light and dark: all eight cases have `data-reloading`, `aria-busy=true`,
  `inert`, visible prior Workers content, zero view failures and zero console
  errors. A fresh phone crash capture and iPad last-good capture are in this
  directory as `codex-current-main-*.png`.
- The failure slot remains in the header. Its word opens the detail by touch
  and keyboard; Retry, Reload and Use default view map to their actual
  operations. Focus transfers to the header title when the slot leaves.
  Existing RegionView, HeaderState, ContextPage and Shell tests cover these
  interactions. The current-main focused run passed 209 tests across those
  four files and the two visual harness files.

## Findings and resolution

1. The added last-good fixture test used a 50 ms race and described a
   timeout as proof that a promise would never settle. Replaced it with a
   deterministic microtask pending check. The real-browser probe supplies
   the separate observation that the old view persists during a held reload.
2. The last-good probe's `hasNeedsYou` regex was case-sensitive. It returned
   false on phone because the authored heading is `NEEDS YOU`, although the
   heading and worker rows are visible in the capture. Corrected the regex,
   added an explicit worker-row check, and regenerated the probe JSON against
   this replay. This was an evidence measurement error, not a UI failure.
3. The iPad recovery presses measure 24 px high in the submitted browser
   evidence. They are smaller than the phone presses on a touch device.
   Filed with UX-01 for touch sizing and native verification. It remains
   open; this PR does not assert an iPad touch pass.
4. The retained view has semantic busy/inert state but no visible reload
   treatment. The submitted sign-off already records this UX-10 follow-up.
   It does not change the recovery or last-good behaviour reviewed here.

## Scope of this review

The screenshots and browser probe test viewport geometry in Chromium. The
live TDA-01 proposal artifact was unavailable, so pixel fidelity to it is
unverified. Native iPhone/iPad touch and screen-reader checks remain with
UX-09. The UX-09 ticket therefore stays open; UX-18's independent code,
behaviour, accessibility and integration review is complete.
