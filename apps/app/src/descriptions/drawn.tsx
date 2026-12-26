import { createLibrary } from "@openuidev/react-lang";

import {
  Do,
  KIT_ROOT,
  TENDS_OWN,
  type PartName,
  type Writer,
} from "../../../../packages/kit/src/index";
import { DrawnBadge } from "./parts/badge/badge";
import { DrawnBanner } from "./parts/banner/banner";
import { DrawnBoard } from "./parts/board/board";
import { DrawnBusy } from "./parts/busy/busy";
import { DrawnCard, DrawnNote } from "./parts/card/card";
import { DrawnChoice } from "./parts/choice/choice";
import { DrawnColumn } from "./parts/column/column";
import { DrawnCombobox } from "./parts/combobox/combobox";
import { DrawnComment } from "./parts/comment/comment";
import { DrawnConfirm } from "./parts/confirm/confirm";
import { DrawnDecision } from "./parts/decision/decision";
import { DrawnAsk } from "./parts/ask/ask";
import { DrawnEmpty } from "./parts/empty/empty";
import { DrawnFile } from "./parts/file/file";
import { DrawnFolderField } from "./parts/folderfield/folderfield";
import { DrawnHold } from "./parts/hold/hold";
import { DrawnKeyField } from "./parts/keyfield/keyfield";
import { DrawnLabel } from "./parts/label/label";
import { DrawnListField } from "./parts/listfield/listfield";
import { DrawnMachines } from "./parts/machines/machines";
import { DrawnMenu } from "./parts/menu/menu";
import { DrawnMeter } from "./parts/meter/meter";
import { DrawnNeed } from "./parts/need/need";
import { DrawnNumberField } from "./parts/numberfield/numberfield";
import { DrawnOverlay } from "./parts/overlay/overlay";
import { DrawnPicker } from "./parts/picker/picker";
import { DrawnPiece } from "./parts/piece/piece";
import { DrawnPlot } from "./parts/plot/plot";
import { DrawnPress } from "./parts/press/press";
import { DrawnReadField } from "./parts/readfield/readfield";
import { DrawnReading } from "./parts/reading/reading";
import { DrawnCited, DrawnFact } from "./parts/fact/fact";
import { DrawnRecord } from "./parts/record/record";
import { DrawnSays } from "./parts/says/says";
import { DrawnSection } from "./parts/section/section";
import { DrawnSheet } from "./parts/sheet/sheet";
import { DrawnSketch } from "./parts/sketch/sketch";
import { DrawnStack } from "./parts/stack/stack";
import { DrawnSwitch } from "./parts/switch/switch";
import { DrawnTab } from "./parts/tab/tab";
import { DrawnTabs } from "./parts/tabs/tabs";
import { DrawnTerminal } from "./parts/terminal/terminal";
import { DrawnText } from "./parts/text/text";
import { DrawnTextField } from "./parts/textfield/textfield";
import { DrawnTie } from "./parts/tie/tie";
import { DrawnGarden } from "./parts/garden/garden";
import { DrawnTip } from "./parts/tip/tip";
import { DrawnTitle } from "./parts/title/title";
import { DrawnWordmark } from "./parts/wordmark/wordmark";
import { DrawnToast } from "./parts/toast/toast";
import { DrawnShell } from "./parts/shell/shell";
import { DrawnSidebar } from "./parts/sidebar/sidebar";
import { DrawnBar } from "./parts/bar/bar";
import { DrawnGardens } from "./parts/gardens/gardens";
import { DrawnHome } from "./parts/home/home";
import { DrawnPath } from "./parts/path/path";
import { DrawnHead } from "./parts/head/head";
import { DrawnJump } from "./parts/jump/jump";
import { DrawnTalks } from "./parts/talks/talks";
import { DrawnTalkPage } from "./parts/talkpage/talkpage";
import { DrawnOut } from "./parts/out/out";
import { DrawnDetails } from "./parts/details/details";
import { DrawnHolds } from "./parts/holds/holds";
import { DrawnRunning } from "./parts/running/running";
import { DrawnTheme } from "./parts/theme/theme";
import { DrawnSteps } from "./parts/steps/steps";
import { DrawnOpen } from "./parts/open/open";
import { DrawnOutlet } from "./parts/outlet/outlet";
import { DrawnSourceMark } from "./parts/sourcemark/sourcemark";
import { DrawnQrCode } from "./parts/qrcode/qrcode";
import { DrawnCodeLine } from "./parts/codeline/codeline";
import { DrawnTimeField } from "./parts/timefield/timefield";
import { DrawnMomentField } from "./parts/momentfield/momentfield";
import { DrawnLongText } from "./parts/longtext/longtext";
import { DrawnFolderPick } from "./parts/folderpick/folderpick";
import { DrawnMenuNote } from "./parts/menunote/menunote";
import { DrawnMenuCheck } from "./parts/menucheck/menucheck";
import { DrawnMenuGroup } from "./parts/menugroup/menugroup";
import { DrawnProgramMark } from "./parts/programmark/programmark";
import { DrawnRouteField } from "./parts/routefield/routefield";
import { DrawnMarkdown } from "./parts/markdown/markdown";
import { DrawnTable } from "./parts/table/table";
import { DrawnChart } from "./parts/chart/chart";
import { DrawnGraph } from "./parts/graph/graph";
import { DrawnExplain } from "./parts/explain/explain";
import {
  DrawnDiagram,
  DrawnEdge,
  DrawnEntity,
  DrawnGroup,
  DrawnLook,
  DrawnNode,
  DrawnPin,
  DrawnTendyNode,
} from "./parts/diagram/diagram";
import { DrawnCode } from "./parts/code/code";
import { DrawnCompare, DrawnSide } from "./parts/compare/compare";
import { DrawnBranch, DrawnBranches } from "./parts/branches/branches";
import { DrawnSplit } from "./parts/split/split";
import { DrawnItem, DrawnRecords } from "./parts/records/records";
import { DrawnRegions } from "./parts/regions/regions";
import { DrawnComments } from "./parts/comments/comments";
import { DrawnConversation } from "./parts/conversation/conversation";
import { DrawnMore } from "./parts/more/more";
import { DrawnSettingRow } from "./parts/settingrow/settingrow";
import { DrawnGardenSettings } from "./parts/gardensettings/gardensettings";
import { DrawnSettingsPage } from "./parts/settingspage/settingspage";
import { DrawnSignInsSection } from "./parts/signinssection/signinssection";
import { DrawnSecretsSection } from "./parts/secretssection/secretssection";
import { DrawnSafetySection } from "./parts/safetysection/safetysection";
import { DrawnGardensSection } from "./parts/gardenssection/gardenssection";
import { DrawnMachinesSection } from "./parts/machinessection/machinessection";
import { DrawnPhoneSection } from "./parts/phonesection/phonesection";
import { DrawnLookSection } from "./parts/looksection/looksection";
import { DrawnUpdatesSection } from "./parts/updatessection/updatessection";
import { DrawnJobSection } from "./parts/jobsection/jobsection";
import { DrawnToolkitJobs } from "./parts/toolkitjobs/toolkitjobs";
import { DrawnPlots } from "./parts/plots/plots";
import { DrawnTendies } from "./parts/tendies/tendies";
import { DrawnPage } from "./parts/page/page";
import { DrawnListed } from "./parts/listed/listed";
import { DrawnColumns } from "./parts/columns/columns";
import { DrawnRegion } from "./parts/region/region";
import { DrawnProposals } from "./parts/proposals/proposals";
import { DrawnStrips } from "./parts/strips/strips";
import { DrawnAsks } from "./parts/asks/asks";
import { DrawnAnswered } from "./parts/answered/answered";
import { DrawnReports } from "./parts/reports/reports";
import { DrawnArchived } from "./parts/archived/archived";

