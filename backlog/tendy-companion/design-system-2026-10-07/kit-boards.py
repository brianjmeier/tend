"""Source-grounded public-kit design specimens; never imports the application."""
from pathlib import Path
import json
from specimen import (
    section, sample, row, button, actions, field, select, switch, plate, notice,
    empty, menu, prose, state, chip, codeblock, icon, avatar, write_board, esc,
)

ROOT = Path(__file__).parent
BOARDS = []


def inline(*items):
    return '<div class="inline">' + ''.join(items) + '</div>'


def stack(*items):
    return '<div class="stack">' + ''.join(items) + '</div>'


def life_state(word):
    """Paint the actual lifecycle convention, including intentionally silent dots."""
    mark = state(word)
    if word in ('returned', 'resting', 'gone', 'idle'):
        mark = mark.replace('<span class="dot"></span>', icon('check', 12) if word == 'returned' else '')
    elif word in ('queued', 'stopping'):
        mark = mark.replace('class="dot"', 'class="dot" style="background:transparent;border:1px solid currentColor"')
    return mark


def ip(name, label, active=False, focused=False, disabled=False, touch=False):
    shapes = {
        'board-diamond': '<path d="M12 3 21 12l-9 9-9-9z"/>',
        'board-ellipse': '<ellipse cx="12" cy="12" rx="9" ry="7"/>',
        'board-line': '<path d="M4 12h16"/>',
        'board-eraser': '<path d="m16 3 5 5-11 11H5l-3-3L16 3zM8 10l6 6M10 21h11"/>',
    }
    glyph = f'<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">{shapes[name]}</svg></span>' if name in shapes else icon(name)
    return f'<button type="button" aria-label="{esc(label)}" class="icon-press{" active" if active else ""}" style="{"outline:2px solid var(--focus);outline-offset:2px;" if focused else ""}{"width:44px;height:44px;" if touch else ""}"{" aria-disabled=true" if disabled else ""}>{glyph}</button>'


def tabs(items):
    return '<div class="tabs" role="tablist">' + ''.join(
        f'<button class="tab{" active" if i == 0 else ""}" role="tab" aria-selected="{"true" if i == 0 else "false"}">{name}</button>'
        for i, name in enumerate(items)) + '</div>'


def specimen_board(filename, title, intro, blocks, names, sources, hue="neutral"):
    BOARDS.append(write_board(filename, title, intro, ''.join(blocks), hue=hue,
        public_names=names.split(), source_paths=['packages/kit/src/' + x for x in sources]))


def stamped(title, body, cls="agent", source=""):
    heading = f'<strong>{esc(title)}</strong><small>{esc(source)}</small>' if title == 'Tendy' else f'<small>{esc(source or title)}</small>'
    return f'<div class="turn {cls}">{heading}{body}</div>'


def composer(value="", running=False, blocked=False, continuation=False, phone=False):
    primary = "Stop" if running else "Continue" if continuation else "Send"
    glyph = "square" if running else "play" if continuation else "arrow-up"
    return '<div class="composer">' + (
        '<div style="margin-bottom:9px"><strong>Tendy</strong><div class="caption">Today assistant</div></div>'
        + f'<textarea aria-label="Message to Tendy · Today assistant" placeholder="Message…">{esc(value)}</textarea>'
        + '<div class="composer-foot">' + ip('paperclip', 'Attach images')
        + button('Provider', 'ghost', 'bot', size='sm') + button('Model', 'ghost', size='sm')
        + button('High', 'ghost', size='sm')
        + button(primary, disabled=blocked, icon_name=glyph, size='touch' if phone else 'comfortable')
        + '</div></div>')


def progress(value=42, label="Download progress"):
    return f'<label class="stack" style="gap:6px"><span>{esc(label)} · {value}%</span><progress aria-label="{esc(label)}" value="{value}" max="100" style="width:100%;accent-color:var(--plum)"></progress></label>'


def gates(tones=("", "warn", "none", "none")):
    labels=['CI', 'Review', 'Rebase', 'Merge']
    words=['Passed', 'Waiting', 'Not read', 'Not read']
    return '<div><div class="gate-labels">'+''.join(f'<span>{x}</span>' for x in labels)+'</div><div class="gates">'+''.join(f'<div class="gate {t}"><b>{w}</b></div>' for t,w in zip(tones, words))+'</div></div>'


