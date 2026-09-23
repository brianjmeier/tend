/**
 * Icons — lucide, 16px, 1.75 stroke, one weight; never emoji (page 2).
 * The names are lib.py's ICONS keys so a drawing and its build read alike.
 * The sheet's tool strip draws its own glyphs (gen_board.py) — those are
 * inlined below rather than approximated with a neighbouring lucide icon.
 */

import {
  Archive,
  ArrowUpRight,
  BellOff,
  Bot,
  Cable,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns2,
  Command,
  Ellipsis,
  ExternalLink,
  Eye,
  File,
  GitFork,
  GitMerge,
  Hand,
  House,
  Inbox,
  Keyboard,
  Leaf,
  List,
  Map,
  Moon,
  MousePointer2,
  Package,
  PanelLeft,
  Paperclip,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shapes,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Type,
  Wrench,
  X,
  Zap,
} from "lucide-react"

import { cx } from "./cx"
import type { IconName } from "../../protocol/src/wire-vocabulary"

export const ICONS = {
  search: Search,
  settings: Settings,
  archive: Archive,
  inbox: Inbox,
  plus: Plus,
  x: X,
  trash: Trash2,
  dots: Ellipsis,
  chevron_r: ChevronRight,
  chevron_d: ChevronDown,
  chevron_l: ChevronLeft,
  split: Columns2,
  panel_left: PanelLeft,
  pencil: Pencil,
  play: Play,
  square: Square,
  send: Send,
  paperclip: Paperclip,
  brain: Brain,
  terminal: Terminal,
  file: File,
  wrench: Wrench,
  package: Package,
  pointer: MousePointer2,
  hand: Hand,
  sparkles: Sparkles,
  arrow_ur: ArrowUpRight,
  type: Type,
  external: ExternalLink,
  check: Check,
  command: Command,
  home: House,
  refresh: RefreshCw,
  /* The wire name predates the drawing: Tend's "users" are workers, so
     they wear an agent rather than a human silhouette. */
  users: Bot,
  git: GitFork,
  list: List,
  map: Map,
  leaf: Leaf,
  bolt: Zap,
  clock: Clock,
  shapes: Shapes,
  kbd: Keyboard,
  /* The PR row's visible presses (PR design ruling 9): Review wears the
     eye, Auto merge the merge, Mute the bell struck through. */
  eye: Eye,
  merge: GitMerge,
  bell_off: BellOff,
  /* A forward between two machines: a wire with two ends. */
  cable: Cable,
  moon: Moon,
} as const

/** The vocabulary a context declares from (ledger 177): the wire's list,
 *  pinned to this record in both directions by kit.test. */
export { ICON_NAMES, type IconName } from "../../protocol/src/wire-vocabulary"
/* The ask a row answers (R10): the wire's shape and pi's freeform sentinel,
   through the kit so a view bundle never reaches for `tend` itself. */
export { FREEFORM_SENTINEL, isFreeformOption, type AskKind, type ConversationAsk } from "../../protocol/src/wire-vocabulary"

export function Icon({
  name,
  size = 16,
  stroke = 1.75,
  className,
}: {
  readonly name: IconName
  readonly size?: number
  readonly stroke?: number
  readonly className?: string
}) {
  const Glyph = ICONS[name]
  return (
    <Glyph
      size={size}
      strokeWidth={stroke}
      aria-hidden="true"
      className={cx("block flex-none", className)}
    />
  )
}

/* The sheet's tools (gen_board.py sheet_chrome), drawn as the board draws
   them. */
const TOOL_GLYPHS = {
  select: <path d="M4 3 20 12l-7 2-3 7z" />,
  hand: (
    <>
      <path d="M18 11V6a2 2 0 0 0-4 0v5" />
      <path d="M14 10V4a2 2 0 0 0-4 0v2" />
      <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
    </>
  ),
  smart: (
    <>
      <path d="m15 4 1 2 2 1-2 1-1 2-1-2-2-1 2-1z" />
      <path d="M4 20 14 10" />
      <path d="m18 14 1 2 2 1-2 1-1 2-1-2-2-1 2-1z" />
    </>
  ),
  rect: <rect width="16" height="16" x="4" y="4" rx="2" />,
  diamond: <path d="M12 3 21 12l-9 9-9-9z" />,
  ellipse: <ellipse cx="12" cy="12" rx="9" ry="7" />,
  arrow: (
    <>
      <path d="M5 19 19 5" />
      <path d="M9 5h10v10" />
    </>
  ),
  line: <path d="M4 12h16" />,
  pencil: (
    <path d="M21.2 6.8a1 1 0 0 0-4-4L3.8 16.2a2 2 0 0 0-.5.8l-1.3 4.4a.5.5 0 0 0 .6.6l4.4-1.3a2 2 0 0 0 .8-.5z" />
  ),
  text: (
    <>
      <path d="M5 5h14" />
      <path d="M12 5v14" />
    </>
  ),
  eraser: (
    <>
      <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
      <path d="M22 21H7" />
      <path d="m5 11 9 9" />
    </>
  ),
  /* A comment: the speech bubble a pin wears on the sheet. */
  comment: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
} as const

export type ToolName = keyof typeof TOOL_GLYPHS

export function ToolGlyph({ name, size = 16 }: { readonly name: ToolName; readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="block flex-none"
    >
      {TOOL_GLYPHS[name]}
    </svg>
  )
}
