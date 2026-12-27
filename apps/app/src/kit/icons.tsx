import {
  Activity,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Mic,
  MicOff,
  Moon,
  Sun,
  AppWindow,
  Archive,
  ArrowRightLeft,
  ArrowRightToLine,
  ArrowDown,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  ArchiveRestore,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Columns2,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  File,
  FolderOpen,
  GripVertical,
  House,
  Image,
  Inbox,
  Keyboard,
  KeyRound,
  LogIn,
  Leaf,
  List,
  ListX,
  MessageSquare,
  Monitor,
  Minus,
  PanelLeft,
  Package,
  Paperclip,
  Pencil,
  SkipForward,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCw,
  Rows2,
  Scan,
  ScanQrCode,
  Search,
  Send,
  Server,
  Settings,
  Shapes,
  Shield,
  Square,
  SquareTerminal,
  SquareX,
  Smartphone,
  Terminal,
  Trash2,
  Undo2,
  User,
  Wrench,
  X,
  type LucideProps,
} from "lucide-react";

export const cx = (
  ...parts: ReadonlyArray<string | false | null | undefined>
): string => parts.filter(Boolean).join(" ");

const STEM = "M8 13.5V8";

const LEFT_LEAF = "M8 8c0-2.5-1.8-4-4.5-4C3.5 6.7 5.3 8 8 8z";

const RIGHT_LEAF = "M8 9.5c0-2 1.6-3.5 4.5-3.5 0 2.4-1.8 3.5-4.5 3.5z";

export const SPROUT = `${STEM}${LEFT_LEAF}${RIGHT_LEAF}`;

function Sprout({ size, className, ...rest }: LucideProps) {
  return (
    <svg
      {...rest}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={SPROUT} />
    </svg>
  );
}

const ICONS = {
  search: Search,
  settings: Settings,
  plus: Plus,
  minus: Minus,
  x: X,
  dots: Ellipsis,
  chevron_l: ChevronLeft,
  chevron_r: ChevronRight,
  chevron_d: ChevronDown,
  chevron_u: ChevronUp,
  wrench: Wrench,
  check: Check,
  home: House,
  users: Bot,
  list: List,
  grid: LayoutGrid,
  grip: GripVertical,
  leaf: Leaf,
  sprout: Sprout,
  clock: Clock,
  shapes: Shapes,
  retry: RotateCw,
  paperclip: Paperclip,
  send: Send,
  square: Square,
  play: Play,
  circle: Circle,
  moon: Moon,
  sun: Sun,
  machine: Server,
  monitor: Monitor,
  mic: Mic,
  "mic-off": MicOff,
  eye: Eye,
  inbox: Inbox,
  pin: Pin,
  pin_off: PinOff,
  copy: Copy,
  undo: Undo2,
  external: ExternalLink,
  archive: Archive,
  restore: ArchiveRestore,
  trash: Trash2,
  comment: MessageSquare,
  pencil: Pencil,
  skip: SkipForward,
  program: SquareTerminal,
  up: ArrowUp,
  down: ArrowDown,
  left: ArrowLeft,
  right: ArrowRight,
  split_right: Columns2,
  split_down: Rows2,
  window: AppWindow,
  tree: PanelLeft,
  file: File,
  picture: Image,
  folder: FolderOpen,
  download: Download,
  arrow_ur: ArrowUpRight,
  read: BookOpen,
  package: Package,
  close_others: ListX,
  close_right: ArrowRightToLine,
  close_all: SquareX,
  health: Activity,
  terminal: Terminal,
  keyboard: Keyboard,
  person: User,
  key: KeyRound,
  phone: Smartphone,
  "sign-in": LogIn,
  fit: Scan,
  scan: ScanQrCode,
  grow: Maximize2,
  shrink: Minimize2,
  fold: ArrowDownRight,
  swap: ArrowRightLeft,
  shield: Shield,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size,
}: {
  readonly name: IconName;
  readonly size: number;
}) {
  const Glyph = ICONS[name];
  return (
    <Glyph
      size={size}
      strokeWidth={1.75}
      aria-hidden="true"
      data-glyph={name}
      className="block flex-none"
    />
  );
}
