/**
 * Page 2 of the handoff canvas — the design-system sheet — rendered from
 * the kit itself, in the composition and order of gen_s2kit.py, so one
 * screenshot beside the artboard is the pixel check
 * (`visual.html?state=kit` / `state=kit-dark`, 1240×2560).
 */

import { useEffect, useState, type ReactNode } from "react"

import {
  BoardTabs,
  Chip,
  CiMark,
  Composer,
  cx,
  Icon,
  IconButton,
  Island,
  IslandKey,
  IslandRule,
  IslandSwatch,
  IslandVerb,
  Kbd,
  Menu,
  NavArrows,
  OptionCard,
  HeaderState,
  PageHeader,
  Palette,
  PaneTab,
  PaneTabs,
  Presence,
  Press,
  Prose,
  PrRow,
  Row,
  S2_DARK,
  S2_LIGHT,
  SessionHeader,
  SidebarRow,
  SidebarSection,
  StateChip,
  StateWord,
  SubagentCard,
  SubagentDeck,
  Toast,
  ToolStrip,
  Trace,
  UserTurn,
  ZoomPill,
  type IconName,
  type S2ColourName,
  EmptyState,
  Loader,
  Switch,
} from "./index"
import { Wait } from "./loader"
import { Segmented } from "./primitives"

const W = 1240

const DECK_STATES = [
  { state: "needs", word: "needs you", count: 1 },
  { state: "working", word: "working", count: 1 },
  { state: "returned", word: "returned", count: 1 },
] as const

function Sec({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-[10px]">
      <div className="text-eyebrow uppercase text-muted">{title}</div>
      {children}
    </section>
  )
}

function Line({
  children,
  gap = 8,
}: {
  readonly children: ReactNode
  readonly gap?: number
}) {
  return (
    <div className="flex flex-wrap items-center" style={{ gap }}>
      {children}
    </div>
  )
}

/** The wait's whole life, on demand: press, and a 2.4 s wait runs — the
 *  leaf appears after the 300 ms delay, ends mid-gust, settles 900 ms
 *  from that pose and leaves. The word follows the truth, the leaf the
 *  phase — a browser can watch the join. */
function WaitDemo() {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!busy) return
    const timer = window.setTimeout(() => setBusy(false), 2_400)
    return () => window.clearTimeout(timer)
  }, [busy])
  return (
    <Lab name="wait · press to run">
      <span className="inline-flex h-7 items-center gap-3" data-wait-demo={busy ? "busy" : "idle"}>
        <Press kind="quiet" size="sm" busy={busy} disabled={busy} onClick={() => setBusy(true)}>
          {busy ? "Waking…" : "Revive"}
        </Press>
        <span className="inline-flex w-[120px] items-center text-meta text-muted">
          <Wait busy={busy} size="sm">
            Waking…
          </Wait>
        </span>
      </span>
    </Lab>
  )
}

function Lab({ children, name }: { readonly children: ReactNode; readonly name: string }) {
  return (
    <span className="inline-flex flex-col items-center gap-1">
      {children}
      <span className="font-mono text-[9.5px] text-faint">{name}</span>
    </span>
  )
}

const SWATCHES: ReadonlyArray<readonly [string, S2ColourName, string]> = [
  ["paper", "paper", "bg-paper"],
  ["paper deep", "paper_deep", "bg-paper-deep"],
  ["surface", "surface", "bg-surface"],
  ["card", "card", "bg-card"],
  ["turn", "turn", "bg-turn"],
  ["ink", "ink", "bg-ink"],
  ["muted", "muted", "bg-muted"],
  ["faint", "faint", "bg-faint"],
  ["accent", "accent", "bg-accent"],
  ["green", "green", "bg-green"],
  ["amber", "amber", "bg-amber"],
  ["red", "red", "bg-red"],
]

