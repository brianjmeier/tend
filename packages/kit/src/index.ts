
export { cx } from "./cx"
export { Desk, type BoardAim, type DeskAim, type DeskSurfaceProps } from "./desk"
export type { DeskFilesPort } from "./desk-files"
export {
  CARRY_SLOP_PX,
  CarryGhost,
  DropLine,
  Grip,
  useCarry,
  type Carry,
  type CarryDrop,
  type CarryTarget,
  type CarryZone,
  type GripProps,
} from "./carry"
export { Icon, ICON_NAMES, ICONS, PROGRAM_MARKS, ProgramFace, ProgramMark, programMarkOf, programNameOf, type ProgramIdentity, ToolGlyph, type AskKind, type ConversationAnswer, type ConversationAsk, type ConversationAskOption, type ConversationQuestion, type ConversationQuestionAnswer, type IconName, type QuestionKind, type ToolName } from "./icons"
export { ageOf } from "./age"
export { TimersContext, useTimers, type KitTimers } from "./clock"
export { IdsContext, useMintId } from "./ids"
export { readScreen, useScreen, type Screen, type ScreenKind } from "./screen"
export {
  EMPTY_REGION_LAYOUT,
  RegionRow,
  evenLayout,
  pruneLayout,
  restoreRegion,
  tuckRegion,
  type DeskRegion,
  type RegionLayout,
} from "./regions"
export {
  BOARD_CARD_DRAG_TYPE,
  CARD_DROP_BOX,
  cardKindType,
  carriedCardOf,
  carryCard,
  type CarriedCard,
} from "./board-card"
export { ClockBusy, Loader, Wait, useWait, LOADER_SIZES, type LoaderPhase, type LoaderSize, type WaitOptions, type WaitPhase } from "./loader"
export {
  Chip,
  CiMark,
  FOCUS_RING,
  IconButton,
  Kbd,
  STATE_WORD,
  Press,
  Segmented,
  StateDot,
  StateWord,
  type ChipTone,
  type DotState,
  type LifeState,
  type PressKind,
} from "./primitives"
export { Tip } from "./tip"
export {
  EmptyState,
  LANDING_STEPS,
  LandingBar,
  LandingLegend,
  LinkedCard,
  Plate,
  PrRow,
  Row,
  SidebarRow,
  SidebarSection,
  StateChip,
  SubagentCard,
  SubagentDeck,
  type AgeTone,
  type DeckGlance,
  type InsideRow,
  type PrFact,
  type RowChip,
  type RowProps,
  type StepTone,
} from "./rows"
export { StationView, type StationRender } from "./station-view"
export { HourRail, RAIL_HOUR_PX, TimeBand, railHeightOf, railOffsetOf, railSpanOf, type RailBounds, type RailSpan } from "./time-rail"
export { RequestList, prettyJson, type RequestListRow } from "./request-list"
export { HeaderState, NavArrows, PageHeader, PaneTab, PaneTabs, SessionHeader, type HeaderStateAction, type HeaderStateProps, type PaneNav, type RefChip, type TabKind } from "./panes"
export { INTAKE_WIDTH, Intake, IntakeChoice, IntakeField, IntakeGrid, IntakeInput, IntakeText } from "./intake"
export { trapTabKey, useDismiss, useOverlayFocus, useRestoreFocus } from "./use-dismiss"
export { useNonceRequest, type NonceRequest } from "./nonce-request"
export { sessionKey, sessionOfKey } from "./session-key"
export { FileEditor, type FileEditorCue, type FileEditorFind, type FileEditorReveal, type FileEditorStatus } from "./file-editor"
export { MarkdownPreview, isMarkdownPath } from "./markdown-preview"
export {
  createFileEditorController,
  draftKey,
  memoryDraftStore,
  webStorageDraftStore,
  type CompletionItem,
  type CompletionReply,
  type CompletionRequest,
  type DraftRecord,
  type DraftStore,
  type FileEditorController,
  type FileEditorProvenance,
  type FileEditorResource,
  type FileEditorShare,
  type FileEditorState,
  type FileEditorTransport,
  type FilePosition,
  type FileRange,
  type SaveOutcome,
  type SavedFile,
} from "./file-editor-model"
export { Composer, FoldedHeading, FoldedTurn, OptionCard, Prose, sendsOnEnter, Trace, TurnTime, UserTurn, type TraceKind } from "./chat"
export { CodePreview, ToolOutput } from "./code-preview"
export { CodeModeTool, CodeModeToolBody, codeModeRunOf, type CodeModeOutcome, type CodeModeRun, type CountedCall } from "./code-mode"
export { SecretField, SignInLink, type SignInAddress } from "./secret-field"
export { StationRefusal, StationSettings } from "./station-settings"
export { askFollowThrough, useAskFollowThrough, type AskFollowThrough } from "./ask-follow-through"
export {
  DefaultConversationFooter,
  DefaultConversationActivity,
  DefaultConversationInitialLoading,
  DefaultConversationWidget,
  DefaultConversationToolBody,
  DefaultConversationTool,
  DefaultConversationToolHeading,
  type ConversationToolHeadingProps,
  type ConversationToolFacts,
  type ConversationToolBodyProps,
  type ConversationToolDiffProps,
  type ConversationPresentation,
  type ConversationFooterProps,
  type ConversationActivityProps,
  type ConversationInitialLoadingProps,
  type ConversationWidgetProps,
  type ConversationChip,
} from "./conversation"
export {
  Banner,
  type BannerAction,
  Confirm,
  Menu,
  Palette,
  PaletteRow,
  Suggestion,
  Toast,
  isMenuSeparator,
  menuGroups,
  type MenuEntry,
  type MenuItem,
  type MenuPicks,
  type MenuSeparator,
  type MenuTitle,
  type LabelPart,
  type PaletteRowProps,
  type PaletteSection,
} from "./overlays"
export { ContextMenu, MenuButton } from "./menu-button"
export { TimeLeft, type Stand } from "./time-left"
export {
  BoardTabs,
  Dock,
  Island,
  IslandKey,
  IslandRule,
  IslandSwatch,
  IslandVerb,
  PHONE_STRIP_BOTTOM,
  PHONE_STRIP_MORE,
  PHONE_STRIP_TOOLS,
  Presence,
  SWATCHES,
  TOOL_TITLE,
  TOOLS,
  ToolStrip,
  ZoomPill,
  type BoardPill,
  type SwatchName,
} from "./board"
export {
  createIntents,
  untilAnswered,
  useIntents,
  type IntentLedger,
  type IntentOutcome,
  type Intents,
  type IntentState,
  type Projection,
} from "./intents"
export {
  controlKey,
  EMPTY_SELECTION,
  Link,
  LinkButton,
  pickKey,
  pruneSelection,
  REFUSED_SILENTLY,
  Refusal,
  refusalOf,
  RegionActions,
  RegionIntake,
  selectAll,
  Switch,
  TendViewProvider,
  titleOf,
  useStationView,
  useContextView,
  useControls,
  useDispatch,
  useNow,
  useRuntime,
  useSelection,
  useSessionAffordances,
  type CommandCenterMode,
  type CommandCenterSection,
  type CommandCenterItem,
  type ControlState,
  type Controls,
  type DeskProps,
  type IntakePrefill,
  type IntakeRequest,
  type RegionOpenRequest,
  type RegionStart,
  type LinkVariant,
  type RegionProps,
  type RegionStage,
  type Selection,
  type SelectionGesture,
  type SelectionState,
  type SessionAffordances,
  type SessionAtMail,
  type SessionCompose,
  type SessionOpenOptions,
  type SessionOpening,
  type TendViewRuntime,
  type BoardAddress,
  type BoardFocus,
  type FrameKind,
  type TendBoardStation,
  type TendBoardMachinePin,
  type TendBoardSession,
  type TendStationAction,
  type TendMailboxPage,
  type TendSessionMessage,
} from "./view"
export {
  RETIRED_TOKENS,
  S2_DARK,
  S2_FONTS,
  S2_LIGHT,
  S2_RADII,
  S2_TYPE,
  tokenNameOf,
  type S2ColourName,
} from "./tokens"

