/**
 * The renderer's half of the view handshake.
 *
 * A context's view is bundled by the daemon with React, the icons used by
 * `tend/ui`, and `tend/ui` itself left external — each one compiled to a read
 * of a global symbol. This module is what puts something at those symbols,
 * and it has to run before any view module is imported.
 *
 * Why globals rather than an import map: a view arrives as a blob module, and a
 * blob module cannot resolve a bare specifier. The alternative is an inline
 * `<script type="importmap">`, which would cost the whole webview
 * `script-src 'unsafe-inline'` — a far wider door than one symbol lookup.
 *
 * Why one React and not two: hooks live in a module-level dispatcher. A view
 * carrying its own copy would call `useState` on a dispatcher nothing ever set,
 * and every hook in every view would throw.
 */

import * as React from "react"
import * as ReactJsxRuntime from "react/jsx-runtime"
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime"
import * as ReactDom from "react-dom"
import {
  Archive,
  ArrowUpRight,
  Check,
  ChevronRight,
  Leaf,
  Mail,
  Pencil,
  Play,
  Send,
  Square,
  X,
} from "lucide-react"

import { CONTEXT_VIEW_MODULES } from "../../src/context-view-surface"
import * as TendUi from "./tend-ui"
import * as TendKit from "./kit"

/**
 * `jsxDEV`, guaranteed.
 *
 * Which JSX runtime a view is compiled against is the *daemon's* choice — Bun
 * picks `react/jsx-dev-runtime` unless it is bundling in production — and which
 * React the shell carries is the *renderer's*. React's production build exports
 * `jsxDEV` as `undefined`, so the two choices disagreeing is a view that builds
 * clean, ships, and dies on its first render with "jsxDEV is not a function" —
 * in an installed app only, which is the worst place to find out.
 *
 * So the renderer answers for `jsxDEV` itself when React does not. The two
 * differ only in the checking a development build adds; the element they build
 * is the same element.
 */
const jsxDevRuntime: Readonly<Record<string, unknown>> = {
  Fragment: ReactJsxRuntime.Fragment,
  jsxDEV:
    (ReactJsxDevRuntime as { readonly jsxDEV?: unknown }).jsxDEV ??
    ((
      type: Parameters<typeof ReactJsxRuntime.jsx>[0],
      props: Parameters<typeof ReactJsxRuntime.jsx>[1],
      key: Parameters<typeof ReactJsxRuntime.jsx>[2],
      isStaticChildren?: boolean,
    ) =>
      isStaticChildren === true
        ? ReactJsxRuntime.jsxs(type, props, key)
        : ReactJsxRuntime.jsx(type, props, key)),
}

const runtimes: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  react: React,
  "react/jsx-runtime": ReactJsxRuntime,
  "react/jsx-dev-runtime": jsxDevRuntime,
  "react-dom": ReactDom,
  "lucide-react": {
    Archive,
    ArrowUpRight,
    Check,
    ChevronRight,
    Leaf,
    Mail,
    Pencil,
    Play,
    Send,
    Square,
    X,
  },
  "tend/ui": TendUi,
  "tend/kit": TendKit,
}

/**
 * Publishes every namespace a view may import. Idempotent, and called before
 * each import rather than once at module load, so a view is never imported
 * against a half-set global.
 */
export const publishContextViewRuntime = (): void => {
  for (const specifier of Object.keys(CONTEXT_VIEW_MODULES)) {
    const runtime = runtimes[specifier]
    if (runtime === undefined) continue
    Reflect.set(globalThis, Symbol.for(`tend.view.${specifier}`), runtime)
  }
}
