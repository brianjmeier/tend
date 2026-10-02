/**
 * The vocabulary of a station's own view, shared by both ends: the one
 * bound, and what `tend.view.tsx` may import.
 *
 * The six specifiers below are provided by the renderer at import time rather
 * than bundled into the view — the renderer's React has to be the view's React,
 * and the library has to be the same instance the region's provider is feeding.
 * The daemon synthesizes a module per specifier off this table
 * (`station-view.ts`), and the renderer publishes the matching namespaces under
 * the same symbols (`packages/renderer/src/stations/tend-view-runtime.ts`).
 *
 * A name a view imports that is not here fails at the bundler, naming the
 * symbol — the same contract a station importing an unknown name from `tend`
 * already gets. `packages/renderer/src/stations/tend-view-runtime.test.ts` refuses a name in this
 * table that its real renderer namespace does not have; the authored
 * namespace (`tend/kit`) is pinned in both directions, so it can neither
 * quietly promise nor hide something. `tend/ui` is gone (slice 6): a view
 * naming it fails at the bundler.
 */

/**
 * What a built view may weigh. Not a cap on anything a station *says* — the
 * data channel deliberately has none — but on generated code crossing a socket
 * whose bridge refuses a response over 1 MiB (`native/tend-shell/src/desktop/uds.rs`). Half of
 * that, so a view fails with a sentence naming its size rather than as a bridge
 * that went quiet.
 */
export const MAXIMUM_STATION_VIEW_BYTES = 512 * 1024

/** The recent immutable versions the daemon retains behind the view route;
 *  the renderer's per-href import cache lives for the app's lifetime. */
export const MAXIMUM_RECENT_STATION_VIEWS = 16

/** The §8 bundle route. Rust compile-reads this source and ratchets its bridge
 *  allowlist against the same shape (`native/tend-shell/src/desktop/uds.rs`). */
export const STATION_VIEW_ROUTE_PATTERN =
  "^/v1/views/([A-Za-z0-9][A-Za-z0-9_-]{0,79})/([A-Za-z0-9]+)$"

/**
 * The user's own component layer (amendment, 2026-08-13): an import
 * beginning with this alias resolves into the `ui` directory beside the
 * stations root — `~/.config/tend/ui/` in the ordinary layout. It is the
 * shared half of the §9 deal: what the copy affordance drops there is
 * owned once and imported by every station, instead of forked per
 * directory. Resolution, fingerprinting, and the missing-file refusal live
 * in `station-view.ts`; the transfer carries every shared file a view
 * reaches inside the tree under `.tend-ui/`, which resolution probes
 * first — so a remote station imports the alias the same way a local one
 * does.
 */
export const SHARED_UI_ALIAS = "@ui/"
/** The directory inside a transferred tree that carries the shared files a view reached. */
export const CARRIED_UI_DIRECTORY = ".tend-ui"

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
  "tend/settings",
  "tend/testing",
])

/**
 * The one module both halves of a station import (ST-08): `tend/kit`. A view
 * gets the whole kit; a controller — the station's own code, bundled by the
 * daemon — gets its pure half, board authoring (`boardActions` and the
 * helpers under it, `packages/kit/src/board-authoring/`), which carries no
 * React and no daemon state. Discovery externalizes it for the entry build
 * beside the daemon SDK, and the daemon synthesizes it off that half's own
 * namespace; a view piece named from a controller fails the build naming it.
 */
export const STATION_CONTROLLER_KIT_SPECIFIER = "tend/kit"