export type { StationPresenter, StationPresentation, StationNavigationRow, StationSessionGroup, StationSearchRow, StationSearchSection, StationSearchPreview, StationSearchVerb, ContextMenuAction, ContextMenuEntry, ContextMenuOpening, StationNotice, RelatedSession } from "../../protocol/src/presentation"
export { NOTICE_HEADLINE_MAX, NOTICES_MAX } from "../../protocol/src/presentation"
export { readWidgetHeading, readWidgetLine, type WidgetHeading, type WidgetLine, type WidgetReading } from "./widget-lines"
export { pinActions } from "./pin-actions"
export {
  blocking,
  boardActions,
  boardTable,
  classSource,
  erSource,
  flowchartSource,
  mermaidEr,
  mermaidClass,
  mermaidFlowchart,
  mermaidRoute,
  occupiedBy,
  placeBeside,
  readDestination,
  readWholeBoard,
  relativePlacement,
  readEr,
  readClassDiagram,
  reviseEr,
  reviseClass,
  reviseFlowchart,
  type ErEntity,
  type ClassGraph,
  type ClassNode,
  type ClassRelation,
  type ClassRevisionSummary,
  type ErGraph,
  type ErInput,
  type ErRead,
  type ErRelationship,
  type ErRevisionSummary,
  type FlowchartInput,
  type Obstacle,
  type PlacementSide,
  type RelativePlacementInput,
  type RevisionInput,
  type RevisionSummary,
  type TableCell,
  type TableInput,
} from "./board-authoring"
export { BOARD_MAX_OPS_PER_PATCH, boardArrowRoute } from "../../boards/src/board-geometry"
export { boardArrowLabel, boardShapeBounds, type BoardArrowLabel, type BoardBounds } from "../../boards/src/board-layout"
export {
  faceOfRow,
  ProgramMenu,
  ProgramPicker,
  ProgramTrigger,
  PROVIDER_FIELD_LABEL,
  PROVIDER_REFRESH_MS,
  stateLineOf,
  useProgramAvailability,
  type ProgramAvailability,
  type ProgramMenuTimers,
} from "./program-menu"
export { ProviderModelMenu } from "./provider-model-menu"
export { LegacyModelSection } from "./legacy-model-section"
export {
  EMPTY_FILTER,
  EMPTY_STORED_FILTER,
  filterCommandCenter,
  filterCount,
  filterOption,
  filterWords,
  isDefaultFilter,
  isFiltering,
  matchFilter,
  narrowsItems,
  sameFilter,
  searchTerms,
  searchText,
  type Filter,
  type FilterAdapter,
  type FilterChoice,
  type FilterClause,
  type FilterFacet,
  type FilterMatching,
  type FilterOption,
  type FilterWord,
  type PageFilterStore,
  type StoredFilter,
} from "./filters"
export { FilterReadout, FiltersButton, usePageFilter, type PageFilter, type PageFilterOpening } from "./filters-view"