# 01 — primitives. Every mark stays subordinate to the actual control/state.
specimen_board('01-controls.html', 'Controls that feel like Tend',
    'Warm paper, dark ink and soft lavender. A shared control language for authored stations, with meaning preserved across size and state.', [
    section('Action hierarchy', ['Press', 'IconButton'],
        sample('Primary / quiet / ghost / danger / accent', stack(
            actions(button('Save changes'), button('Cancel','quiet'), button('More','ghost','ellipsis'), button('Delete','danger','trash2'), button('Open beside','accent','columns2')),
            inline(chip('Comfortable · 32px'), chip('Dense · 28px'), chip('Small · 24px')),
            actions(button('Save',size='comfortable'),button('Review',size='md'),button('Open',size='sm'))),
            'Primary and accent remain distinct emphasis levels; destructive intent keeps its own colour and word.')
        + sample('State strip · same button, different facts', stack(
            actions(button('Save').replace('comfortable','comfortable hover'), button('Save').replace('comfortable','comfortable focused'),button('Save',busy=True),button('Save',disabled=True)),
            '<span class="caption">Rest · hover · keyboard focus · busy · unavailable</span>',
            '<span class="reason">Select a target before saving.</span>'),
            'Busy is paint, not automatic disablement. A visible reason explains unavailable actions.')
        + sample('IconButton · 28px desktop boxes', inline(ip('pencil','Rename'),ip('columns2','Open beside'),ip('ellipsis','More',True),ip('archive','Archive',focused=True),ip('trash2','Delete')),
            'Muted and faint actions gain emphasis on interaction. Danger keeps its semantic label.')
        + sample('Touch treatment · separate 44px targets', actions(button('Save changes',size='touch'),button('Cancel','quiet',size='touch'),ip('ellipsis','More',touch=True)),
            'Do not expand every desktop list row to touch dimensions.'), columns=2),
    section('Selection and links', ['Segmented','Switch','Link','LinkButton'],
        sample('Segmented · selected / available / unavailable', '<div class="segmented" role="radiogroup" aria-label="View"><button role="radio" aria-checked="true" class="active">List</button><button role="radio" aria-checked="false">Board</button><button role="radio" aria-checked="false" aria-disabled="true">Timeline</button></div><p class="caption" style="margin-top:10px">Timeline is unavailable for this view.</p>')
        + sample('Native semantics, quiet decoration', stack(switch('Include resting sessions',True),switch('Show archived sessions',False),inline('<a href="#ink-link">Open source</a>', '<a href="#accent-link" style="background:#f0eaf5;padding:3px 6px;border-radius:5px">Open station</a>',button('View result','ghost','external-link'))),
            'Link variants retain one recognisable underline voice. LinkButton remains an action with link-like emphasis.')),
    section('Facts are not identity colours', ['StateDot','StateWord','CiMark','Chip','Kbd','Refusal'],
        sample('Lifecycle facts · active / attention / unavailable', stack(
            inline(*[life_state(s) for s in ['working','stopping','settled','queued','needs you']]),
            inline(*[life_state(s) for s in ['returned','resting','gone','broken','lost','unread','idle']]),
            inline(icon('check-circle2'),'<span>Checks passed</span>',icon('x'),'<span>Checks failed</span>')),
            'Use the source lifecycle word. Resting, gone and idle have no active dot in the real kit; silence is intentional.')
        + sample('Metadata / source hue / refusal', stack(
            inline(chip('dev-brian'),chip('Ready','green'),chip('Waiting','amber'),chip('Failed','red'),chip('Selected','lavender')),
            inline(chip('Today','sage'),chip('Workers','lavender'),chip('Pull Requests','ochre'),chip('Backlog','rose')),
            '<p class="caption"><kbd>⌘</kbd> <kbd>↵</kbd> save · <kbd>Esc</kbd> cancel</p>',
            '<p class="reason" role="alert">This station no longer owns the session.</p>'),
            'Scarf/source association is separate from the green, amber and red words describing state.')),
    section('Small marks, consistent weight', ['Icon','ToolGlyph','ProgramMark','ProgramFace','Tip'],
        sample('Chrome and board glyphs', inline(*[inline(icon(n),f'<span class="caption">{esc(label)}</span>') for n,label in [('search','Search'),('settings','Settings'),('git-pull-request','Pull request'),('mouse-pointer2','Select'),('hand','Pan'),('pencil','Draw'),('type','Text'),('message-circle','Comment')]]),
            'Lucide marks share a slot and stroke weight. A vendor or board glyph is never replaced with a tiny Tendy.')
        + sample('Program identity and a focus tooltip', stack(inline(icon('terminal'),'<strong>Shell</strong>',chip('Program')),inline(icon('bot'),'<strong>Unknown program</strong>',chip('Fallback mark')),inline(ip('columns2','Open beside',focused=True),'<span style="background:var(--ink);color:var(--paper);border-radius:6px;padding:5px 9px">Open beside · ⌘↵</span>')),
            'Use the supplied provider label/mark when available; this fallback specimen avoids inventing a vendor identity.')),
    section('Dark and narrow counterparts', ['Press','Segmented','Chip'],
        sample('Dark proposal · lifted surface, readable labels','<div class="dark" style="padding:20px;border-radius:9px">'+stack(actions(button('Save changes'),button('Cancel','quiet')),state('needs you'),field('Name','Review authentication'))+'</div>',
            'Proposed dark counterpart. Token contrast still needs the application’s contrast checks.')
        + sample('Narrow pane · wrapping actions','<div style="width:300px;max-width:100%">'+field('Goal','Ship a working preview')+actions(button('Save changes'),button('Cancel','quiet'))+'</div>',
            'Controls retain readable text rather than shrinking to fit a decorative shape.')),
    ],
    'Press IconButton Segmented Switch Link LinkButton StateDot StateWord CiMark Chip Kbd Refusal Icon ToolGlyph ProgramMark ProgramFace Tip',
    ['primitives.tsx','view.tsx','icons.tsx','tip.tsx','design-system.css'])


# 02 — chrome and rows: one visual language without defining station workflows.
worker_rows = row('Fix authentication callback','Use the existing redirect state.','working',actions(button('Open','quiet',size='sm'),ip('ellipsis','More')),chips=['THE-3697','dev-brian'],leading=icon('bot')) \
    + row('Security review','Which behaviour should we preserve?','needs you',button('Answer',size='sm'),selected=True,leading=icon('bot')) \
    + row('Verify error handling','Nested session · same owner','queued',tail='12m',indent=24)
