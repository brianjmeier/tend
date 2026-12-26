import { languageOf, type Language } from "./language";
import type { Part } from "./part";
import { Bar } from "./parts/bar/bar";
import { Gardens } from "./parts/gardens/gardens";
import { Head } from "./parts/head/head";
import { Home } from "./parts/home/home";
import { Jump } from "./parts/jump/jump";
import { Talks } from "./parts/talks/talks";
import { TalkPage } from "./parts/talkpage/talkpage";
import { Steps } from "./parts/steps/steps";
import { Theme } from "./parts/theme/theme";
import { Open } from "./parts/open/open";
import { Outlet } from "./parts/outlet/outlet";
import { Path } from "./parts/path/path";
import { Shell } from "./parts/shell/shell";
import { Sidebar } from "./parts/sidebar/sidebar";
import { Badge } from "./parts/badge/badge";
import { Banner } from "./parts/banner/banner";
import { Board } from "./parts/board/board";
import { Busy } from "./parts/busy/busy";
import { Card } from "./parts/card/card";
import { Choice } from "./parts/choice/choice";
import { Column } from "./parts/column/column";
import { Combobox } from "./parts/combobox/combobox";
import { Comment } from "./parts/comment/comment";
import { Confirm } from "./parts/confirm/confirm";
import { Decision } from "./parts/decision/decision";
import { Empty } from "./parts/empty/empty";
import { FilePart } from "./parts/file/file";
import { FolderField } from "./parts/folderfield/folderfield";
import { Hold } from "./parts/hold/hold";
import { KeyField } from "./parts/keyfield/keyfield";
import { Label } from "./parts/label/label";
import { ListField } from "./parts/listfield/listfield";
import { Machines } from "./parts/machines/machines";
import { Menu } from "./parts/menu/menu";
import { Meter } from "./parts/meter/meter";
import { Need } from "./parts/need/need";
import { NumberField } from "./parts/numberfield/numberfield";
import { Overlay } from "./parts/overlay/overlay";
import { Picker } from "./parts/picker/picker";
import { Piece } from "./parts/piece/piece";
import { Plot } from "./parts/plot/plot";
import { Press } from "./parts/press/press";
import { ReadField } from "./parts/readfield/readfield";
import { Reading } from "./parts/reading/reading";
import { Chart } from "./parts/chart/chart";
import { Fact } from "./parts/fact/fact";
import { Cited } from "./parts/cited/cited";
import { RecordPart } from "./parts/record/record";
import { Says } from "./parts/says/says";
import { Section } from "./parts/section/section";
import { Sheet } from "./parts/sheet/sheet";
import { Sketch } from "./parts/sketch/sketch";
import { Stack } from "./parts/stack/stack";
import { Switch } from "./parts/switch/switch";
import { Tab } from "./parts/tab/tab";
import { Tabs } from "./parts/tabs/tabs";
import { Terminal } from "./parts/terminal/terminal";
import { Text } from "./parts/text/text";
import { TextField } from "./parts/textfield/textfield";
import { Tie } from "./parts/tie/tie";
import { Garden } from "./parts/garden/garden";
import { Tip } from "./parts/tip/tip";
import { Title } from "./parts/title/title";
import { Wordmark } from "./parts/wordmark/wordmark";
import { Toast } from "./parts/toast/toast";
import { Records } from "./parts/records/records";
import { Item } from "./parts/item/item";
import { SourceMark } from "./parts/sourcemark/sourcemark";
import { QrCode } from "./parts/qrcode/qrcode";
import { CodeLine } from "./parts/codeline/codeline";
import { TimeField } from "./parts/timefield/timefield";
import { MomentField } from "./parts/momentfield/momentfield";
import { LongText } from "./parts/longtext/longtext";
import { FolderPick } from "./parts/folderpick/folderpick";
import { MenuNote } from "./parts/menunote/menunote";
import { MenuCheck } from "./parts/menucheck/menucheck";
import { MenuGroup } from "./parts/menugroup/menugroup";
import { ProgramMark } from "./parts/programmark/programmark";
import { RouteField } from "./parts/routefield/routefield";
import { Markdown } from "./parts/markdown/markdown";
import { Table } from "./parts/table/table";
import { Graph } from "./parts/graph/graph";
import { Explain } from "./parts/explain/explain";
import { Node } from "./parts/node/node";
import { Entity } from "./parts/entity/entity";
import { TendyNode } from "./parts/tendynode/tendynode";
import { Group } from "./parts/group/group";
import { Edge } from "./parts/edge/edge";
import { Look } from "./parts/look/look";
import { Pin } from "./parts/pin/pin";
import { Diagram } from "./parts/diagram/diagram";
import { Code } from "./parts/code/code";
import { Side } from "./parts/side/side";
import { Compare } from "./parts/compare/compare";
import { Branch } from "./parts/branch/branch";
import { Branches } from "./parts/branches/branches";
import { Split } from "./parts/split/split";