const DRAWINGS = {
  Stack: DrawnStack,
  Section: DrawnSection,
  Card: DrawnCard,
  Title: DrawnTitle,
  Wordmark: DrawnWordmark,
  Label: DrawnLabel,
  Text: DrawnText,
  Press: DrawnPress,
  Badge: DrawnBadge,
  Board: DrawnBoard,
  Column: DrawnColumn,
  Overlay: DrawnOverlay,
  Sheet: DrawnSheet,
  Confirm: DrawnConfirm,
  Menu: DrawnMenu,
  Combobox: DrawnCombobox,
  Toast: DrawnToast,
  Meter: DrawnMeter,
  Banner: DrawnBanner,
  Busy: DrawnBusy,
  Empty: DrawnEmpty,
  Record: DrawnRecord,
  Reading: DrawnReading,
  Fact: DrawnFact,
  Cited: DrawnCited,
  Tabs: DrawnTabs,
  Tab: DrawnTab,
  Tip: DrawnTip,
  TextField: DrawnTextField,
  NumberField: DrawnNumberField,
  Switch: DrawnSwitch,
  Choice: DrawnChoice,
  Picker: DrawnPicker,
  ListField: DrawnListField,
  FolderField: DrawnFolderField,
  KeyField: DrawnKeyField,
  ReadField: DrawnReadField,
  File: DrawnFile,
  Terminal: DrawnTerminal,
  Sketch: DrawnSketch,
  Comment: DrawnComment,
  Says: DrawnSays,
  Need: DrawnNeed,
  Plot: DrawnPlot,
  Decision: DrawnDecision,
  Ask: DrawnAsk,
  Machines: DrawnMachines,
  Tie: DrawnTie,
  Garden: DrawnGarden,
  Piece: DrawnPiece,
  Hold: DrawnHold,
  Shell: DrawnShell,
  Sidebar: DrawnSidebar,
  Bar: DrawnBar,
  Gardens: DrawnGardens,
  Home: DrawnHome,
  Path: DrawnPath,
  Head: DrawnHead,
  Jump: DrawnJump,
  Talks: DrawnTalks,
  TalkPage: DrawnTalkPage,
  Steps: DrawnSteps,
  Theme: DrawnTheme,
  Open: DrawnOpen,
  Outlet: DrawnOutlet,
  SourceMark: DrawnSourceMark,
  QrCode: DrawnQrCode,
  CodeLine: DrawnCodeLine,
  TimeField: DrawnTimeField,
  MomentField: DrawnMomentField,
  LongText: DrawnLongText,
  FolderPick: DrawnFolderPick,
  MenuNote: DrawnMenuNote,
  MenuCheck: DrawnMenuCheck,
  MenuGroup: DrawnMenuGroup,
  ProgramMark: DrawnProgramMark,
  RouteField: DrawnRouteField,
  Markdown: DrawnMarkdown,
  Table: DrawnTable,
  Chart: DrawnChart,
  Graph: DrawnGraph,
  Explain: DrawnExplain,
  Node: DrawnNode,
  Entity: DrawnEntity,
  TendyNode: DrawnTendyNode,
  Group: DrawnGroup,
  Edge: DrawnEdge,
  Pin: DrawnPin,
  Look: DrawnLook,
  Diagram: DrawnDiagram,
  Code: DrawnCode,
  Side: DrawnSide,
  Compare: DrawnCompare,
  Branch: DrawnBranch,
  Branches: DrawnBranches,
  Split: DrawnSplit,
  Records: DrawnRecords,
  Item: DrawnItem,
  Plots: DrawnPlots,
  Tendies: DrawnTendies,
  Page: DrawnPage,
  Listed: DrawnListed,
  Columns: DrawnColumns,
  Region: DrawnRegion,
  Proposals: DrawnProposals,
  Strips: DrawnStrips,
  Asks: DrawnAsks,
  Answered: DrawnAnswered,
  Out: DrawnOut,
  Details: DrawnDetails,
  Holds: DrawnHolds,
  Running: DrawnRunning,
  Regions: DrawnRegions,
  Conversation: DrawnConversation,
  Comments: DrawnComments,
  More: DrawnMore,
  SettingRow: DrawnSettingRow,
  GardenSettings: DrawnGardenSettings,
  SettingsPage: DrawnSettingsPage,
  SignInsSection: DrawnSignInsSection,
  SecretsSection: DrawnSecretsSection,
  SafetySection: DrawnSafetySection,
  GardensSection: DrawnGardensSection,
  MachinesSection: DrawnMachinesSection,
  PhoneSection: DrawnPhoneSection,
  LookSection: DrawnLookSection,
  UpdatesSection: DrawnUpdatesSection,
  JobSection: DrawnJobSection,
  ToolkitJobs: DrawnToolkitJobs,
  Reports: DrawnReports,
  Archived: DrawnArchived,
} satisfies { readonly [N in PartName]: { readonly name: N } };

const libraryOf = (components: readonly (typeof DRAWINGS)[PartName][]) => {
  const library = createLibrary({
    root: KIT_ROOT,
    components: [...components],
    actions: [Do],
  });
  const buildSchema = library.toJSONSchema.bind(library);
  let schema: ReturnType<typeof library.toJSONSchema> | null = null;
  return Object.assign(library, {
    toJSONSchema: () => {
      if (schema === null) schema = buildSchema();
      return schema;
    },
  });
};

export const KIT_DRAWN: Readonly<Record<Writer, ReturnType<typeof libraryOf>>> =
  {
    garden: libraryOf(
      Object.values({ ...DRAWINGS, Card: DrawnNote }).filter(
        (drawing) => !TENDS_OWN.some((part) => part.name === drawing.name),
      ),
    ),
    tend: libraryOf(Object.values(DRAWINGS)),
  };

export { CLOSED, bubbleKey } from "./parts/tendy/sizes";
export { zoomWords } from "./parts/conversation/conversation";
