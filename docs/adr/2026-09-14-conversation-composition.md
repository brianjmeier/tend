# Conversation presentation through the public kit

Status: implemented scoped CFG-01/CH-01 composition and widgets; awaiting review.

A context view may export `conversation`, typed as `ConversationPresentation`
from `tend/kit`. It can import shared authored defaults from any ordinary module.
The session's current owning context supplies those defaults wherever its chat
opens. An authored desk's `<Conversation presentation={...} />` applies partial
local overrides. An omitted or undefined part inherits; null hides it. There is
no profile registry and no workflow-specific interpretation.

The initial parts are Footer, Activity, InitialLoading and Widget. Footer receives
literal nullable model identity, current raw stats, thinking level and extension
status lines, plus the existing display facts and model/effort/more callbacks.
Raw zero/null values remain raw even when the default retains a previous printed
fact through a temporary zero. Activity is rendered only during running or
compacting work, outside transcript scrolling. InitialLoading is only the first
connection's loading surface; an empty loaded conversation stays quiet.

`ToolHeading` receives the same literal `ConversationToolFacts` as `ToolBody`,
plus a generic heading fallback. It owns only the icon and identifying words;
the host retains the fold, running/failure status and access to original data.
The droppable default recognizes complete `read.path` and `Read.file_path`
calls ending in a named directory's `SKILL.md`: a package icon, “Reading skill”
and the directory name, with the full path as its tooltip. Other calls keep
their literal tool name and call id. This reading convention stays in the kit;
the renderer and transport do not classify tools or inspect skill contents.

October 2026 extends the contract with `Tool`, an optional whole-row component
using the tool body's facts, the complete host trace as `fallback`, and literal
host data as `original`. The default draws a call whose `detail` carries a
code mode run as the kit's code mode row, on every desk, and returns the host
trace for any other call; it reads the run, never a tool name. An authored `Tool`
may keep a small title and source visible without the host fold or border;
it remains responsible for making original data reachable. This extends the
earlier host-owned chrome contract without classifying tools in the renderer.
Live input carries explicit `inputCompleteness`; incomplete arguments stay
preview facts until the transport supplies the finished call.

The kit owns the presentational props and droppable defaults. The previous
composer print line and transcript loaders move into these defaults; their
appearance remains the same. The renderer supplies data from its existing chat
controller. Parts receive neither its port nor its subscription machinery.
Changing a part, owner view fingerprint or context ownership does not key the
controller or replace the composer. Existing pending requests, attachments, draft
versions, reconnect handling and bounded history reads retain their owners.

The existing cached view import loads the owner's presentation. Async loads are
fenced by the effect lifetime and current href. Import failures show a named
fallback; a rendering failure is contained inside the individual part and falls
back to its default, preserving the conversation host. A new component retries
that part. Lazy parts have a local Suspense fallback, so loading cannot hide the
composer. A later owner revision retries a failed import at the same fingerprint. Built-in and detached chats resolve in SessionSurface, avoiding a
second configuration registry or per-platform interpretation.

Widgets preserve Pi's global opaque keys, two placements and complete accepted
text. They are current-epoch snapshot data, never transcript entries or request
authority. Limits: 128 UTF-8 bytes per key, 64 standing widgets, 64 KiB per line,
1 MiB for the complete canonical array including JSON overhead. Refused updates
preserve the prior valid state and emit bounded diagnostics. Preview limits never
discard accepted text. Each placement scrolls within 25vh to keep the composer
reachable; a widget can expand its complete accepted text. Large control values use existing conversation content
references and segmented detail reads; deferred widgets do not disable editing.

No SDK verbs, runtime owners, dependencies or installed configuration changes.
The Pi tree-navigation release question is independent of these presentation
parts and remains a separate supported API/persistence decision.

Verification covers default/custom parts, partial override precedence, owner
changes and stale imports, draft/editor preservation during streaming/reconnect,
request custody, widget epoch/removal/limits/full-content access, public authored
types and bundling, and desktop/tablet/phone rendering. Only completed evidence
is recorded in the implementation receipt; this ADR is not a QA completion claim.


An authored view uses ordinary module composition:

```tsx
import { DefaultConversationFooter, type ConversationFooterProps,
  type ConversationPresentation } from "tend/kit"

function Footer(props: ConversationFooterProps) {
  return <>
    <span>{props.modelIdentity?.id ?? "Model unavailable"}</span>
    <DefaultConversationFooter {...props} />
  </>
}
export const conversation = { Footer } satisfies ConversationPresentation
```

The view still supplies its ordinary default region export. A desk can pass
`presentation={{ Activity: null }}` to its provided `Conversation` component;
other parts continue to inherit the session owner's defaults.

Review evidence and remaining integration limits are recorded in
[the composition receipt](../../.scratch/configurable-chat/composition-receipt.md).