specimen_board('02-navigation-rows.html','Navigation, rows and relationships',
    'Stable places for stations, sessions and authored work. Dense layouts remain useful; softness comes from tokens rather than oversized cards.', [
    section('A consistent route into work',['SidebarSection','SidebarRow','PaneTab','PaneTabs','NavArrows'],
        sample('Station rail · authored hierarchy','<div style="max-width:350px">'+plate('Workers',
            row('Callback review','dev-brian','working',selected=True,leading=icon('bot'),tail='3m')
            +row('Edge cases','Nested session','needs you',leading=icon('bot'),indent=20,tail='7m'),count='3',controls=ip('plus','Add session'))
            +plate('Backlog','',count='12',facts='Collapsed station · local')+'</div>',
            'Source identity, counts and lifecycle remain legible. An authored nested row does not imply new core workflow rules.')
        + sample('Tabs · active, background and unread',stack(inline(ip('chevron-left','Back'),ip('chevron-right','Forward',disabled=True),'<span class="caption">Back to Workers</span>'),tabs(['Today','Workers · working','Callback review · unread']),actions(ip('plus','Add tab'),ip('columns2','Split pane'),ip('ellipsis','Pane menu'))),
            'Background labels remain quiet. Focus and unread state are distinct from source hue.')),
    section('Headers own their state',['PageHeader','SessionHeader','HeaderState'],
        sample('Station header and factual recovery',stack(inline(icon('git-pull-request'),'<h3>Pull Requests</h3>','<span class="spacer"></span>',button('Filters · 1','quiet','search',size='sm'),ip('ellipsis','Station menu')),
            '<p class="caption">get-theo-ai/monorepo · 45 open · read 3m ago</p>',
            notice('Pull Requests unavailable','Tend cannot reach dev-brian. Last observed PR facts remain visible.','lost',button('Reconnect','quiet',size='sm'),source='Tend')),
            'The sentence and recovery verb belong to this header’s owner, not to a generic happy/sad character.')
        + sample('Session title · inline rename + ancestry',stack(field('Session name','Verify callback compatibility'),actions(button('Save',size='sm'),button('Cancel','ghost',size='sm')),
            inline('<a href="#parent">Authentication review</a>',icon('chevron-right'),'<span>Verify callback compatibility</span>'),
            inline(state('working'),chip('THE-3697'),'<a href="#board">Workers › Review</a>')),
            'Ref chips, parent links and life state keep their existing authors and destinations.')),
    section('Rows at work',['Plate','Row','PrRow','LandingBar','LandingLegend','StateChip','StationView'],
        sample('Sessions · normal, selected, nested, visible next action',plate('Live',worker_rows,count='3',facts='1 needs you · 1 queued'),
            'Normal row actions stay in flow where the caller requests visible layout. The source owns the Answer action.',full=True)
        + sample('Inline rename / fold / authored group',plate('Review',row('Review callback','',buttons=field('Rename session','Review callback')+actions(button('Save',size='sm'),button('Cancel','ghost',size='sm'))),count='2')
            +'<div class="row folded">'+icon('chevron-right')+'<strong>Resting</strong><span class="muted">4</span></div>',
            'StationView’s default projection composes these same groups, rows, notes and lead actions.')
        + sample('PR facts and gate vocabulary',stack(row('#3747 · Verify Deadline promotion support','@alanpog · THE-5610','needs you',button('Review',size='sm'),tail='3d'),gates()),
            'CI / Review / Rebase / Merge remain authored evidence. Source ochre does not replace gate status.')
        + sample('Dense PR lane · fixed gates, flexible title','<div style="min-height:80px">'+
            '<div class="row" style="min-height:40px;padding:4px 0">'+state('ready')+'<span class="mono">#3747</span><span class="row-main">Verify Deadline promotion</span>'+button('Review',size='md')+'<span class="mono">3d</span>'+ip('ellipsis','PR actions')+'</div>'+gates(('', '', 'warn', 'none'))+'</div>',
            'Compact desktop control sizing survives the new language. At narrow widths, facts wrap instead of hiding the next action.')
        + sample('420px row with a long ask','<div class="narrow">'+row('Review authentication redirect-state preservation','Should the original redirect URL survive a second sign-in attempt?','needs you',button('Answer',size='sm'))+'</div>',
            'Long source text must wrap and actions must remain reachable.')),
    section('Subagents and linked work',['SubagentCard','SubagentDeck','LinkedCard','EmptyState'],
        sample('Zero sessions',empty('No sessions here yet','An authored action can start work when you choose.',button('New session','quiet','plus')))
        + sample('One card uses the available width',plate('Workers',row('Audit callback behaviour','Model · high effort · 8m','working',actions(button('Open beside','quiet','columns2',size='sm'),ip('ellipsis','More')),leading=icon('bot')),count='1'),
            'Do not reserve empty columns beside a lone card.')
        + sample('Several cards / collapsed summary', '<div class="cols">'+
            '<div class="option">'+inline(icon('bot'),state('working'))+'<strong>Check callback state</strong><p>Model · high effort</p><p>Reading the prior handler.</p></div>'+
            '<div class="option">'+inline(icon('bot'),state('needs you'))+'<strong>Review recovery path</strong><p>Model · medium effort</p><p>Which fallback is intended?</p></div></div>'+
            '<div class="row folded">'+icon('chevron-right')+'Workers · 2 '+chip('1 working','green')+chip('1 needs you','amber')+'</div>')
        + sample('LinkedCard · selected / gone', '<div class="cols"><div class="option selected"><small>Workers › Review</small><strong>Callback compatibility</strong>'+state('working')+'<p>Agent reading the source.</p></div><div class="option" style="opacity:.6"><small>Former session</small><strong>Old callback review</strong><p>gone · 3d</p></div></div>',
            'Gone is not a link. A selection ring does not recolour the object’s identity.')),
    section('Move and arrange',['Grip','CarryGhost','DropLine','RegionRow'],
        sample('Grab / carry / insert',stack(inline(ip('grip-vertical','Move session'),'<span>Review authentication</span>'),'<div class="ghost-row">'+icon('grip-vertical')+' Review authentication <span class="muted">· carrying</span></div>','<div class="drop-line"></div>',row('Fix callback recovery','Drop before this row')),
            'Dragging gets a small elevation and precise insertion line, not a leaf animation.')
        + sample('Regions · resizable, stacked, tucked', '<div style="display:grid;grid-template-columns:1fr 8px 1fr;gap:10px"><div class="option"><strong>Conversation</strong><p>Independent scroll region</p></div><div role="separator" aria-orientation="vertical" style="background:var(--line);border-radius:4px"></div><div class="option"><strong>Evidence</strong><p>Independent scroll region</p></div></div>'+actions(button('Restore board','quiet','panel-right',size='sm')),
            'RegionRow retains split, stacked and tucked states. Resizing changes layout, not station meaning.')),
    ],
    'SidebarSection SidebarRow PaneTab PaneTabs NavArrows PageHeader SessionHeader HeaderState Plate Row PrRow LandingBar LandingLegend StateChip StationView SubagentCard SubagentDeck LinkedCard EmptyState Grip CarryGhost DropLine RegionRow',
    ['rows.tsx','panes.tsx','regions.tsx','carry.tsx','station-view.tsx'],hue='lavender')


