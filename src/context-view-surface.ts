/**
 * The vocabulary of a context's own view, shared by both ends: the filename,
 * the one bound, and what `tend.view.tsx` may import.
 *
 * The five specifiers below are provided by the renderer at import time rather
 * than bundled into the view — the renderer's React has to be the view's React,
 * and the library has to be the same instance the region's provider is feeding.
 * The daemon synthesizes a module per specifier off this table
 * (`context-view.ts`), and the renderer publishes the matching namespaces under
 * the same symbols (`ui/src/tend-view-runtime.ts`).
 *
 * A name a view imports that is not here fails at the bundler, naming the
 * symbol — the same contract a context importing an unknown name from `tend`
 * already gets. `context-view.test.ts` refuses a name in this table that the
 * real module does not have, so the list cannot quietly promise something that
 * is not there.
 */

/** The file a context writes its view in, beside `tend.context.ts`. */
export const contextViewFilename = "tend.view.tsx"

/**
 * What a built view may weigh. Not a cap on anything a context *says* — the
 * data channel deliberately has none — but on generated code crossing a socket
 * whose bridge refuses a response over 1 MiB (`src-tauri/src/uds.rs`). Half of
 * that, so a view fails with a sentence naming its size rather than as a bridge
 * that went quiet.
 */
export const MAXIMUM_CONTEXT_VIEW_BYTES = 512 * 1024

export const CONTEXT_VIEW_MODULES: Readonly<
  Record<string, readonly string[]>
> = Object.freeze({
  react: Object.freeze([
    "Children",
    "Component",
    "Fragment",
    "Profiler",
    "PureComponent",
    "StrictMode",
    "Suspense",
    "cloneElement",
    "createContext",
    "createElement",
    "createRef",
    "forwardRef",
    "isValidElement",
    "lazy",
    "memo",
    "startTransition",
    "use",
    "useActionState",
    "useCallback",
    "useContext",
    "useDebugValue",
    "useDeferredValue",
    "useEffect",
    "useId",
    "useImperativeHandle",
    "useInsertionEffect",
    "useLayoutEffect",
    "useMemo",
    "useOptimistic",
    "useReducer",
    "useRef",
    "useState",
    "useSyncExternalStore",
    "useTransition",
    "version",
  ]),
  "react/jsx-runtime": Object.freeze(["Fragment", "jsx", "jsxs"]),
  "react/jsx-dev-runtime": Object.freeze(["Fragment", "jsxDEV"]),
  "react-dom": Object.freeze(["createPortal", "flushSync", "version"]),
  "tend/ui": Object.freeze([
    "ActionButton",
    "AgentLine",
    "Artifact",
    "AwayNote",
    "Board",
    "Checkbox",
    "Chip",
    "DefaultContextView",
    "EmptyState",
    "PresentationStrip",
    "RegionTitle",
    "Select",
    "SessionActions",
    "SessionCard",
    "SessionList",
    "SessionState",
    "SessionTitle",
    "Stamp",
    "StatusNote",
    "TendViewProvider",
    "TextInput",
    "sessionStateOf",
    "useActions",
    "useContextView",
  ]),
})
