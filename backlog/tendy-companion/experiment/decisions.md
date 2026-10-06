# Tendy: navigation and optional presence

This is a new bounded frontend experiment, separate from the retained larger POC and from production Tend. It follows the later authorization in TENDY-01 to resume after the audit; it does not rename production Day or adopt the mascot as a product decision.

The intended question is simple: can someone still find Today and their conversation when an optional companion is present, compact or hidden? The three persistent destinations are Today, Conversation and Preferences. All contain fictional example material. The visible banner, draft helper and owner view describe the local-preview boundary.

## Concrete decisions

- Today is the first screen and remains the first navigation item. Its schedule and focus are static examples; there are no scheduling mutations.
- Conversation is a draft-only writing surface. Text remains in the same textarea and in-memory state across every screen and presence change. Refresh clears it. There is no send, pause, start, grant, background-worker or session-creation action.
- Character, Compact and Hidden apply immediately to the optional companion bar only. Character reuses the original sprout asset; Compact is text; Hidden removes the bar. No mascot remains elsewhere in Hidden mode. Ordinary navigation and question access are unchanged.
- The full question explicitly belongs to Workers. Every entry reads **Open question in Workers**. It opens a native modal labeled as a fictional owner destination, with the entire question and no answer action. It never pretends to contact the actual Workers station. Close/Escape returns to the opener.
- Presence preferences and drafts use no localStorage, sessionStorage, cookies or backend. The page states their refresh lifetime. No simulated handoff/initiative/pause state from the older POC is brought into this slice.
- The layout keeps presence in the workspace flow, not a floating native or global overlay. On small screens the three navigation choices remain visible above content. Editable text is16px; user zoom is unrestricted.

## Grounding and assets

Sources inspected: Tend rebuild/design-system contracts; original portable POC App.jsx/styles; retained concept review and resolution; phone Today image; original generated sprout provenance. Reuse only the retained official-reference interpretations (Grok Bot, Dots, Mini/Pets), without new network research. The original POC remains untouched.

Geist and the unmodified sprout PNG are copied into this folder with their original checksums in manifest.json. index.html embeds both, styles and script as data/inline content. It has no runtime dependencies or external requests. The source files are readable and build.py can regenerate the portable artifact using Python standard library only. No custom SVG/emoji/ASCII substitute artwork.

## Verification and limits

`/opt/homebrew/bin/bun backlog/tendy-companion/experiment/verify.mjs` passes using the repository's already available Happy DOM. It checks all three destinations/modes, exact draft preservation including whitespace, full Workers question, modal focus return, and absence of network/storage/forms/submission APIs. This is a DOM logic check, not browser, responsive, native keyboard or visual approval. It installs nothing and is deliberately not named *.test.ts, so it does not alter Tend's ordinary test discovery.

Root CUA checklist:

1. At1440×1000 and375/390px, inspect Today in Character mode. No page-wide overflow or covered actions; fonts and source image render.
2. Open Conversation, type a multiline private example note. Navigate Today → Preferences, choose Compact, then Hidden, then Character. Return to Conversation each time; exact text remains and the same three navigation destinations work.
3. In Hidden mode, open the question from Today and Conversation. Full text is readable, Workers owns the destination, and Close/Escape returns keyboard focus to the exact opener. Nothing is answered or sent.
4. Keyboard-tab through nav, presence radios, note field and modal. Native radio arrow keys change the selection; all interactive targets remain legible on phone. Presence never becomes another required task.
5. Refresh only after recording the retention case; observe the clearly disclosed reset to Today/Character and empty draft.

Astra reviews source and root screenshots. Before those steps, this is a concrete reviewable prototype with logic checks, not a visually verified or production-ready feature. Actual Tend mounting, real conversation handoff, authority/persistence, station settings, native windows and animation remain out of scope.

## Open questions for later review

Does Today-first make the schedule easier to find than the older conversation-first POC? Is the extra companion bar useful when navigation already stays visible? Does the modal owner view make Workers ownership sufficiently clear without implying a production connection? These questions do not block this reversible experiment or require a new approval checkpoint.

## Serving

Root can use its existing private listener at:

`http://127.0.0.1:50175/@fs/Users/brianmeier/.codex/worktrees/2c4b/tend/backlog/tendy-companion/experiment/index.html`

Only the artifact path is supplied here; this agent has not opened or verified that URL. index.html also works as a self-contained local file. It needs no build server or application daemon; if the existing listener transforms HTML, its injected development scripts may be rejected by the artifact's network-blocking CSP. Prefer a raw static route/owned loopback server if that causes a visible error. Do not publish externally or modify the current audit runtime solely to host this preview.

## Final observed outcome

CUA and Astra scoped review completed. The draft, ordinary navigation and question remain available in every presence mode. Browser radio arrows, skip link, companion navigation, refresh lifetime and native dialog keyboard recovery were exercised. Actual Simulator Safari Q input stayed local and survived Hidden selection. The native clipped Close footer was repaired with a bounded reader plus nonshrinking footer, then captured and clicked successfully. IAB375×600 actual reading scroll157px preserves the44px Close target. Native internal panning was not established; no runtime, adoption, comprehension or accessibility-conformance claim. [Visual review](review.html), [scoped evidence](cua-verification.json), [Astra decision](astra-review.md).