# 03 — conversation primitives, including non-happy paths and actual identity.
specimen_board('03-conversation.html','Conversation without lost context',
    'Ordinary transcript and composer components use the shared language. Only the dedicated companion canvas applies the local leaf enclosure.', [
    section('Authorship stays visible',['UserTurn','MailTurn','Prose'],
        sample('Human / assistant / delivered Messages',
            stamped('You','Keep the auth work in scope.','user','You · 10:24')+
            stamped('Tendy',prose('I will compare the existing callback and the proposed behaviour before changing anything.'),'agent','Today assistant')+
            stamped('Messages','The callback evidence is ready to compare.','mail','Messages · from Review worker'),
            'Human turns, agent prose and delivered coordination remain distinct channels.')
        + sample('Sending / queued / failed',
            stamped('You','Check the fallback too.','user','You · Sending…')+
            stamped('You','Preserve the current route.','user','You · Queued…')+
            stamped('You','Keep the auth work in scope.','user','You · Not delivered')+
            notice('Message not delivered','The session connection was lost.','error',actions(button('Retry','quiet',size='sm'),button('Delete','ghost',size='sm'))),
            'Retry belongs to a known failed delivery, not an unknown send outcome. Existing optimistic and retry semantics remain with the owner.')),
    section('Composing states',['Composer','DefaultConversationFooter'],
        sample('Empty / recipient / provider metadata',stack(composer(),'<p class="caption">Model · high effort · usage 28% · exact recipient shown above the field</p>'),
            'Provider/model/effort controls stay compact. An empty draft does not imply permission to retarget it.')
        + sample('Draft / attachment / running',stack(inline(chip('callback.png'),ip('x','Remove callback image')),composer('Keep the auth work in scope.',running=True),state('working')),
            'During a running turn, Stop is distinct from sending a follow-up. Attachment chips stay with their draft.')
        + sample('Continue after interruption',composer('',continuation=True),
            'Continue is offered only when the conversation has a continuation action and the draft is empty.')
        + sample('Unavailable keeps the draft',stack(notice('Session unavailable','Cannot reach Today assistant.','lost',button('Reconnect','quiet',size='sm'),source='Tend'),composer('Keep the auth work in scope.',blocked=True)),
            'Availability affects Send; neither the recipient nor the draft silently changes.')
        + sample('Phone composer · readable input and touch target','<div class="phone">'+composer('Review the callback.',phone=True)+'</div>',
            'Native textarea and attachment affordances remain native semantics. No ornamental contour clips the field.')
        + sample('Bare composer inside an authored pane','<div class="composer"><textarea aria-label="Message to Review worker">Please compare both traces.</textarea>'+actions(ip('paperclip','Attach'),button('Send',icon_name='arrow-up'))+'</div>',
            'The public bare/footer slots allow composition without duplicating a header.')),
    section('Tools and real evidence',['Trace','DefaultConversationToolHeading','DefaultConversationToolBody'],
        sample('Folded traces · each supplied tool kind', ''.join('<div class="trace"><header>'+icon('chevron-right')+icon(g)+'<strong>'+label+'</strong><code>'+arg+'</code></header></div>' for g,label,arg in [
            ('sparkles','Thinking',''),('terminal','Bash','bun test auth'),('file','Read','callback.ts'),('package','Skill','review'),('wrench','MCP','tend.sessions'),('pencil','Edit','callback.ts'),('external-link','Web','source reference'),('mouse-pointer2','Board','selection')]),
            'Heading overrides are presentational; tool names and opaque transport facts keep their owner.')
        + sample('Expanded edit and failed command','<div class="trace"><header>'+icon('chevron-down')+icon('pencil')+'<strong>Edit</strong><code>callback.ts</code></header><div class="body"><pre class="code"><span class="diff-remove">- return "/";</span>\n<span class="diff-add">+ return originalRedirect;</span></pre></div></div>'+
            '<div class="trace"><header>'+icon('chevron-down')+icon('terminal')+'<strong>Bash</strong>'+state('failed')+'</header><div class="body">'+codeblock('auth.test.ts: expected redirect state to survive')+'</div></div>',
            'Added/removed/context/hunk semantics stay readable. Do not paint all evidence lavender.')),
    section('Answers and secret input',['OptionCard','SecretField'],
        sample('Choice · recommended, selected, unchosen', '<div class="option"><strong>○ A · Preserve existing redirect</strong>'+chip('Recommended','lavender')+'<p>Use the recorded return location.</p></div><div class="option selected" style="margin-top:10px"><strong>◉ B · Return to the station</strong><p>Selected answer</p></div><div class="option faded" style="margin-top:10px"><strong>○ C · Ask each time</strong><p>Other answer after selection</p></div>',
            'Radio semantics and keyboard focus accompany the ring; colour alone is not the answer.')
        + sample('SecretField · masked, waiting, retained on refusal',stack(field('Secret requested by the tool','example-secret',kind='password',reason='Enter sends to the requesting tool. Escape clears.'),'<p class="caption"><kbd>↵</kbd> submit · value never becomes a conversation draft</p>',notice('Secret was not accepted','The requesting tool refused this value.','error')),
            'Keep password semantics and the tool-only delivery boundary. Tendy never repeats the secret.')),
    section('Activity, initial load and widgets',['DefaultConversationActivity','DefaultConversationInitialLoading','DefaultConversationWidget'],
        sample('Waiting for the first transcript / truthful activity',stack('<div><div class="skeleton"></div><div class="skeleton short"></div><div class="skeleton"></div></div>',inline(icon('leaf'),state('working'),'<span class="caption">Reading callback.ts</span>'),inline(icon('leaf'),'<span class="caption">compacting · supplied by the program</span>')),
            'Skeletons are loading paint. A source-provided busy word is not replaced by a fabricated task phase.')
        + sample('Widget · state, timestamp, plain and expanded',stack(row('Checks complete','Source widget line','settled'),'<p class="mono">10:24 · Read callback.ts</p>',codeblock('2 paths compared\n1 question remains'),button('Show complete widget','ghost','list',size='sm')),
            'The default preview limits paint to 10 lines. The complete accepted widget remains available.')),
    ],
    'UserTurn MailTurn Prose Composer DefaultConversationFooter Trace DefaultConversationToolHeading DefaultConversationToolBody OptionCard SecretField DefaultConversationActivity DefaultConversationInitialLoading DefaultConversationWidget',
    ['chat.tsx','conversation.tsx','secret-field.tsx','usage-limit.tsx'],hue='lavender')


