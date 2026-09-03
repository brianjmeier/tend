/**
 * The vocabulary of a context's own view, shared by both ends: the one
 * bound, and what `tend.view.tsx` may import.
 *
 * The six specifiers below are provided by the renderer at import time rather
 * than bundled into the view — the renderer's React has to be the view's React,
 * and the library has to be the same instance the region's provider is feeding.
 * The daemon synthesizes a module per specifier off this table
 * (`context-view.ts`), and the renderer publishes the matching namespaces under
 * the same symbols (`ui/src/tend-view-runtime.ts`).
 *
 * A name a view imports that is not here fails at the bundler, naming the
 * symbol — the same contract a context importing an unknown name from `tend`
 * already gets. `ui/src/tend-view-runtime.test.ts` refuses a name in this
 * table that its real renderer namespace does not have; the two authored
 * namespaces (`tend/ui` and the lucide subset it draws with) are pinned in both
 * directions, so neither can quietly promise or hide something.
 */

/**
 * What a built view may weigh. Not a cap on anything a context *says* — the
 * data channel deliberately has none — but on generated code crossing a socket
 * whose bridge refuses a response over 1 MiB (`src-tauri/src/uds.rs`). Half of
 * that, so a view fails with a sentence naming its size rather than as a bridge
 * that went quiet.
 */
export const MAXIMUM_CONTEXT_VIEW_BYTES = 512 * 1024

/** The recent immutable versions the daemon retains behind the view route;
 *  the renderer's per-href import cache lives for the app's lifetime. */
export const MAXIMUM_RECENT_CONTEXT_VIEWS = 16

/** The §8 bundle route. Rust compile-reads this source and ratchets its bridge
 *  allowlist against the same shape (`src-tauri/src/uds.rs`). */
export const CONTEXT_VIEW_ROUTE_PATTERN =
  "^/v1/views/([A-Za-z0-9][A-Za-z0-9_-]{0,79})/([A-Za-z0-9]+)$"

/**
 * The user's own component layer (amendment, 2026-08-13): an import
 * beginning with this alias resolves into the `ui` directory beside the
 * contexts root — `~/.config/tend/ui/` in the ordinary layout. It is the
 * shared half of the §9 deal: what the copy affordance drops there is
 * owned once and imported by every context, instead of forked per
 * directory. Resolution, fingerprinting, and the missing-file refusal live
 * in `context-view.ts`; the transfer carries every shared file a view
 * reaches inside the tree under `.tend-ui/`, which resolution probes
 * first — so a remote context imports the alias the same way a local one
 * does.
 */
export const SHARED_UI_ALIAS = "@ui/"

/**
 * The vocabulary's complement: the daemon SDK a controller imports and a
 * view never may. Discovery externalizes these for the entry build; the
 * view build's fence refuses them by name. One list, so a third SDK entry
 * point cannot reach controllers while silently escaping the fence.
 */
export const DAEMON_SDK_SPECIFIERS: readonly string[] = Object.freeze([
  "tend",
  "tend/terminals",
  "tend/agents",
  "tend/testing",
])

export const CONTEXT_VIEW_MODULES: Readonly<
  Record<string, readonly string[]>
> = Object.freeze({
  react: Object.freeze([
    "Activity",
    "Children",
    "Component",
    "Fragment",
    "Profiler",
    "PureComponent",
    "StrictMode",
    "Suspense",
    "act",
    "cache",
    "cacheSignal",
    "captureOwnerStack",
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
    "useEffectEvent",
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
  "react-dom": Object.freeze([
    "createPortal",
    "flushSync",
    "preconnect",
    "prefetchDNS",
    "preinit",
    "preinitModule",
    "preload",
    "preloadModule",
    "requestFormReset",
    "unstable_batchedUpdates",
    "useFormState",
    "useFormStatus",
    "version",
  ]),
  "lucide-react": Object.freeze([
    "Archive",
    "ArrowUpRight",
    "Check",
    "ChevronRight",
    "Leaf",
    "Mail",
    "Pencil",
    "Play",
    "Send",
    "Square",
    "X",
  ]),
  "tend/ui": Object.freeze([
    "ActionButton",
    "CardShell",
    "CardStack",
    "Chip",
    "ChipRow",
    "DefaultContextView",
    "Disclosure",
    "EMPTY_SELECTION",
    "EmptyState",
    "ExternalLink",
    "GroupedSections",
    "IconActionButton",
    "RegionActions",
    "RegionAdd",
    "RegionIntake",
    "REFUSED_SILENTLY",
    "RegionFrame",
    "RegionTitle",
    "Refusal",
    "Row",
    "Section",
    "SectionLabel",
    "SessionActions",
    "SessionCard",
    "SessionList",
    "SessionMail",
    "SessionRow",
    "SessionState",
    "SessionStatusGlyph",
    "SessionTitle",
    "SkeletonCard",
    "Stack",
    "Stamp",
    "StatusNote",
    "Switch",
    "TendLoader",
    "TendViewProvider",
    "TreeStack",
    "attentionToneOf",
    "chipsThatFit",
    "controlKey",
    "frameTone",
    "isCriticalFrameKind",
    "pickKey",
    "pruneSelection",
    "refusalOf",
    "selectAll",
    "titleOf",
    "tokens",
    "treeOf",
    "useContextView",
    "useControls",
    "useDispatch",
    "useSelection",
    "useSessionAffordances",
    "useSessionIndex",
  ]),
  /* The Stage 2 kit (page 2): every value `ui/src/kit/index.ts` exports,
     pinned in both directions like `tend/ui` — a view composes these and
     never a class of its own (h1 kit-first). */
  "tend/kit": Object.freeze([
    "BoardTabs",
    "Dock",
    "Banner",
    "Chip",
    "CiMark",
    "ClockBusy",
    "Composer",
    "Confirm",
    "EmptyState",
    "FOCUS_RING",
    "ICON_NAMES",
    "ageOf",
    "ICONS",
    "INTAKE_WIDTH",
    "Icon",
    "IconButton",
    "InboxRow",
    "Intake",
    "IntakeChoice",
    "IntakeField",
    "IntakeGrid",
    "IntakeInput",
    "IntakeText",
    "Island",
    "IslandKey",
    "IslandRule",
    "IslandSwatch",
    "IslandVerb",
    "Kbd",
    "LinkedCard",
    "Loader",
    "Menu",
    "NavArrows",
    "OptionCard",
    "Palette",
    "PHONE_STRIP_BOTTOM",
    "PHONE_STRIP_MORE",
    "PHONE_STRIP_TOOLS",
    "PageHeader",
    "PaletteRow",
    "PaneTab",
    "PaneTabs",
    "Plate",
    "PrRow",
    "Presence",
    "Press",
    "Prose",
    "Row",
    "S2_DARK",
    "S2_FONTS",
    "S2_LIGHT",
    "S2_RADII",
    "S2_TYPE",
    "STATE_WORD",
    "SessionHeader",
    "SidebarRow",
    "SidebarSection",
    "StateChip",
    "StateDot",
    "StateWord",
    "SubagentCard",
    "TOOLS",
    "Toast",
    "ToolGlyph",
    "ToolStrip",
    "Trace",
    "UserTurn",
    "SWATCHES",
    "TOOL_TITLE",
    "ZoomPill",
    "cx",
    "isHollow",
    "tokenNameOf",
    "useDismiss",
  ]),
})
