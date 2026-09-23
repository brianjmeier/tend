# UX-19 — a refusal toast wraps to the screen: before and after

Before is main `38243d8c` (the phone short toast: `09346d79`, below); after is `claude/ux-19-refusal-toast-wraps` (the
same main plus the kit change). Every frame was taken in headless Chromium
at device scale 1 (desktop, 1440×900) or 2 (phone, 390×844), light and dark
by the browser's colour scheme, which the app follows while its appearance
preference is System.

`capture-output.txt` holds the measured box of every toast shot, in page
pixels, with the verdict *inside the window* / *RUNS OFF the window*.

## Two surfaces

1. **The real app, the missing-pi revive refusal** (`*-01-missing-pi-resting.png`,
   `*-02-missing-pi-revive-refused.png`). An isolated world (the runbook's
   kit) lands a Worker on the fake pi through the UI, has one exchange, and
   the daemon is restarted with `pi` taken off its PATH. The conversation
   rests; **Revive** refuses. On main the refusal is
   *The agent program exited (127) before it could be probed. It said:
   …/program-adapters-v1/bin/pi: 18: exec: pi: not found* — main has no
   first-run program check, so the sentence is the adapter's, with the path
   in it (a token the wrap has to break). The desktop frames are the live
   harness at 1440; the phone frames are the phone gateway's page at 390,
   paired with a code.
   - Before, desktop: a 1425px pill with 7.5px to each edge — one line,
     just inside. Before, phone: the pill starts at −517px and most of the
     sentence is off screen.
   - After, desktop: 16px gutters, two lines (1408×52). After, phone: 16px
     gutters, five lines (358×112).
2. **The OpenCode revive refusal, in the kit alone** (`*-04-opencode-revive-refused-kit.png`).
   Main has no OpenCode program, so the tour's sentence cannot be produced
   by the app on main. These frames are the kit's `Toast` under the app's
   own compiled sheet in Chromium, the verbatim sentence from the tour's
   `capture-output.txt`, at 1440 and 390 — the same page the new gate
   `packages/kit/src/toast-wrap.gate.ts` (`bun run test:gate`; a real
   Chromium is a real binary) measures. Geist is not served
   into that page, so the fallback sans draws the words.
   - Before: 1653px wide at both widths; −107px off the desktop's left edge,
     −632px off the phone's.
   - After: 1408×52 on the desktop, 358×132 on the phone, 16px gutters.

## One short toast, unchanged

`*-desktop-*-03-short-toast.png`: **Split right** pressed until the pane is
too narrow — *Too narrow to split*. Before and after: 161.75×32 at x 639.125,
the same pill.

`*-phone-*-03-short-toast.png`: the phone gateway's page at 390, five images
handed to the composer's file input — the cap is four, so the fifth is
refused: *A prompt can carry at most four images.* Before and after:
295.23×32 at x 47.38, the same one-line pill. These four frames were taken
later than the rest, in fresh worlds: before is main `09346d79` (the
`Toast` and every caller of it are unchanged from `38243d8c`), after is this
branch.

## The kit sheet

`after-sheet-{light,dark}-05-toast-section.png`: the new section of
`visual.html?state=kit` / `kit-dark` — a short toast, a warning toast, a
long one at the sheet's width, and the long one in a 390px frame — a
390px content box with the pill centred in it, so the pill is the phone's
358×112 with 16px each side (`capture-output.txt`, the `sheet` lines).

## Files

- `before-desktop-light-01-missing-pi-resting.png`, `before-desktop-light-02-missing-pi-revive-refused.png`,
  `before-desktop-light-03-short-toast.png`, `before-desktop-light-04-opencode-revive-refused-kit.png`
- `before-desktop-dark-01-missing-pi-resting.png`, `before-desktop-dark-02-missing-pi-revive-refused.png`,
  `before-desktop-dark-03-short-toast.png`, `before-desktop-dark-04-opencode-revive-refused-kit.png`
- `before-phone-light-01-missing-pi-resting.png`, `before-phone-light-02-missing-pi-revive-refused.png`,
  `before-phone-light-03-short-toast.png`, `before-phone-light-04-opencode-revive-refused-kit.png`
- `before-phone-dark-01-missing-pi-resting.png`, `before-phone-dark-02-missing-pi-revive-refused.png`,
  `before-phone-dark-03-short-toast.png`, `before-phone-dark-04-opencode-revive-refused-kit.png`
- `after-desktop-light-01-missing-pi-resting.png`, `after-desktop-light-02-missing-pi-revive-refused.png`,
  `after-desktop-light-03-short-toast.png`, `after-desktop-light-04-opencode-revive-refused-kit.png`
- `after-desktop-dark-01-missing-pi-resting.png`, `after-desktop-dark-02-missing-pi-revive-refused.png`,
  `after-desktop-dark-03-short-toast.png`, `after-desktop-dark-04-opencode-revive-refused-kit.png`
- `after-phone-light-01-missing-pi-resting.png`, `after-phone-light-02-missing-pi-revive-refused.png`,
  `after-phone-light-03-short-toast.png`, `after-phone-light-04-opencode-revive-refused-kit.png`
- `after-phone-dark-01-missing-pi-resting.png`, `after-phone-dark-02-missing-pi-revive-refused.png`,
  `after-phone-dark-03-short-toast.png`, `after-phone-dark-04-opencode-revive-refused-kit.png`
- `after-sheet-light-05-toast-section.png`, `after-sheet-dark-05-toast-section.png`
- `capture-output.txt`