# 04 — menus stay ordinary rectangles; announcements get a proposed host mapping.
specimen_board('04-menus-feedback.html','Menus, search and feedback',
    'Quiet rectangular overlays, clear selection and exact source wording. Shared feedback primitives remain distinct from their proposed Tendy announcement host.', [
    section('Menus and contextual actions',['Menu','MenuButton','ContextMenu'],
        sample('Anchored menu / keyboard state',stack(actions(button('More','quiet','ellipsis'),button('Open beside','ghost','columns2')),menu([
            {'label':'Rename','key':'R'},{'label':'Open beside','key':'⌘↵','tone':'selected'},
            {'separator':True},{'label':'Keep visible','checked':True},{'label':'Archive','key':'⌫'},
            {'label':'Delete permanently','tone':'danger'}])),
            'Same actions can be opened from More, keyboard or context menu; destructive colour does not imply authorization.')
        + sample('Choice / multi-pick / blocked reason', '<div class="cols">'+menu([{'label':'Model','checked':True},{'label':'Balanced'},{'label':'Fast'},{'label':'Unavailable model','disabled':True,'reason':'Not offered by this program.'}])+menu([{'label':'Local','checked':True},{'label':'dev-brian','checked':True},{'label':'dev-sam'},{'separator':True},{'label':'Apply selection'}])+'</div>',
            'Switch and choice rows retain their states. An unavailable row remains explainable.')),
    section('Command palette',['Palette','PaletteRow'],
        sample('Search with sections, selection and shortcuts', stack(field('Jump to','callback',placeholder='Search stations and sessions'),'<small>SESSIONS</small>',
            row('Callback compatibility','Workers · dev-brian','working',selected=True,leading=icon('bot'),tail='↵'),
            row('Authentication review','Pull Requests · #3697','needs you',leading=icon('git-pull-request'),tail='⌘↵'),
            '<small>STATIONS</small>',row('Workers','3 live sessions',leading=icon('bot'))),
            'Palette rows can be selected, checked, disabled and source-labelled. Search does not invent workflow semantics.')
        + sample('No matches / phone shell', '<div class="phone">'+inline(ip('chevron-left','Back'),'<strong>Jump to</strong>')+field('Search','unmatched query')+empty('No matching results','Try another name or station.')+'</div>',
            'Phone, shell and sheet compositions use the same result meaning.')),
    section('Feedback is specific',['Banner','Toast','Suggestion'],
        sample('Banner · warning and lost owner',stack(notice('Waiting for the machine','Connection to dev-brian is being established.','warning',source='Tend · dev-brian'),notice('Station unavailable','The Workers source could not be loaded.','lost',button('Open Machines','quiet',size='sm'),source='Tend')),
            'Recovery controls appear only when the caller supplies them. Long details remain visible.')
        + sample('Toast · info, warning, refusal; transient and standing',stack(notice('Saved','The settings file was saved.','info'),
            '<div>'+notice('Attachment refused','A prompt can carry at most four images.','error')+'<div class="expiry"></div><small>Time left before this local announcement disappears</small></div>',
            notice('Permission required','This operation needs an explicit grant.','warning')),
            'Transient expiry is not task progress. Persistent notices have no expiry hairline.')
        + sample('Suggestion · actionable, dismissible, paused expiry',stack(notice('Session moved','Moved to Review.','info',actions(button('Undo','quiet','rotate-ccw',size='sm'),ip('x','Dismiss suggestion'))),'<div class="expiry"></div>','<small>Expiry paused while the pointer is over this suggestion.</small>'),
            'Stays-on-press and persistent suggestions retain the caller’s lifetime rules.')
        + sample('Proposed companion routing · not a new public export',stack(row('Pull Requests · Question #3697','Choose the authentication behaviour','needs you',actions(button('Open',size='sm'),button('Clear','quiet',size='sm'))),row('Tendy','Today assistant · Draft: Keep the auth work in scope.','',button('Send',size='sm'))),
            'Map an announcement to its source. Clear removes the local announcement, not the unanswered question. The dedicated companion board supplies the local leaf.')),
    section('Confirmation is explicit',['Confirm'],
        sample('Destructive action', '<div style="padding:16px;background:#f0edf1;border-radius:10px"><div class="option" style="background:var(--surface);max-width:380px;margin:auto"><h3>Delete this session?</h3><p style="margin:10px 0 16px">The session and its recorded words will be removed.</p>'+actions(button('Cancel','quiet'),button('Delete session','danger'))+'</div></div>',
            'A descriptive action label is more important than an expressive mascot.')
        + sample('Non-destructive confirmation', '<div class="option"><h3>Restore this session?</h3><p style="margin:10px 0 16px">The archived session returns to its recorded station.</p>'+actions(button('Cancel','quiet'),button('Restore'))+'</div>',
            'Ordinary dialog boundaries; no leaf enclosing every modal.')),
    ],
    'Menu MenuButton ContextMenu Palette PaletteRow Banner Toast Suggestion Confirm',
    ['overlays.tsx','menu-button.tsx','time-left.tsx'])


