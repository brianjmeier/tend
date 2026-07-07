# TICKET-026: Migrate the frontend to Tailwind CSS v4

**Status:** ✅ DONE 2026-07-07 on branch `claude/tailwind-v4-migration` (7 commits `c347b30`→`8c8f9bb`, unpushed). Full utilities everywhere via a bun build step (Tailwind v4.3.2, no preflight, theme-aware `@theme`); `styles/base.css` reduced 3849→1149 lines (token/theme/reset/keyframes/geometry + the `.ui-*`/`.vs-*` agent-vocabulary exception). Migrated by 6 Opus subagents chunk-by-chunk (sidebar → panes → context → session → statusbar/modals → primitives cleanup), each verified computed-style + 3-theme + behavior pixel-identical to the captured baseline. All landmines handled: ratchets re-pointed at source; JS class-hooks → `data-*`; `styles.css` is a generated artifact compiled by `build.rs`. Gates: node 534/534, boundary clean, real cargo build green (deterministic CSS).
**Label:** P2 (hardening / DX — not blocking daily use)
**Area:** app (`app/styles.css`, `app/index.html`, `app/main.js`), build (`src-tauri/build.rs`, `package.json`, `scripts/qc-server.mjs`)
**Depends on:** ticket 025 (elements model) merged — the current class set is the migration surface.
**Relates to:** `src/design-tokens.test.mjs` (the token ratchet), `src/tend-tauri-scaffold.test.mjs` (the UI-contract ratchet) — both are load-bearing and both are directly impacted (see Landmines).
**Created:** 2026-07-06

## Summary

Migrate Tend's hand-written, tokenized, semantic stylesheet (`app/styles.css`, ~3,850 lines) to **Tailwind CSS v4** (latest; installed 4.3.2). Brian's two locked decisions:

1. **Integration = a build step via bun.** Tailwind v4 compiles a source CSS → generated `app/styles.css`, wired into the existing bun/`build.rs` pipeline (which already bundles the extension + CLI). This overturns the app's deliberate **no-build frontend** (today `index.html` links `styles.css` directly; `frontendDist: "../app"` embeds the folder as-is; `package.json` has zero frontend deps). After this, `styles.css` is a GENERATED artifact — the source of truth moves to a `*.src.css` + the utility classes in markup/JS.
2. **Migration style = full utilities everywhere.** Rewrite every `class=`/`className` — including the hundreds of JS `el()`/`createElement`/`className = "..."` sites in `main.js` (~5,200 lines) — into utility classes. Highest-fidelity Tailwind result; highest churn + regression risk.

## Why paused / open question

The current CSS is already a closed-world token system (`--border`, `--space-2`, `--radius-md`, Radix scales, shadcn semantic layer) enforced by `design-tokens.test.mjs` — i.e. it already does most of what Tailwind's `@theme` provides. The migration buys utility-class ergonomics and ecosystem familiarity at the cost of a frontend build step + very large, risky mechanical churn across `main.js`. Worth a gut-check on ROI before committing the effort.

## Plan (3 phases)

**Phase 0 — Build foundation + IDENTICAL baseline (do NOT delegate; a wrong foundation wastes all downstream work).**
- `bun add -D tailwindcss @tailwindcss/cli` (v4).
- Source file (e.g. `app/styles.src.css`): `@import "tailwindcss";` + `@theme { … }` reproducing every token, + the 3 themes as `[data-theme="…"]` value overrides so generated utilities follow the runtime theme switch.
- Reconcile Tailwind **preflight** against the app's existing reset (keep one; two resets will shift layout).
- Wire the compile into `build.rs` (a new step alongside the extension/CLI bun bundles), `package.json` (`app:build`/`app:dev`), and `scripts/qc-server.mjs` (it serves `app/` as-is — needs pre-compiled output or compile-on-serve).
- Gate: app renders **pixel-identical** with Tailwind wired but BEFORE any class is migrated. This is the de-risking checkpoint.

**Phase 1 — Reference chunk + selector convention (do NOT delegate).**
- Establish the JS-hook convention: `data-*` attributes for `querySelector` hooks, utilities for styling (see Landmine 1).
- Migrate ONE chunk end-to-end (suggest the **sidebar**): utilities in markup + JS, `data-*` hooks, update `main.js` selectors, rewrite the scaffold pins for that chunk, browser-QC. This is the reference pattern subagents copy.

**Phase 2 — Fan out the rest to subagents (serialized on `main.js`).**
Chunks: workspace/panes, session tile + terminal, context tile, composer, modals (remote/context/watch), statusbar, dropdowns, board overlay, review/docs panels, agent-authored UI surfaces (ticket 018 `.vs-*`). Each subagent: classes→utilities + `data-*` hooks, update selectors, update scaffold pins, browser-QC. **`main.js`/`styles.src.css`/the scaffold test are shared — ONE owner at a time** (the 024 rule). Fix any bad design/bugs caught en route.

## Landmines (the non-obvious cost — discovered while scoping)

1. **Class names double as JS selectors.** `main.js` does `querySelector(".sb-context")`, `closest(".ctx-tile")`, `querySelector(".new-session-cta")`, etc. Full-utility styling deletes those semantic classes, so every hook must move to a `data-*` attribute (or a kept hook class). This roughly doubles the per-chunk work and is the top regression risk.
2. **`design-tokens.test.mjs` is a closed-world ratchet** that (a) requires the exact Radix scales + shadcn semantic names in the leading `:root` block, and (b) asserts NO color literal / gradient / glow / `999px`/`--pill` / non-black `rgba` / `backdrop-filter` exists **anywhere in `styles.css`**. Tailwind's generated output + preflight will trip several of these (utilities carry raw values; preflight has its own resets). The ratchet must be re-pointed at the SOURCE tokens (not generated output) and/or taught Tailwind's layer structure — non-trivial. It also pins button variants (`.btn.primary/.danger`) and xterm-chrome-from-tokens; those must survive.
3. **Preflight vs the app reset** — two resets will change rendering; pick one.
4. **Theme rig** — 3 themes (`slate`/`porcelain`/`graphite`) via `[data-theme]` overriding token VALUES at runtime; `theme-boot.js` applies before first paint, `main.js` persists `tend.theme`, `⌘T` cycles. `@theme` tokens must emit CSS variables that the `[data-theme]` blocks override so utilities re-resolve per theme. Terminals stay dark in every theme (`--term-bg`).
5. **`tend-tauri-scaffold.test.mjs` pins ~250 semantic classes + ids** as the UI contract. Full-utility migration invalidates most class pins; rewrite toward `data-*` hooks + ids + behavioral/structural pins. Large, careful test rewrite.
6. **`styles.css` becomes generated** — remove it from hand-edit workflows; source of truth is the `.src.css` + markup. Update any docs/CLAUDE notes that say "edit styles.css".
7. **QC + build coupling** — `qc-server.mjs`, `app:dev`, and `frontendDist` embedding all assume a static `styles.css`; all need the compile step.

## Definition of done
All gates green (`npm test` incl. both ratchets reworked, `bun test`, `cargo test`, boundary scan); browser QC of every chunk (no visual regression, themes still switch, terminals attach); the compile is wired into `app:build`/`app:dev`/`build.rs`/qc-server; `styles.css` is generated and git-ignored-or-committed-as-artifact per a decision made in Phase 0.
