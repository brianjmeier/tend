import {
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Ellipsis,
  ExternalLink,
  House,
  Inbox,
  Leaf,
  List,
  MessageSquare,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCw,
  Search,
  Send,
  Settings,
  Shapes,
  Square,
  Trash2,
  Undo2,
  Wrench,
  X,
} from "lucide-react"

export const cx = (...parts: ReadonlyArray<string | false | null | undefined>): string => parts.filter(Boolean).join(" ")

const ICONS = {
  search: Search,
  settings: Settings,
  plus: Plus,
  x: X,
  dots: Ellipsis,
  chevron_r: ChevronRight,
  chevron_d: ChevronDown,
  wrench: Wrench,
  check: Check,
  home: House,
  users: Bot,
  list: List,
  leaf: Leaf,
  clock: Clock,
  shapes: Shapes,
  retry: RotateCw,
  paperclip: Paperclip,
  send: Send,
  square: Square,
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
} as const

export type IconName = keyof typeof ICONS

export function Icon({ name, size }: { readonly name: IconName; readonly size: number }) {
  const Glyph = ICONS[name]
  return <Glyph size={size} strokeWidth={1.75} aria-hidden="true" className="block flex-none" />
}