# 05 — complete form vocabulary, settings and exact request ownership.
specimen_board('05-intake-settings.html','Forms, settings and requests',
    'Readable native fields, explicit refusals and exact parties. Station-authored inputs retain their own schema and authority.', [
    section('Intake building blocks',['Intake','IntakeField','IntakeGrid','IntakeText','IntakeInput','IntakeChoice'],
        sample('Desktop intake · text, long text and choices',stack('<h3>New session</h3>', '<div class="cols">'+field('Name','Review authentication')+select('Machine',['local','dev-brian'],'dev-brian')+'</div>',field('Goal','Compare the original redirect behaviour with the proposed callback.',multiline=True),
            inline(button('Provider · Shell','quiet','terminal',size='sm'),button('Model · Default','quiet',size='sm')),actions(button('Start',icon_name='play'),button('Cancel','ghost'))),
            'These are schema-owned inputs; the kit provides the form and action treatment.')
        + sample('Invalid / submitting / refusal',stack('<div class="invalid">'+field('Directory','',reason='Choose a directory before starting.',placeholder='/workspace/project')+'</div>',actions(button('Start',disabled=True),button('Start',busy=True)),notice('Could not start','The selected machine is unavailable.','error'),field('Name','Review authentication')),
            'An unsuccessful action retains the entered values and the source’s reason.')
        + sample('Phone intake · native controls','<div class="phone">'+inline(button('Cancel','ghost',size='touch'),'<strong>New session</strong>')+stack(field('Name','Review authentication'),select('Machine',['local','dev-brian'],'dev-brian'),field('Due date','2026-10-07',kind='date'),field('Goal','Compare the callback paths.',multiline=True),button('Start',size='touch'))+'</div>',
            'The date control is a native semantic-control specimen, not a new public IntakeDate export.')
        + sample('Open choice menu / field labelling',stack('<span class="caption">Machine</span>',button('dev-brian','quiet','chevron-down'),menu([{'label':'local'},{'label':'dev-brian','checked':True},{'label':'dev-sam'}]),field('Branch','codex/callback-review',reason='A plain text value supplied to this action.')),
            'IntakeChoice renders a menu or phone sheet. Monospace is for identifiers, not every label.')),
    section('Actions within the region',['RegionIntake','RegionActions','StationSettings','StationRefusal'],
        sample('Region action strip and inline intake',stack(actions(button('New session','quiet','plus'),button('Configure','ghost','settings'),ip('ellipsis','More region actions')),
            '<div class="option"><strong>Spawn session</strong>'+field('Name','Review the callback')+actions(button('Start',size='sm'),button('Cancel','ghost',size='sm'))+'</div>'),
            'These affordances are derived from authored actions; styling adds no verbs.')
        + sample('StationSettings · schema field families',stack('<h3>Configure Workers</h3>','<p class="caption">Settings file · stations/workers/settings.json</p>',
            '<div class="cols">'+field('Display name','Workers')+select('Machine',['local','dev-brian'],'dev-brian')+'</div>',
            field('Repositories','get-theo-ai/monorepo\ntend',multiline=True),switch('Include resting sessions',True),actions(button('Fix with an agent','quiet','sparkles'),button('Cancel','ghost'),button('Save'))),
            'Standalone, embedded and phone layouts share the same settings schema.')
        + sample('Saving / refusal keep values',stack(field('Display name','Workers'),actions(button('Save',busy=True)),notice('Settings not saved','The settings file changed while this form was open.','error')),
            'Saving is a state of this form, not a global Tendy pause.')
        + sample('Station refusal and available recovery',notice('Station source unavailable','The Workers configuration could not be loaded.','lost',actions(button('Fix with an agent','quiet','sparkles',size='sm'),button('Open Machines','quiet',size='sm')),source='Tend'),
            'Only the supplied recovery actions appear; retain the source sentence.')),
    section('Request ledger',['RequestList'],
        sample('Pending · exact sender and opaque input',stack(row('Compare callback behaviour','from Pull Requests','waiting',tail='4m'),codeblock('{\n  "question": "Preserve redirect state?",\n  "ref": "#3697"\n}'),button('Refuse','quiet',size='sm')),
            'Kind and input are the sender’s data. The core does not infer a PR workflow from this JSON.')
        + sample('Settled · exact answerer and result',stack(row('Compare callback behaviour','to Workers','settled',tail='2m'),'<p class="caption">Settled by Review worker</p>',codeblock('{\n  "result": "Evidence is ready",\n  "paths": ["original", "proposed"]\n}')),
            'Authorship remains visible alongside the returned result.')
        + sample('Refuse intake / retained reason',stack(row('Compare callback behaviour','from Pull Requests','waiting'),field('Why not, in one line','The reference is no longer available.'),actions(button('Keep request','quiet',size='sm'),button('Refuse','danger',size='sm')),notice('Could not submit refusal','The receiver connection was lost.','error')),
            'Refusal is a deliberate answer, not a toast dismissal.')
        + sample('Refused / empty / scalar result',stack(row('Compare callback behaviour','refused by Review worker','refused'),prose('The reference is no longer available.'),codeblock('Result\n"No matching source"'),empty('No request stands here.')),
            'Object, array and scalar payloads remain readable without replacing them with inferred status.')),
    ],
    'Intake IntakeField IntakeGrid IntakeText IntakeInput IntakeChoice RegionIntake RegionActions StationSettings StationRefusal RequestList',
    ['intake.tsx','view.tsx','station-settings.tsx','request-list.tsx'],hue='sage')