const TYPE_ROWS: ReadonlyArray<readonly [string, number, number, string, string]> = [
  ["pane title", 14.5, 600, "text-pane-title font-semibold", "Extract Sprint Grooming Action Items"],
  ["prose", 13.5, 400, "text-prose", "Assistant text in a pane, 1.55 line-height"],
  ["row title", 13, 500, "text-row-title font-medium", "Session or PR name in a list"],
  ["ui", 12.5, 500, "text-ui font-medium", "Presses, tabs, menu rows, sidebar rows"],
  ["meta", 11.5, 400, "text-meta", "Workers · dev-brian · monorepo/main · 2h"],
  ["eyebrow", 11, 600, "text-eyebrow uppercase", "LIVE · RESTING · ACTIONS"],
  ["mono", 11, 400, "font-mono text-fact", "#3075 · monorepo/main · a1b2c3d · 14m"],
  ["touch", 15, 400, "text-touch", "The phone's rows and fields; the document's inherited default"],
]

const ICON_ROW: readonly IconName[] = [
  "leaf", "users", "git", "list", "terminal", "wrench", "shapes", "inbox", "map", "search",
  "settings", "archive", "plus", "x", "dots", "split", "panel_left", "pencil", "play", "square",
  "send", "paperclip", "brain", "file", "external", "check", "refresh", "bolt", "clock", "command", "kbd",
]

const RADII: ReadonlyArray<readonly [string, number, string]> = [
  ["chip", 4, "rounded-chip"],
  ["row", 5, "rounded-row"],
  ["press", 6, "rounded-press"],
  ["tab", 7, "rounded-tab"],
  ["card", 8, "rounded-card"],
  ["menu", 8, "rounded-menu"],
  ["pane", 10, "rounded-pane"],
  ["palette", 12, "rounded-palette"],
]

const SPACING = [4, 6, 8, 10, 12, 14, 16, 20, 24, 32]