import { Plots } from "./parts/plots/plots";
import { Tendies } from "./parts/tendies/tendies";
import { Page } from "./parts/page/page";
import { Listed } from "./parts/listed/listed";
import { Columns } from "./parts/columns/columns";
import { Region } from "./parts/region/region";
import { Proposals } from "./parts/proposals/proposals";
import { Strips } from "./parts/strips/strips";
import { Asks } from "./parts/asks/asks";
import { Answered } from "./parts/answered/answered";
import { Out } from "./parts/out/out";
import { Details } from "./parts/details/details";
import { Holds } from "./parts/holds/holds";
import { Running } from "./parts/running/running";
import { Regions } from "./parts/regions/regions";
import { Comments } from "./parts/comments/comments";
import { Conversation } from "./parts/conversation/conversation";
import { More } from "./parts/more/more";
import { Reports } from "./parts/reports/reports";
import { Archived } from "./parts/archived/archived";
import { SettingRow } from "./parts/settingrow/settingrow";
import { GardenSettings } from "./parts/gardensettings/gardensettings";
import { SettingsPage } from "./parts/settingspage/settingspage";
import { SignInsSection } from "./parts/signinssection/signinssection";
import { SecretsSection } from "./parts/secretssection/secretssection";
import { SafetySection } from "./parts/safetysection/safetysection";
import { GardensSection } from "./parts/gardenssection/gardenssection";
import { MachinesSection } from "./parts/machinessection/machinessection";
import { PhoneSection } from "./parts/phonesection/phonesection";
import { LookSection } from "./parts/looksection/looksection";
import { UpdatesSection } from "./parts/updatessection/updatessection";
import { JobSection } from "./parts/jobsection/jobsection";
import { ToolkitJobs } from "./parts/toolkitjobs/toolkitjobs";
import { Ask } from "./parts/ask/ask";

const GARDEN_PARTS = [
  Stack,
  Section,
  Card,
  Title,
  Wordmark,
  Label,
  Text,
  Press,
  Badge,
  Board,
  Column,
  Overlay,
  Sheet,
  Confirm,
  Menu,
  Combobox,
  Toast,
  Meter,
  Banner,
  Busy,
  Empty,
  RecordPart,
  Reading,
  Fact,
  Cited,
  Tabs,
  Tab,
  Tip,
  TextField,
  NumberField,
  Switch,
  Choice,
  Picker,
  ListField,
  FolderField,
  KeyField,
  ReadField,
  FilePart,
  Terminal,
  Sketch,
  Comment,
  Says,
  Need,
  Plot,
  Decision,
  Ask,
  Machines,
  Tie,
  Garden,
  Piece,
  Hold,
  Shell,
  Sidebar,
  Bar,
  Gardens,
  Home,
  Path,
  Head,
  Jump,
  Talks,
  TalkPage,
  Steps,
  Open,
  Outlet,
  Theme,
  SourceMark,
  QrCode,
  CodeLine,
  TimeField,
  MomentField,
  LongText,
  FolderPick,
  MenuNote,
  MenuCheck,
  MenuGroup,
  ProgramMark,
  RouteField,
  Markdown,
  Table,
  Chart,
  Graph,
  Explain,
  Node,
  Entity,
  TendyNode,
  Group,
  Edge,
  Pin,
  Look,
  Diagram,
  Code,
  Side,
  Compare,
  Branch,
  Branches,
  Split,
  Records,
  Item,
  Plots,
  Tendies,
  Page,
  Listed,
  Columns,
  Region,
  Proposals,
  Strips,
  Asks,
  Answered,
  Out,
  Details,
  Holds,
  Running,
  Regions,
  Conversation,
  Comments,
  More,
  SettingRow,
  GardenSettings,
  SettingsPage,
  SignInsSection,
  SecretsSection,
  SafetySection,
  GardensSection,
  MachinesSection,
  PhoneSection,
  LookSection,
  UpdatesSection,
  JobSection,
  ToolkitJobs,
] as const;

const OWN_PARTS = [Reports, Archived] as const;

export const STATIC_NOTE_PARTS: readonly Part[] = [
  Stack,
  Section,
  Split,
  Card,
  Compare,
  Side,
  Branches,
  Branch,
  Tabs,
  Tab,
  Board,
  Column,
  Diagram,
  Group,
  Node,
  Entity,
  Edge,
  Pin,
  Code,
  Graph,
  Table,
  Chart,
  Explain,
  Reading,
  Meter,
  Badge,
  Banner,
  Title,
  Label,
  Text,
  Markdown,
  CodeLine,
];

export const NOTE_PARTS: readonly Part[] = [
  ...STATIC_NOTE_PARTS,
  TendyNode,
  Look,
  Fact,
  Cited,
  Decision,
  Ask,
  Press,
];

const PARTS = [...GARDEN_PARTS, ...OWN_PARTS] as const;

export type PartName = (typeof PARTS)[number]["name"];

export const KIT: readonly Part[] = PARTS;

export const KIT_ROOT = Stack.name;

export type Writer = "garden" | "tend";

export const TENDS_OWN: readonly Part[] = OWN_PARTS;

export const KIT_LANGUAGE = languageOf(KIT, KIT_ROOT);

export const LANGUAGE_OF: Readonly<Record<Writer, Language>> = {
  garden: languageOf(GARDEN_PARTS, KIT_ROOT),
  tend: KIT_LANGUAGE,
};

const BY_NAME: ReadonlyMap<string, Part> = new Map(
  KIT.map((one) => [one.name, one]),
);

export const partNamed = (name: string): Part | undefined => BY_NAME.get(name);