# 06 — providers and files, where functional geometry matters more than decoration.
specimen_board('06-providers-files.html','Programs, files and evidence',
    'Shared colour and controls around specialist content. Provider identity, code, saved-file provenance and conflict handling remain precise.', [
    section('Programs and their availability',['ProgramTrigger','ProgramMenu','ProgramPicker','ProviderModelMenu','LegacyModelSection'],
        sample('Provider trigger / program picker',stack(inline(button('Provider','quiet','bot',size='sm'),button('Provider','quiet','terminal',size='sm')),
            menu([{'label':'Current program','checked':True},{'label':'Shell','reason':'Installed on dev-brian'},{'label':'Other program','disabled':True,'reason':'Sign in on this machine to use it.'}]),
            '<p class="caption">Unavailable rows remain focusable with their explanation.</p>'),
            'Program marks come from program identity. This specimen uses neutral fallback marks, not fabricated logos.')
        + sample('Provider/model rail · current vs browsed', '<div style="display:grid;grid-template-columns:135px minmax(0,1fr);gap:12px"><div>'+menu([{'label':'Current','checked':True},{'label':'Other provider','tone':'selected'}]).replace('class="menu"','class="menu" style="min-width:0;width:100%"')+'</div><div>'+field('Search models','',placeholder='Search models or routes')+menu([{'label':'Balanced','checked':True},{'label':'Fast'},{'label':'Deep reasoning'}])+'<div class="row folded">'+icon('chevron-right')+'Legacy models (4)</div></div></div>',
            'Browsing another provider is not selecting it. Legacy models expand during matching search.')
        + sample('Loading / no programs / failed read',stack('<div class="inline">'+icon('leaf')+'<span>Loading programs…</span></div>',empty('No programs','No programs were offered by this machine.'),notice('Could not read programs','Cannot reach dev-brian.','lost')),
            'These states keep source availability separate from the current conversation’s draft.')
        + sample('Phone provider row and expanded legacy list','<div class="phone">'+row('Provider','Current program',buttons=ip('chevron-right','Choose provider'))+menu([{'label':'Current program','checked':True},{'label':'Shell'},{'label':'Unavailable program','disabled':True,'reason':'Program is not installed.'}])+'<hr><strong>Legacy models (2)</strong>'+menu(['Earlier model','Earlier fast model'])+'</div>',
            'A full choice row gives touch space without enlarging every desktop trigger.')),
    section('A working file editor',['FileEditor'],
        sample('Dirty file · source and save state',stack(inline(icon('file'),'<strong>callback.ts</strong>','<span class="spacer"></span>',chip('Unsaved','amber'),button('Discard','ghost',size='sm'),button('Save',size='sm')),
            '<p class="mono">dev-brian · /workspace/app/src/callback.ts</p>',
            codeblock('1  export function redirect(state: State) {\n2    const original = state.returnTo;\n3    return original ?? "/";\n4  }'),
            '<p class="caption">Completion available · TypeScript</p>'),
            'FileEditor owns source/preview and optional chrome. The host can supply its own header without duplicating it.',full=True)
        + sample('Conflict · retained draft, explicit saved-copy choice',stack(notice('The saved file changed','Reload the saved copy or keep this draft before saving.','warning'),
            inline(chip('Conflict','red'),button('Reload saved','danger',size='sm'),button('Save',disabled=True,size='sm')),
            codeblock('return originalRedirect; // your unsaved draft')),
            'Conflict is not erased by a cheerful success animation.')
        + sample('Saving / failed open / unavailable completions',stack(inline(chip('Saving','amber'),button('Save',busy=True,size='sm')),
            notice('Could not open callback.ts','The recorded machine is unavailable.','lost'),
            inline(chip('Completions unavailable','amber'),'<span class="caption">Editing the retained buffer remains distinct.</span>')),
            'The design does not invent a readOnly prop: each state follows FileEditor’s existing model and transport.')
        + sample('Selection / shared lines / agent cue',stack('<pre class="code">1  function redirect(state) {\n<span style="background:#e6ddec">2    return state.returnTo;</span>\n3  }</pre>',
            actions(button('Lines 2–2','accent','arrow-up-right',size='sm'),ip('ellipsis','More for selection')),
            notice('Review worker points to line 2','This is where the original target is preserved.','info',button('Go to lines','quiet',size='sm'),source='Workers · Review worker')),
            'A standing agent cue differs from transient human selection. Find/reveal/selection anchors keep line precision.')
        + sample('Editor and authored companion region','<div class="cols"><div>'+codeblock('return originalRedirect;')+'</div><div class="option"><strong>Board</strong><p>Related source evidence</p></div></div>',
            'The optional companion slot uses a split at wide widths and stacks when narrow. It is not automatically the Tendy leaf.')),
    section('Markdown and code meaning',['MarkdownPreview'],
        sample('Reading surface · headings, quotes and lists','<div><h3>Callback review</h3>'+prose('Preserve the original return location when sign-in completes.')+'<blockquote style="border-left:2px solid var(--line-strong);margin:12px 0;padding-left:12px;color:var(--muted)">The source of truth is the recorded redirect state.</blockquote><ul><li>Compare the two paths.</li><li>Keep the original behaviour.</li></ul><label class="switch"><input type="checkbox" checked disabled>Evidence collected</label><p style="margin:12px 0"><a href="#source-file">Open source</a> · <code>state.returnTo</code></p>'+codeblock('const target = state.returnTo ?? "/";')+'</div>',
            'Geist prose, monospace code, semantic headings and links. No handwritten code or leafy reading page.')
        + sample('Table / diff / external media placeholder', '<table class="matrix"><thead><tr><th>Path</th><th>Observed behaviour</th></tr></thead><tbody><tr><td>Original</td><td>Preserves return location</td></tr><tr><td>Proposed</td><td>Requires comparison</td></tr></tbody></table><pre class="code"><span class="diff-remove">- return "/";</span>\n<span class="diff-add">+ return originalRedirect;</span></pre><div class="option"><small>Image reference</small><p>External image · alternative text remains readable</p></div>',
            'Tables, task lists, image references and raw HTML treatment retain the renderer’s existing safe reading behavior.')),
    ],
    'ProgramTrigger ProgramMenu ProgramPicker ProviderModelMenu LegacyModelSection FileEditor MarkdownPreview',
    ['program-menu.tsx','provider-model-menu.tsx','legacy-model-section.tsx','file-editor.tsx','markdown-preview.tsx'],hue='ochre')