export const STATION_VIEW_MODULES: Readonly<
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
  /* The kit (page 2) — the ONE module a view imports (ledger 116, slice
     6): every value `packages/kit/src/index.ts` exports, pinned in both
     directions — the pieces and the view runtime (`useStationView`,
     `RegionIntake`…) alike; a view composes these and never a class of
     its own (h1 kit-first). */
  "tend/kit": Object.freeze([
    "classSource",
    "erSource",
    "mermaidClass",
    "mermaidEr",
    "readClassDiagram",
    "readEr",
    "reviseClass",
    "reviseEr",
    "BoardTabs",
    "Dock",
    "Banner",
    "Chip",
    "HeaderState",
    "CiMark",
    "ClockBusy",
    "Composer",
    "DefaultConversationFooter",
    "DefaultConversationActivity",
    "DefaultConversationInitialLoading",
    "DefaultConversationWidget",
    "readWidgetHeading",
    "readWidgetLine",
    "DefaultConversationToolBody",
    "Confirm",
    "EmptyState",
    "BOARD_CARD_DRAG_TYPE",
    "CARD_DROP_BOX",
    "cardKindType",
    "carriedCardOf",
    "carryCard",
    "FileEditor",
    "MarkdownPreview",
    "isMarkdownPath",
    "createFileEditorController",
    "draftKey",
    "memoryDraftStore",
    "webStorageDraftStore",
    "FOCUS_RING",
    "ICON_NAMES",
    "ageOf",
    "prettyJson",
    "ICONS",
    "INTAKE_WIDTH",
    "Icon",
    "IconButton",
    /* A program shown by its mark (Brian, 2026-09-23): the shipped marks by
       catalog id, the mark itself, the mark with its name as tooltip, and
       the fallbacks an authored program without a mark or name gets. */
    "PROGRAM_MARKS",
    "ProgramFace",
    "ProgramMark",
    "programMarkOf",
    "programNameOf",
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
    "LANDING_STEPS",
    "LandingBar",
    "LandingLegend",
    "LegacyModelSection",
    "LinkedCard",
    "Loader",
    "LOADER_SIZES",
    "MailTurn",
    "Menu",
    "ContextMenu",
    "MenuButton",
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
    "RegionRow",
    "RequestList",
    "Row",
    "RETIRED_TOKENS",
    "EMPTY_REGION_LAYOUT",
    "S2_DARK",
    "S2_FONTS",
    "S2_LIGHT",
    "S2_RADII",
    "S2_TYPE",
    "STATE_WORD",
    "Segmented",
    "SessionHeader",
    "SidebarRow",
    "SidebarSection",
    "StateChip",
    "StateDot",
    "StateWord",
    "StationRefusal",
    "StationSettings",
    "StationView",
    /* The day's grammar (Day A1): hours down a rail, a now-line in the
       accent, a band that holds Rows on it; positioned by instants and the
       rail's bounds, never a zone. */
    "HourRail",
    "TimeBand",
    "RAIL_HOUR_PX",
    "railHeightOf",
    "railOffsetOf",
    "railSpanOf",
    "SubagentCard",
    "SubagentDeck",
    "TOOLS",
    "Suggestion",
    /* A station's notices (Needs you): the bounds its presentation keeps to. */
    "NOTICES_MAX",
    "NOTICE_HEADLINE_MAX",
    "Toast",
    /* The time left on what ends by itself: a hairline that shrinks. */
    "TimeLeft",
    "Tip",
    "ToolGlyph",
    "ToolStrip",
    "Trace",
    "UserTurn",
    "SWATCHES",
    "TOOL_TITLE",
    "Wait",
    "ZoomPill",
    "cx",
    /* Carrying a row — the gesture behind a view's own filing and
       reordering (folders, decided). */
    "CARRY_SLOP_PX",
    "CarryGhost",
    "DropLine",
    "Grip",
    "useCarry",
    "tokenNameOf",
    "useDismiss",
    "useNonceRequest",
    "trapTabKey",
    "useOverlayFocus",
    "useRestoreFocus",
    "useWait",
    /* The kit's timers, for a view whose own wait (an Undo countdown)
       runs on the clock the tree stands, and for its test's manual one. */
    "TimersContext",
    "useTimers",
    "controlKey",
    "EMPTY_SELECTION",
    "Link",
    "LinkButton",
    "pickKey",
    "pruneSelection",
    "REFUSED_SILENTLY",
    "Refusal",
    "refusalOf",
    "pruneLayout",
    "restoreRegion",
    "tuckRegion",
    "evenLayout",
    "RegionActions",
    "RegionIntake",
    /* The program chooser's shared parts (AG-03): the picker a session
       starts from, and what it is built of. */
    "faceOfRow",
    "ProgramMenu",
    "ProviderModelMenu",
    "ProgramPicker",
    "ProgramTrigger",
    "PROVIDER_FIELD_LABEL",
    "PROVIDER_REFRESH_MS",
    "stateLineOf",
    "useProgramAvailability",
    "selectAll",
    /* The desk key that names a session (DK-09). */
    "sessionKey",
    "sessionOfKey",
    "Switch",
    "TendViewProvider",
    "titleOf",
    "useContextView",
    "useControls",
    /* Optimistic by default: a press shows the asked-for row at once and
       the snapshot settles it (backlog/optimistic-ui/audit.md). */
    "createIntents",
    "untilAnswered",
    "useIntents",
    "useDispatch",
    "useNow",
    "useRuntime",
    "useSelection",
    "useSessionAffordances",
    "useStationView",
    "readScreen",
    "useScreen",
    /* The menu's groups (R9): the composer's send key, the rules between
       verbs. */
    "isMenuSeparator",
    "menuGroups",
    "sendsOnEnter",
    /* A secret ask's masked answer, and the renderer's one follow-through:
       the device that answered opens the address the next ask carries. */
    "SecretField",
    "askFollowThrough",
    /* Board authoring (ST-08): Tend's placement, flowchart and Mermaid actions and
       the pure helpers under them — the half a station's controller is
       served too (STATION_CONTROLLER_KIT_SPECIFIER). */
    "boardActions",
    "boardTable",
    "readDestination",
    "readWholeBoard",
    "relativePlacement",
    "placeBeside",
    "mermaidFlowchart",
    "mermaidRoute",
    "flowchartSource",
    "reviseFlowchart",
  ]),
})
