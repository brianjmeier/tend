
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

import { STATION_VIEW_MODULES } from "../../../protocol/src/station-view-surface"
import * as TendKit from "../../../kit/src/index"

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
  "tend/kit": TendKit,
}

export const publishStationViewRuntime = (): void => {
  for (const specifier of Object.keys(STATION_VIEW_MODULES)) {
    const runtime = runtimes[specifier]
    if (runtime === undefined) continue
    Reflect.set(globalThis, Symbol.for(`tend.view.${specifier}`), runtime)
  }
}
