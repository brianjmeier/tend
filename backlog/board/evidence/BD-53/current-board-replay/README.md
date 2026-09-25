# BD-53 on the repaired board stack

Fresh production-harness captures from the BD-53 replay atop the repaired
BD-27 and BD-58 branches. Chromium used the phone page's CSP. The desktop
viewport was 1440 × 1000; the touch iPad-sized viewport was 1024 × 1366.
Each screenshot was taken after the actual Mermaid drawing reached `drawn`.

| Diagram | Dark desktop | Dark iPad-sized touch |
| --- | --- | --- |
| Event Modeling | [Screenshot](eventmodeling-desktop-dark.png) | [Screenshot](eventmodeling-ipad-dark.png) |
| Kanban | [Screenshot](kanban-desktop-dark.png) | [Screenshot](kanban-ipad-dark.png) |
| Venn | [Screenshot](venn-desktop-dark.png) | [Screenshot](venn-ipad-dark.png) |

The 107-case Chromium gate passed, including eight light/dark tests of text
against its rendered backing, hostile sources, secured keys, CSP, and lazy
desktop/phone chunks. Focused board, kit, renderer and daemon tests, types,
dependency boundaries, mobile and sidecar builds also passed locally.
Fresh fixture 13 desktop/iPad captures and BD-58 Ends desktop/iPad/phone
captures passed as well; representative PNGs were byte-identical to the
repaired branch before BD-53.

Against the combined board branch before BD-53, compiled Linux daemon size
is **87,537,120 → 88,983,008 bytes** (+1,445,888; **1.652%**). Both builds
used Bun 1.4.2, a fresh `build:mobile`, the normal `build:sidecar`, then the
same `Bun.build` sidecar entry, `embeddedPhoneAppPlugin`, minification, no
sourcemap and `bun-linux-x64-baseline` target. The 1% ceiling is 88,412,491
bytes, so this is 570,517 bytes over. After the stroke, mount-ID and parse
serialization repairs, the Linux `.mjs` grew from 6,209,226 to 7,652,960
bytes and stays below
its separate 8 MiB bound. The sidecar
build uses `tooling/build/embedded-phone-app.ts` to Brotli-compress and
base64-embed every phone asset, so browser-only Mermaid code grows the
daemon artifact. This replay changes no packaging.

The dark Venn set labels pass the measured AA text gate. A follow-up
Chromium test measures its actual outline stroke against the rendered dark
paper and requires the 3:1 nontext contrast ratio; the generic SVG paint
pass now brings the outlines above that threshold. Brian accepted the measured
1.652% Linux daemon growth on 2026-09-25 as a documented exception to the
original 1% criterion, retaining the embedded phone assets for same-origin,
Mac-off use. The daemon source bundle remains below its separate 8 MiB cap.
The [local real-agent try-it](../local-gemma-try-it/README.md) is complete:
Pi with an installed Ollama model called `boardMermaid`, read the source back,
and the production Chromium canvas drew that source.

## 2026-09-25 merged-base gate

BD-53 was replayed after merged BD-58 on `main@11ce20b34`; all 31 commits
are patch-equivalent by `git range-diff`. Two Mermaid documentation fixtures
had surplus blank lines at EOF; this replay removes those lines so the full
PR diff passes `git diff --check` without changing their diagrams.

- Renderer board tests: **536 pass / 0 fail**. Focused board, kit and daemon
  Mermaid/board tests: **148 pass / 0 fail**.
- Full TypeScript types and dependency/runtime boundaries: pass.
- Socket-enabled local integration gate's ordinary cases: **62 pass / 8
  expected skips / 0 fail**. With `TEND_CHROMIUM` pointing at the installed
  Playwright Chromium, the Mermaid visual/security gate separately passed
  **107 / 0**, including every type, hostile sources, CSP, chunk boundaries,
  lazy loading and the phone editor. The first integrated run reached the
  visual gate without `TEND_CHROMIUM` and stopped solely on its missing
  browser-path prerequisite.
- Desktop, mobile and sidecar builds: pass. The current sidecar's Linux daemon
  source bundle is 7,653,088 B, below the separate 8 MiB cap.

GitHub Actions cannot start runners for this repository; these local checks
are the merge gate.