# 07 — exact authored palette exceptions and time semantics.
board_colors=[('Ink','#1a1a1c'),('Accent','#5b63c9'),('Green','#387f4b'),('Amber','#a06b0d'),('Brick','#a2543f'),('Muted','#6a6a72')]
tool_names=[('mouse-pointer2','Select'),('hand','Hand'),('sparkles','Smart draw'),('square','Rectangle'),('board-diamond','Diamond'),('board-ellipse','Ellipse'),('arrow-up-right','Arrow'),('board-line','Line'),('pencil','Pencil'),('type','Text'),('board-eraser','Eraser'),('message-circle','Comment')]
specimen_board('07-board-time.html','Boards, time and specialist surfaces',
    'The surrounding controls become softer; authored board colours, spatial geometry, clocks and actual resource progress keep their own meaning.', [
    section('Board chrome',['Island','IslandRule','IslandSwatch','IslandKey','IslandVerb','ToolStrip','ToolGlyph'],
        sample('Floating tools · selection and verbs','<div class="toolbar">'+''.join(ip(g,n,active=i==0) for i,(g,n) in enumerate(tool_names))+'</div><hr>'+inline('<kbd>V</kbd> Select','<kbd>H</kbd> Hand',button('Group','quiet',size='sm'),button('Delete','danger',size='sm')),
            'ToolGlyph samples stand for the board’s tool marks. Island separates groups with rules and shows existing shortcuts.')
        + sample('Authored swatches · preserved palette','<div class="swatches">'+''.join(f'<div style="min-width:72px"><button type="button" aria-label="{n}" style="width:24px;height:24px;background:{c};border:0;border-radius:50%;outline:{"2px solid #0a87b8" if n=="Accent" else "none"};outline-offset:3px"></button><p class="caption">{n}</p><code style="font-size:10px">{c}</code></div>' for n,c in board_colors)+'</div>',
            'These are actual light board-palette values, not station source hues. Selection #0a87b8 remains independent of shape colour.')
        + sample('Phone tool strip / More','<div class="phone"><div class="toolbar">'+''.join(ip(g,n,active=i==0,touch=True) for i,(g,n) in enumerate([tool_names[0],tool_names[1],tool_names[2],tool_names[3],tool_names[6]]))+ip('ellipsis','More tools',touch=True)+'</div>'+menu(['Diamond','Ellipse','Line','Text','Eraser'])+'</div>',
            'Phone tools use a compact subset and explicit More; this is board-only, not a global station drawing toolbar.')
        + sample('Island control states',inline(ip('mouse-pointer2','Select',active=True),ip('pencil','Pencil',focused=True),button('Bring forward','quiet',size='sm'),button('Group','quiet',disabled=True,size='sm'),'<kbd>⌘G</kbd>'),
            'An unavailable grouping action keeps its meaning and explanation; source hues do not imply tool eligibility.')),
    section('Tabs, zoom and another person’s presence',['BoardTabs','ZoomPill','Presence','Dock','LinkedCard'],
        sample('Board tabs / zoom',stack(tabs(['Callback map','Evidence','+']),actions(ip('zoom-out','Zoom out'),button('100%','quiet',size='sm'),ip('zoom-in','Zoom in'),button('Fit','ghost','maximize2',size='sm'),button('1:1','ghost',size='sm'))),
            'Zoom remains board-world geometry. It is never needed to make an ordinary station form fit.')
        + sample('Selected object / agent presence / tucked board','<div class="chart-zone"><div style="position:absolute;right:15px;top:10px;color:#b0388e;font-size:12px">'+icon('bot')+' Review worker</div><div style="display:inline-block;border:1px solid #387f4b;color:#387f4b;padding:16px 24px;margin:26px 12px;outline:2px solid #0a87b8;outline-offset:4px">Original callback</div><div class="option" style="display:inline-block;border-style:dashed;border-color:#b0388e"><strong>Review worker</strong><small>Linked session · working</small></div></div>'+actions(button('Restore board','quiet','panel-right',size='sm')),
            'Shape colour, human selection and agent presence are different channels. Presence #b0388e and selection #0a87b8 retain the actual shared light tokens.')),
    section('Waiting is not completed work',['Loader','Wait','ClockBusy','TimeLeft'],
        sample('Loader · XS / S / M / L fixed boxes','<div class="inline" style="gap:28px">'+''.join(f'<div style="text-align:center"><span style="display:inline-flex;align-items:center;justify-content:center;width:{s}px;height:{s}px">{icon("leaf",leaf)}</span><p class="caption">{name} · {s}px</p></div>' for name,s,leaf in [('XS',14,9),('S',20,13),('M',30,15),('L',44,24)])+'</div><hr>'+inline(icon('leaf'),'<span>Waiting</span>',icon('leaf'),'<span>Settling</span>',icon('leaf'),'<span>Still</span>'),
            'These are distinct phases of indeterminate loading paint, not an inferred task-progress sequence.')
        + sample('Wait / ClockBusy / reduced motion',stack(inline('<span class="caption">Before reveal delay</span>','<span style="width:20px;height:20px;display:inline-block"></span>'),inline(icon('leaf'),'<span>Loading sessions…</span>'),inline(icon('leaf'),'<span>Still leaf · same status text</span>')),
            'Reserved space avoids button shifts. Reduced motion keeps a stable mark and truthful words.')
        + sample('Expiry hairline · running, paused, persistent',stack('<div class="option"><strong>Session moved</strong><p>Undo is available while this announcement stands.</p><div class="expiry"></div></div>',
            '<div class="option"><strong>Pointer over announcement</strong><p>Expiry paused</p><div class="expiry" style="width:38%"></div></div>',
            '<div class="option"><strong>Decision needed</strong><p>Persistent: no expiry bar</p></div>'),
            'TimeLeft is a shrinking 2px lifetime indicator, never a percentage label. Reduced motion steps the bar once a second.')
        + sample('Measured resource progress · a separate specimen',stack(progress(42,'Update download'),'<p class="caption">8.4 MB of 20 MB · supplied by the downloader</p>'),
            'A native progress element demonstrates an intentional resource-progress exception, not a new public kit component.')),
    section('Time is position',['HourRail','TimeBand'],
        sample('Hour rail / now line / authored bands','<div class="timeline"><div class="time-row"><span class="time-label">09:00</span><div class="block">Design review · 30m</div></div><div class="time-row"><span class="time-label">10:00</span><div class="block worker">Authentication check · 45m</div></div><div style="height:2px;background:var(--plum);position:relative"><span class="caption" style="position:absolute;left:-63px;top:-8px">10:24</span></div><div class="time-row"><span class="time-label">11:00</span><div class="block proposed">Proposed review block</div></div><div class="time-row"><span class="time-label">12:00</span></div></div>',
            'HourRail and TimeBand preserve the author’s bounds, duration and current-time marker. A schedule is not a leaf’s contour.')
        + sample('Selected / proposed / narrow bands','<div class="phone"><div class="block selected">Review queued PRs<br><small>11:00–11:30 · selected</small></div><div class="block proposed" style="margin-top:10px">Move to 11:30–12:00</div>'+actions(button('Review changes',size='touch'))+'</div>',
            'Selection and proposal are independent from station association and lifecycle status.')),
    section('Specialist surfaces retain their contract',[],
        sample('Terminal ANSI + zoomable monospace','<div class="terminal"><span class="ansi-green">$</span> bun test auth\n<br><span class="ansi-blue">auth/callback.test.ts</span><br><span class="ansi-green">✓ preserves redirect state</span><br><span class="ansi-amber">1 skipped</span><br>2 passed · 1 skipped</div>'+actions(button('Smaller','quiet','zoom-out',size='sm'),button('Larger','quiet','zoom-in',size='sm')),
            'Terminal is not a public kit export. Keep ANSI meaning and text metrics; only shell chrome adopts the new controls.')
        + sample('Native and vendor geometry',stack(field('Devbox port','3000',kind='number'),select('Appearance',['System','Light','Dark'],'System'),'<div class="option"><strong>QR pairing specimen boundary</strong><p>Keep the actual generated QR black-and-white, square, and surrounded by its required quiet zone. Pairing uses QR and native Scan; no manual code entry is introduced.</p></div>'),
            'Native input/select semantics, real QR data and editor internals are intentional exceptions, not omissions to recolour.')),
    ],
    'Island IslandRule IslandSwatch IslandKey IslandVerb ToolStrip ToolGlyph BoardTabs ZoomPill Presence Dock LinkedCard Loader Wait ClockBusy TimeLeft HourRail TimeBand',
    ['board.tsx','icons.tsx','loader.tsx','time-left.tsx','time-rail.tsx','rows.tsx','../../boards/src/board-palette.ts'],hue='sage')

(ROOT/'kit-boards.json').write_text(json.dumps(BOARDS, indent=2)+'\n')
print(json.dumps({'boards':len(BOARDS),'sections':sum(x['section_count'] for x in BOARDS),'public_names':len(set(n for x in BOARDS for n in x['public_names']))},indent=2))