export function KitSheet({ appearance }: { readonly appearance: "light" | "dark" }) {
  const tokens = appearance === "dark" ? S2_DARK : S2_LIGHT
  return (
    <div
      className="bg-paper font-sans text-[13px] leading-[1.4] text-ink antialiased"
      style={{ width: W }}
    >
      <div className="flex flex-col gap-[30px] p-7" style={{ width: W }}>
        <Sec title="Tokens — colour by role (light / dark pairs in lib.py S2_LIGHT · S2_DARK)">
          <Line gap={12}>
            {SWATCHES.map(([name, key, bg]) => (
              <div key={key} className="flex w-[118px] flex-col gap-1">
                <div className={cx("h-11 rounded-tab border border-line", bg)} />
                <span className="text-meta font-medium text-ink">{name}</span>
                <span className="font-mono text-[10.5px] text-faint">{tokens[key]}</span>
              </div>
            ))}
          </Line>
        </Sec>

        <Sec title="Type — system sans; mono for ids, branches, machines, ages; the hand only for the agent's own words">
          {TYPE_ROWS.map(([name, size, weight, look, sample]) => (
            <div key={name} className="grid grid-cols-[150px_1fr] items-baseline gap-3">
              <span className="font-mono text-fact text-faint">{`${name} · ${size}px/${weight}`}</span>
              <span className={cx(look, "leading-[1.4] text-ink")}>{sample}</span>
            </div>
          ))}
        </Sec>

        <Sec title="Lines, surfaces, elevation">
          <Line>
            <div className="h-[52px] w-[150px] rounded-card border border-line bg-card shadow-card" />
            <div className="h-[52px] w-[150px] rounded-card border border-line-strong bg-surface" />
            <div className="h-[52px] w-[150px] rounded-card bg-paper-deep" />
            <div className="h-[52px] w-[150px] rounded-card bg-surface shadow-pop" />
            <div className="h-[52px] w-[150px] rounded-card bg-selected" />
            <span className="text-meta text-muted">
              line 8% · line-strong 14% (dark 10% · 16%) · resting = deeper paper · popover = shadow + 6% ring · selected = 6% ink wash · dark card #25252a, no shadow
            </span>
          </Line>
        </Sec>

        <Sec title="Radii · spacing (4px step)">
          <Line>
            {RADII.map(([name, px, look]) => (
              <span
                key={name}
                className={cx(
                  "inline-flex h-9 w-16 items-center justify-center border border-line-strong font-mono text-[10.5px] text-muted",
                  look,
                )}
              >
                {name} {px}
              </span>
            ))}
          </Line>
          <Line gap={14}>
            {SPACING.map((s) => (
              <span key={s} className="inline-flex flex-col items-center gap-1">
                <span className="border border-accent bg-accent-wash" style={{ width: s, height: s }} />
                <span className="font-mono text-fact text-faint">{s}</span>
              </span>
            ))}
          </Line>
        </Sec>

        <Sec title="State dots — one language everywhere (sidebar, tabs, rows, headers, board cards); a dot only when something is going on">
          <Line gap={18}>
            <StateWord state="settled">settled</StateWord>
            <StateWord state="working">working (pulses)</StateWord>
            <StateWord state="queued">queued (the one hollow)</StateWord>
            <StateWord state="needs">needs you</StateWord>
            <StateWord state="broken">broken · lost</StateWord>
            <StateWord state="unread">unread</StateWord>
          </Line>
          <Line gap={18}>
            <StateWord state="returned">returned</StateWord>
            <StateWord state="resting">resting</StateWord>
            <StateWord state="gone">gone (card greyed)</StateWord>
            <span className="font-mono text-fact text-faint">no dot at rest</span>
          </Line>
        </Sec>

        <Sec title="Presses & chips">
          <Line>
            <Lab name="primary"><Press kind="primary" icon="plus">New worker</Press></Lab>
            <Lab name="primary · icon"><Press kind="primary" icon="bolt">Start worker</Press></Lab>
            <Lab name="quiet · icon"><Press kind="quiet" icon="external">GitHub</Press></Lab>
            <Lab name="quiet"><Press kind="quiet">Watch</Press></Lab>
            <Lab name="danger"><Press kind="danger">Stop fixing</Press></Lab>
            <Lab name="ghost"><Press kind="ghost">Kimi K3</Press></Lab>
            <Lab name="ghost · sm"><Press kind="ghost" size="sm">xhigh</Press></Lab>
            <Lab name="icon"><IconButton name="dots" label="More" /></Lab>
            <Lab name="icon"><IconButton name="split" label="Split" /></Lab>
            <Lab name="icon"><IconButton name="shapes" label="Board" /></Lab>
            <Lab name="icon · active"><IconButton name="plus" label="Add" active /></Lab>
          </Line>
          <Line>
            <Chip>monorepo</Chip>
            <Chip>main</Chip>
            <Chip>brian/the-4725</Chip>
            <Chip mono={false}>yours</Chip>
            <Chip tone="amber" mono={false}>needs you</Chip>
            <Chip tone="red" mono={false}>conflict</Chip>
            <Chip tone="accent" mono={false}>queued</Chip>
            <Chip tone="accent">2</Chip>
            <Kbd>⌘K</Kbd>
            <Kbd>⌘\</Kbd>
            <Kbd>⌘↵</Kbd>
            <Kbd>R</Kbd>
          </Line>
        </Sec>

        <Sec title="Icons — lucide, 16px, 1.75 stroke, one weight; never emoji">
          <Line gap={4}>
            {ICON_ROW.map((name) => (
              <span key={name} className="inline-flex w-[52px] flex-col items-center gap-1 text-muted">
                <Icon name={name} />
                <span className="font-mono text-[9.5px] text-faint">{name}</span>
              </span>
            ))}
          </Line>
        </Sec>

        <Sec title="Sidebar — section header (chevron · icon · name · machine · count · +) and rows (dot · name · age)">
          <div className="w-[244px] rounded-card border border-line bg-paper-deep px-2 py-[6px]">
            <SidebarSection label="Workers" icon="users" machine="dev-brian" count={6} />
            <SidebarRow name="Extract Sprint Grooming Action Items" state="settled" age="2h" selected />
            <SidebarRow name="Assess Deadline Notifications" state="needs" age="41m" />
            <SidebarRow name="Investigate Missing Tend Workers" state="resting" age="3d" />
          </div>
        </Sec>

        <Sec title="Header state slot (TDA-01, D-17) — a failure is a state of the thing the header names, not a strip: dot · word · the verb that really recovers it; the sentence opens on press (touch, keyboard); the rail wears the dot beside the count">
          <div className="flex w-[760px] flex-col overflow-hidden rounded-card border border-line bg-paper">
            <PageHeader
              title="Pull requests"
              sub="example-org/monorepo · 11 open · fixing on · reviewing off"
              state={{
                state: "broken",
                word: "view crashed",
                sentence: "Cannot read properties of undefined (reading 'length')",
                actions: [
                  { label: "Retry", onPress: () => {} },
                  { label: "Use default view", onPress: () => {} },
                ],
              }}
            >
              <IconButton name="dots" label="Context menu" size={15} box={28} />
            </PageHeader>
            <PageHeader
              title="Workers"
              sub="dev-brian · 6 sessions · 2 live"
              state={{
                state: "broken",
                word: "view not loaded",
                sentence: "The Tend daemon no longer serves this view bundle. The board catches up on its next snapshot.",
                actions: [
                  { label: "Retry", onPress: () => {}, busy: true },
                  { label: "Use default view", onPress: () => {} },
                ],
              }}
            >
              <IconButton name="dots" label="Context menu" size={15} box={28} />
            </PageHeader>
            <PageHeader
              title="Pull requests"
              sub="example-org/monorepo"
              state={{
                state: "broken",
                word: "Build failed · dev-brian",
                sentence: "team.view.tsx:88:23 — Cannot find name 'PrFact'.",
                actions: [{ label: "Reload", onPress: () => {} }],
              }}
            >
              <IconButton name="dots" label="Context menu" size={15} box={28} />
            </PageHeader>
            <PageHeader
              title="Workers"
              sub="dev-brian · 6 sessions · 2 live"
              state={{ state: "needs", word: "Reconnecting · dev-brian", sentence: "dev-brian answered nothing for 20s", busy: true }}
            >
              <IconButton name="dots" label="Context menu" size={15} box={28} />
            </PageHeader>
          </div>
          <Line gap={24}>
            <Lab name="daemon lost · the shell's, once">
              <HeaderState state="lost" word="daemon lost" sentence="Tend lost its local service connection." actions={[{ label: "Retry", onPress: () => {} }]} />
            </Lab>
            <Lab name="a refusal, spoken under the verbs">
              <span className="inline-flex h-[60px] items-start">
                <HeaderState
                  state="broken"
                  word="view invalid"
                  sentence="The view module does not default-export a React component."
                  actions={[
                    { label: "Reload", onPress: () => {} },
                    { label: "Use default view", onPress: () => {} },
                  ]}
                  refusal="The context has no pending version to load."
                />
              </span>
            </Lab>
            <Lab name="the rail's cue">
              <div className="w-[244px] rounded-card border border-line bg-paper-deep px-2 py-[6px]">
                <SidebarSection label="Pull requests" icon="git" add={false} count={6} cue={{ state: "broken", word: "view failed", sentence: "Cannot read properties of undefined (reading 'length') · team.view.tsx:412" }} />
              </div>
            </Lab>
          </Line>
        </Sec>

        <Sec title="Pane tab strip — icon · name · state dot · × ; + adds a tab; split and ⋯ at the end">
          <PaneTabs className="w-[760px] rounded-t-[8px]">
            <PaneTab label="Extract Sprint Grooming Action Items" kind="session" active state="settled" />
            <PaneTab label="#3075" kind="desk" state="needs" />
            <PaneTab label="Workers" kind="context" />
            <PaneTab label="dev-brian · zsh" kind="term" state="settled" />
          </PaneTabs>
        </Sec>

        <Sec title="Session header — name (inline rename) · crumb line · state · board · ⋯ (every verb)">
          <div className="w-[760px] overflow-hidden rounded-card border border-line bg-surface">
            <SessionHeader
              name="Assess Deadline Notifications Ticket Scope"
              meta="Workers · dev-brian · monorepo/main · Kimi K3 · 41m"
              state="needs"
              word="needs you"
            />
          </div>
          <div className="mt-2 w-[760px] rounded-card border border-line bg-surface">
            <SessionHeader
              name="Builder on TEN-12"
              meta="Workers · dev-brian · 12m"
              state="working"
              word="working"
              refs={[
                { label: "TEN-12", title: "https://linear.app/t/TEN-12", icon: "leaf", onJump: () => {} },
                { label: "#41", title: "https://github.com/o/r/pull/41", icon: "external", onJump: () => {} },
              ]}
            />
          </div>
        </Sec>

        <Sec title="List rows — worker row (dot · name · word · hand line · chips · age · hover verbs) and PR row (id · title · ≤3 facts · verb on hover · age)">
          <div className="w-[760px] rounded-card border border-line bg-surface px-2 py-1">
            <Row
              name="Previews V2 Prototyping Reuse Grooming"
              state="working"
              word="working"
              age="14m"
              chips={["monorepo", "main"]}
              hand="reading the previews router"
              hovered
            />
            <Row
              name="Assess Deadline Notifications Ticket Scope"
              state="needs"
              word="needs you"
              age="41m"
              chips={["monorepo", "main"]}
              hand="two ways to scope THE-4335 — which one?"
            />
            <Row
              name="Investigate Missing Tend Workers"
              state="resting"
              word="resting"
              age="3d"
              chips={["monorepo", "main"]}
            />
            <div className="h-2" />
            <PrRow
              number={3268}
              title="fix(dashboard): select deep-linked comment card"
              age="6h"
              facts={[
                { text: <CiMark ok /> },
                { text: "fixing", tone: "green" },
                { text: "17 threads", tone: "muted" },
              ]}
              working
            />
            <PrRow
              number={3075}
              title="feat(db): establish workspace document registry foundation"
              age="28h"
              facts={[
                { text: <CiMark ok={false} /> },
                { text: "changes requested", tone: "amber" },
                { text: "conflict", tone: "muted" },
              ]}
              hovered
            />
          </div>
        </Sec>

        <Sec title="Conversation — user block, traces (chevron · icon · verb · mono arg), prose, answer presses, composer (attach · model · thinking · send)">
          <div className="w-[760px] rounded-card border border-line bg-surface px-4 pt-3">
            <UserTurn>Scope THE-4335 — keep it small.</UserTurn>
            <Trace kind="think" label="Thinking" />
            <Trace kind="read" label="read" arg="apps/dashboard/lib/notification-center/focus.ts" />
            <Trace kind="bash" label="bash" arg="rg -n 'deadline' apps/pred-eng/src | head -40" />
            <Trace kind="mcp" label="tend" arg="board.patch · 6 shapes, 4 arrows" />
            <Prose>Two honest scopes for THE-4335 — pick one. I lean A.</Prose>
            <OptionCard letter="A" title="Emit only" body="pred-eng emits idempotent source events. ~1 day." lean />
            <OptionCard letter="B" title="Emit + deliver" body="also the subscription table. ~3 days, touches RLS." />
            <OptionCard letter="A" title="Emit only" body="pred-eng emits idempotent source events. ~1 day." chosen />
            <OptionCard letter="B" title="Emit + deliver" body="also the subscription table. ~3 days, touches RLS." faded />
            <Composer
              model="Kimi K3"
              level="xhigh"
              state="settled"
              word="settled"
              facts={["MCP 3", "LSP on", "41k · $0.12"]}
              padding="px-0 pb-[10px] pt-2"
            />
          </div>
        </Sec>

        <Sec title="Menus & palette">
          <Line gap={24}>
            <Menu
              autoFocus={false}
              active={0}
              items={[
                { label: "Rename", kbd: "R" },
                { label: "Split right", kbd: "⌘\\" },
                { label: "Archive", kbd: "⌘E" },
                { label: "Kill", danger: true },
              ]}
            />
            <Palette
              query="split"
              sections={[
                {
                  rows: [
                    { icon: "split", label: "Split right", sub: "current pane", kbd: "⌘\\", selected: true },
                    { icon: "leaf", label: "Open beside", sub: "Assess Deadline Notifications" },
                  ],
                },
              ]}
            />
          </Line>
        </Sec>

        <Sec title="Toast (h8) — a refusal, 4s: icon · the reason, in the program's own words; never wider than the window less 16px a side, a long one wraps and keeps the icon beside its first line (UX-19)">
          <Line gap={24}>
            <Toast rest>Too narrow to split</Toast>
            <Toast rest tone="warning">
              Revive the session to open its board
            </Toast>
          </Line>
          <Toast rest>
            Pi is not installed: "pi" is not on the launch PATH — install a current pi (@earendil-works/pi-coding-agent) where your shell finds it; the conversation was not revived and its session is
            kept for the next try.
          </Toast>
          <Line gap={24}>
            {/* The phone's window to the pixel: a 390px content box (the
                border sits outside it) with the pill centred in it, so the
                cap leaves the 358px it leaves on the phone. */}
            <div className="flex w-[390px] box-content justify-center rounded-card border border-line bg-paper px-0 py-4" data-phone-frame="">
              <Toast rest>
                Pi is not installed: "pi" is not on the launch PATH — install a current pi (@earendil-works/pi-coding-agent) where your shell finds it; the conversation was not revived and its session
                is kept for the next try.
              </Toast>
            </div>
            <span className="text-meta text-muted">the same sentence at the phone's 390px</span>
          </Line>
        </Sec>

        <Sec title="Waiting — ONE wind-blown leaf for every generic wait (UX-10): XS 14 · S 20 · M 30 · L 44 fixed boxes, colour inherited; two gusts per 5.2s, the blade three frames behind the stem, a 9s drift; breathes under reduced motion">
          <Line gap={24}>
            <Lab name="xs · 14"><Loader size="xs" /></Lab>
            <Lab name="sm · 20"><Loader size="sm" /></Lab>
            <Lab name="md · 30"><Loader size="md" /></Lab>
            <Lab name="lg · 44"><Loader size="lg" /></Lab>
            <Lab name="settling"><Loader size="md" phase="settling" /></Lab>
            <Lab name="still"><Loader size="md" phase="still" /></Lab>
            <Lab name="amber · busy word">
              <span className="inline-flex items-center gap-2 text-amber">
                <Loader size="xs" quiet />
                <span className="text-ui">Reconnecting</span>
              </span>
            </Lab>
          </Line>
          <Line gap={24}>
            <Lab name="press · busy"><Press kind="quiet" size="sm" busy>Watch…</Press></Lab>
            <Lab name="primary · busy"><Press kind="primary" icon="play" busy disabled>Waking…</Press></Lab>
            <Lab name="switch · busy"><Switch label="Fixing" on busy onFlip={() => {}} /></Lab>
            <Lab name="switch · busy · off"><Switch label="Reviewing" on={false} busy onFlip={() => {}} /></Lab>
            <Lab name="full page">
              <span className="inline-flex items-center gap-3 text-row-title text-muted">
                <Loader size="lg" quiet />
                Opening Tend…
              </span>
            </Lab>
          </Line>
          <Line gap={24}>
            <WaitDemo />
            <Lab name="transcript · loading">
              <span className="flex w-[380px] flex-col gap-3 py-2">
                <Loader size="sm" quiet />
                {[220, 360, 300].map((width) => (
                  <span key={width} className="h-3 rounded-chip bg-hover" style={{ width }} />
                ))}
              </span>
            </Lab>
            <Lab name="transcript · working">
              <span className="flex h-6 items-center gap-2">
                <Loader size="sm" quiet />
                <span className="font-mono text-fact text-faint">Tending</span>
              </span>
            </Lab>
          </Line>
        </Sec>

        <Sec title="Filters and choices (TDA-40) — the chosen option wears the wash, the rest are quiet words; no bordered press on any of them">
          <Line gap={24}>
            <Segmented label="Filter" value="needs" options={[{ value: "needs", label: "Needs you" }, { value: "all", label: "All" }]} onChange={() => {}} />
            <Segmented label="Appearance" value="dark" options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]} onChange={() => {}} />
            <Segmented label="Filter" value="all" size="touch" options={[{ value: "needs", label: "Needs you" }, { value: "all", label: "All" }]} onChange={() => {}} />
          </Line>
        </Sec>

        <Sec title="Empty pages (TDA-13) — icon · one line · the verb, the one voice every page's empty state shares; an empty transcript keeps its quiet line">
          <Line gap={24}>
            <span className="w-[240px] rounded-card border border-line bg-surface"><EmptyState icon="inbox">Nothing yet</EmptyState></span>
            <span className="w-[240px] rounded-card border border-line bg-surface"><EmptyState icon="archive">Nothing archived</EmptyState></span>
            <span className="w-[240px] rounded-card border border-line bg-surface"><EmptyState icon="users" verb={<Press kind="primary" size="sm" icon="plus">New worker</Press>}>No workers yet</EmptyState></span>
          </Line>
        </Sec>

        <Sec title="The human turn (TDA-31) — its own ground, paper-deep in light and a lifted grey in dark, where paper-deep sinks under the paper">
          <div className="w-[560px] rounded-card border border-line bg-surface px-4 pt-1">
            <UserTurn>Scope THE-4335 — keep it small.</UserTurn>
            <Prose>Two honest scopes for THE-4335 — pick one. I lean A.</Prose>
          </div>
        </Sec>

        <Sec title="Menu switch and choice rows (page 5 G20) — a menu row is a verb: a switch toggles in place, a choice opens its submenu; both keep the menu open">
          <Line gap={24}>
            <Menu
              autoFocus={false}
              width={236}
              items={[
                { label: "Default model", fact: "Kimi K3 · xhigh" },
                { label: "Reviewing", switch: { on: false, onToggle: () => {} } },
                { label: "Fixing", switch: { on: true, onToggle: () => {} } },
                { label: "Post review", choice: { value: "approval-required", options: [{ value: "agent-choice", label: "Agent decides" }, { value: "auto-post", label: "Auto post" }, { value: "approval-required", label: "Ask me" }], onChoose: () => {} } },
                { label: "Refresh" },
                { label: "Archive all resting", fact: "6" },
                { label: "Close tab", fact: "⌘W" },
              ]}
            />
          </Line>
        </Sec>

        <Sec title="Subagent card (page 5 G22b + G22c b) — state chip · goal · model · age · the last line in sans; hover = grip + Open beside · ⋯; the click is the row's click">
          <div className="w-[800px]">
            <SubagentCard name="rank worker" state="working" word="working" age="14m" chips={["Kimi K3", "xhigh"]} last="reading apps/daemon/src/bootstrap/daemon-supervisor.ts — three of the five boxes depend on the supervisor" />
            <SubagentCard name="deadline worker" state="needs" word="needs you" age="41m" chips={["Kimi K3", "xhigh"]} last="two scopes for THE-4335 — which one?" />
            <SubagentCard name="spike worker" state="returned" word="returned" age="3h" chips={["Kimi K3", "xhigh"]} last="the SIGTERM test went green · 2 files · report in the child" />
          </div>
          {/* The deck the cards ride in: two columns at 800, one at 420,
              and the fold that gives the screen back. */}
          <div className="w-[800px]">
            <SubagentDeck count={3} states={DECK_STATES} open trailing={<span className="font-mono text-fact text-faint">Tending…</span>}>
              <SubagentCard name="rank worker" state="working" word="working" age="14m" chips={["Kimi K3", "xhigh"]} last="three of the five boxes depend on the supervisor" />
              <SubagentCard name="deadline worker" state="needs" word="needs you" age="41m" chips={["Kimi K3", "xhigh"]} last="two scopes for THE-4335 — which one?" />
              <SubagentCard name="spike worker" state="returned" word="returned" age="3h" chips={["Kimi K3", "xhigh"]} last="the SIGTERM test went green · 2 files" />
            </SubagentDeck>
          </div>
          <div className="w-[420px]">
            <SubagentDeck count={3} states={DECK_STATES} open={false} trailing={<span className="font-mono text-fact text-faint">Tending…</span>} />
          </div>
          <Line gap={12}>
            <StateChip state="working">working</StateChip>
            <StateChip state="needs">needs you</StateChip>
            <StateChip state="returned">returned</StateChip>
            <StateChip state="resting">resting</StateChip>
            <StateChip state="broken">failed</StateChip>
          </Line>
        </Sec>

        <Sec title="Back / forward (page 5 G21 A) — ‹ › before the first tab, disabled at the ends, the destination as the tooltip; ⌘[ ⌘]">
          <Line gap={24}>
            <NavArrows nav={{ back: "Workers", forward: null, onBack: () => {}, onForward: () => {} }} />
            <NavArrows nav={{ back: null, forward: null, onBack: () => {}, onForward: () => {} }} />
            <NavArrows nav={{ back: "Workers", forward: "Assess Deadline…", onBack: () => {}, onForward: () => {} }} box={44} size={20} />
          </Line>
        </Sec>

        <Sec title="Board chrome — floating islands on the sheet: boards, zoom, selection island, presence, tool strip with key hints">
          <div
            className="relative h-[150px] w-[760px] overflow-hidden rounded-card border border-line bg-surface"
            style={{
              backgroundImage:
                "radial-gradient(circle, var(--color-line-strong) 0.8px, transparent 0.9px)",
              backgroundSize: "22px 22px",
            }}
          >
            <BoardTabs boards={[{ name: "diagram-proof", active: true }, { name: "scratch" }]} />
            <ZoomPill zoom={0.91} />
            <ToolStrip active="select" bottom={10} />
            <div className="absolute left-4 top-[60px]">
              <Island>
                <span className="text-meta text-muted">2 selected</span>
                <IslandRule />
                <span className="flex items-center gap-[7px]">
                  <IslandSwatch colour="ink" on />
                  <IslandSwatch colour="accent" />
                  <IslandSwatch colour="green" />
                  <IslandSwatch colour="amber" />
                  <IslandSwatch colour="red" />
                  <IslandSwatch colour="faint" />
                </span>
                <IslandRule />
                <span className="flex gap-[2px]">
                  <IslandKey>S</IslandKey>
                  <IslandKey on>M</IslandKey>
                  <IslandKey>L</IslandKey>
                  <IslandKey bold>B</IslandKey>
                </span>
                <IslandRule />
                <span className="flex gap-[10px]">
                  <IslandVerb>Link</IslandVerb>
                  <IslandVerb>Duplicate</IslandVerb>
                  <IslandVerb danger>Delete</IslandVerb>
                </span>
              </Island>
            </div>
            <Presence className="absolute left-[600px] top-[108px]">pi · rewording the question</Presence>
          </div>
        </Sec>
      </div>
    </div>
  )
}
