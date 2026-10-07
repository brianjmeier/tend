"""Source-grounded support-station and platform design boards; no application code."""
from pathlib import Path
import json
from specimen import section, sample, row, button, actions, field, select, switch, plate, notice, empty, menu, prose, state, chip, codeblock, icon, avatar, write_board, esc

ROOT = Path(__file__).parent
results = []

def stack(*items):
    return '<div class="stack">' + ''.join(items) + '</div>'

def inline(*items):
    return '<div class="inline">' + ''.join(items) + '</div>'

def heading(title, glyph, facts="", controls=""):
    return '<div class="inline">' + icon(glyph,20) + f'<strong class="large">{esc(title)}</strong><span class="spacer"></span>' + controls + '</div>' + (f'<p class="caption" style="margin-top:7px">{esc(facts)}</p>' if facts else '')

def empty_icon(title, glyph, text="", controls=""):
    return empty(title,text,controls).replace(icon('circle-dashed',24),icon(glyph,24))

def icon_button(label,glyph,size=44):
    return f'<button type="button" class="icon-press" aria-label="{esc(label)}" style="width:{size}px;height:{size}px">'+icon(glyph,20)+'</button>'

def phone(body):
    return '<div class="phone" style="margin:auto">' + body + '</div>'

def wordmark():
    return inline(icon('leaf',24),'<span class="wordmark">Tend</span>')

def intake(title, body, controls, refusal=""):
    return stack(inline(f'<strong>{esc(title)}</strong>','<span class="spacer"></span>',button('Close','ghost','x')),body,notice(refusal,tone='error') if refusal else '',actions(*controls))

def save(name,title,intro,sections,hue,names,paths):
    sections = [item.replace(state('Running'),state('Running','green')) for item in sections]
    record = write_board(name,title,intro,''.join(sections),hue,public_names=names,source_paths=paths)
    record['owner'] = 'station-support'
    record['state_examples'] = 'Static visual specimens; no SDK calls or workflow execution'
    results.append(record)

# Shells
shell_rows = ''.join([
    row('Review sandbox','Devbox · opened 12m ago','settled',actions(button('Open beside','ghost','columns2'),button('More','ghost','ellipsis')),chips=('dev-example',),leading=icon('terminal')),
    row('Release smoke','Devbox · opened 1h ago','settled',button('More','ghost','ellipsis'),chips=('dev-example',),leading=icon('terminal')),
    row('Old build','Devbox · opened yesterday','resting',button('More','ghost','ellipsis'),chips=('dev-example',),leading=icon('terminal')),
])
shell_sections = [
    section('Open a shell',['ShellsView','RegionIntake','IntakeField','Chip','Press'],
        sample('Intake · open',intake('Open shell',stack('<span class="caption">Machine</span>',inline(chip('Devbox'),'<span class="caption">Login shell</span>')),[button('Open shell','primary','terminal')]),'Machine is a fixed Devbox chip in this authored view, not a machine picker.') +
        sample('Region title action · intake closed',heading('Shells','terminal','3 sessions · 2 live',button('Open shell','primary','plus')),'The same station action opens the intake. No model or program selector is authored here.')),
    section('Sessions remain visible',['Plate','Row','StateWord','SessionMenu'],sample('Alive / resting / station-scoped rows',plate('Shells',shell_rows,'3'),full=True),'Alive login shells are authored as settled; dead shells remain as resting rows.'),
    section('Inline names and navigation',['RowEditing','IntakeInput','useSessionRename'],
        sample('Editing the row name',stack(field('Shell name','Release smoke'),inline(chip('dev-example'),state('settled'),'<kbd>Enter</kbd><small>commit</small><kbd>Esc</kbd><small>cancel</small>')),'The name is trimmed. Empty text cancels the write; this inline hook does not surface a refusal banner.') +
        sample('Open in place / beside / new tab',stack(row('Review sandbox','dev-example · 12m','settled',actions(button('Open beside','quiet','columns2'),button('More','ghost','ellipsis')),leading=icon('terminal')),inline('<kbd>⌘</kbd><small>+ click opens a new tab</small>')))),
    section('Pending and refused intake',['RegionIntake','Press','Refusal'],
        sample('Opening · submission held',intake('Open shell',inline(chip('Devbox')),[button('Open shell','primary','terminal',busy=True),button('Cancel','quiet')])) +
        sample('Action refusal · intake retained',intake('Open shell',inline(chip('Devbox')),[button('Open shell','primary','terminal')],'The station “shells” is unavailable.'),'Example speakable action refusal; the user can retain the intake and retry.')),
    section('Session overflow',['Menu','SessionMenuVerbs'],
        sample('Desktop session menu',menu([{'label':'Rename','key':'R'},'Copy session id',{'separator':True},{'label':'Open beside','key':'⌘\\'},{'label':'Open below','key':'⌘⇧\\'},{'label':'Open board','key':'B'},'Move to…',{'separator':True},{'label':'Archive','key':'⌘E'}])) +
        sample('Resting phone session menu',menu(['Rename','Copy session id','Open board','Move to…',{'separator':True},'Archive','Revive']),'Phone menus omit split placements; revive is present only for resting sessions.')),
    section('Terminal handoff and recovery',['Stage','TerminalAttachmentPanel','HeaderState'],
        sample('Live login shell', '<div class="terminal"><span class="ansi-green">brian@dev-example</span>:<span class="ansi-blue">~/workspace</span>$ pwd<br>/home/brian/workspace<br>$ <span style="border-left:2px solid #e4dce9">&nbsp;</span></div>','The terminal is unrestricted shell output, using its own semantic ANSI palette.') +
        sample('Resting / waking / failed revive',stack(empty_icon('resting','terminal',controls=actions(button('Revive','primary','play'))),inline(icon('loader-circle'),'<span class="muted">opening</span>'),notice('Tend could not wake this session.',tone='error')),'Distinct visual states shown together for comparison; the runtime displays one at a time.')),
]
save('15-shells.html','Shells · sessions and terminal handoff','A plain login shell, opened deliberately. Session rows, inline naming and terminal recovery use the existing session machinery.',shell_sections,'neutral',['ShellsView','RegionIntake','IntakeField','Chip','EmptyState','Plate','Row','Press','TerminalAttachmentPanel'],['examples/stations/brian/stations/shells/tend.view.tsx','examples/stations/brian/stations/shells/station.ts','examples/stations/brian/stations/shells/lib/session-rename.ts','packages/renderer/src/shell/menus.ts','packages/renderer/src/boards/Stage.tsx','packages/renderer/src/platform/TerminalAttachmentPanel.tsx'])

# Tunnels
port_field = lambda value,reason='': field('Devbox port',value,reason=reason,placeholder='3000')
tunnel_rows = ''.join(row(f'http://localhost:{port}',f'ssh PID {pid}',buttons=button('Close','quiet',size='sm'),chips=(f':{port}',),leading=icon('cable')).replace(f'<strong>http://localhost:{port}</strong>',f'<a href="#tunnel-{port}">http://localhost:{port}</a>') for port,pid in [(3000,18420),(54321,18741)])
tunnel_sections = [
    section('Port intake',['TunnelsView','RegionIntake','IntakeField','IntakeInput'],
        sample('Empty input · submit disabled',intake('Open tunnel',port_field(''),[button('Open tunnel','primary','plus',disabled=True)])) +
        sample('Valid port · ready to submit',intake('Open tunnel',port_field('3000'),[button('Open tunnel','primary','plus')]),'The numeric value goes to open { port }; success closes the intake and clears only the submitted value.')),
    section('Validation and refusal stay at the field',['IntakeInput','Refusal','Press'],
        sample('Invalid retained value', '<div class="invalid">'+intake('Open tunnel',port_field('1023'),[button('Open tunnel','primary','plus',disabled=True)])+'<span class="reason">Enter a port from 1024 to 65535.</span></div>','Blank is not marked invalid. Words, fractional values and out-of-range integers cannot submit.') +
        sample('Valid input · refused open',intake('Open tunnel',port_field('3000'),[button('Open tunnel','primary','plus')],'Port is already in use'),'The refusal is in the intake, not duplicated in a top-level banner.')),
    section('Forwarded ports',['Plate','Link','Chip','Tip'],
        sample('Tunnels up',plate('Tunnels',tunnel_rows,'2',button('Refresh','quiet','refresh-cw',size='sm')),full=True) +
        sample('No tunnels up',empty_icon('No tunnels up','cable',controls=actions(button('Open tunnel','primary','plus',size='sm'))),full=True),'The URL opens the forwarded localhost service; the port chip’s tooltip names the SSH PID.'),
    section('Work in progress',['Press','RegionActions'],
        sample('Closing one port',plate('Tunnels',row('http://localhost:3000','ssh PID 18420',buttons=button('Working…','quiet',disabled=True),chips=(':3000',)) + row('http://localhost:54321','ssh PID 18741',buttons=button('Close','quiet',disabled=True),chips=(':54321',)),'2',button('Refresh','quiet','refresh-cw',disabled=True))) +
        sample('Opening · current port retained',intake('Open tunnel',port_field('3000'),[button('Open tunnel','primary','plus',busy=True),button('Refresh','quiet','refresh-cw',disabled=True)]),'An older successful open does not erase a newly typed replacement port.')),
    section('Local script and remote mailbox failures',['Banner','RegionActions'],
        sample('Tunnel script unavailable',stack(notice('The tunnel script could not be read.',tone='lost',controls=button('Retry','quiet','refresh-cw')),empty_icon('No tunnels up','cable',controls=actions(button('Open tunnel','primary','plus',size='sm'))))) +
        sample('Remote mailbox unreachable',notice('The devbox mailbox could not be read.','Retrying after 14:40.',tone='warning'),'The runtime uses a warning banner with retry time in its tooltip, while local tunnels can remain visible.') +
        sample('Close / list action refused',notice('Could not stop the tunnel process.',tone='lost'),full=True),'Draw-null uses empty rows; unavailable/loading framework chrome is distinct from these authored failures.'),
    section('Devbox request outcomes',['Plate','Chip','Tip'],sample('Opened, closed and refused',plate('Devbox requests',
        row('open 3000','http://localhost:3000 reaches the devbox service',chips=(('opened','neutral'),'open 3000'))+
        row('close 54321','Tunnel stopped',chips=(('closed','neutral'),'close 54321'))+
        row('open 80','Enter a port from 1024 to 65535.',chips=(('refused','red'),'open 80')),'3'),full=True),'Request text and message are shown; there is no extra timestamp column or mailbox editor.'),
]
save('16-tunnels.html','Tunnels · port forwarding and explicit failures','Port inputs, local tunnel rows and remote request outcomes. The optional subtitle helper is not exported by the current authored view and is not presented as wired UI.',tunnel_sections,'neutral',['TunnelsView','RegionIntake','IntakeField','IntakeInput','Banner','Plate','Link','Chip','Press','Tip'],['examples/stations/brian/stations/tunnels/tend.view.tsx','examples/stations/brian/stations/tunnels/tend.view.test.tsx','examples/stations/brian/stations/tunnels/tend.station.ts','examples/stations/brian/stations/tunnels/controller.ts','examples/stations/brian/stations/tunnels/presentation.ts'])

# Pantry
instance=lambda ident,status,mode='shared',error='': stack(inline(chip(ident),chip(status,{'starting':'amber','ready':'green','stopped':'neutral','failed':'red'}[status]),chip(mode),chip('e438a21')),f'<span class="mono muted">http://127.0.0.1:55001</span>' if status=='ready' else '',f'<span class="reason">{esc(error)}</span>' if error else '')
lease=lambda holder,since,word='',busy=False: row(holder,'since '+since+(' · '+word if word else ''),buttons=button('Release','quiet','x',busy=busy,size='sm'),chips=('workers',),indent=16)
pantry_sections = [
    section('Database instance lifecycle',['PantryView','DrawnInstance','Chip','Tip'],
        ''.join(sample(label,instance(ident,st,mode,error)) for label,ident,st,mode,error in [
            ('Starting · isolated','c312aa08','starting','isolated',''),('Ready · shared','cd061e4b','ready','shared',''),('Stopped · data retained','583cb5ed','stopped','shared',''),('Failed · error visible','bdd723d9','failed','isolated','The instance started but supabase status cannot read it.')]),columns=4,note='Only the currently rendered id, lifecycle, mode, digest, API URL and error are included. No extra dirty or idle badges are invented.'),
    section('Leases and release intents',['DrawnLease','useIntents','Press'],
        sample('Configured and configuring',plate('Databases · 1 of 15 running',instance('cd061e4b','ready')+lease('sess-a7f','13:01')+lease('sess-628','13:04','configuring'),'1')) +
        sample('Release pending · row remains',plate('Databases · 1 of 15 running',instance('cd061e4b','ready')+lease('sess-a7f','13:01','releasing',True),'1')),'Holder text is shortened; the tooltip retains station and full holder id. Release { lease } is the actual user action.'),
    section('Capacity and the waiting queue',['Plate','LeaseModeDrawn'],sample('Waiting for a database',plate('Waiting for a database',row('sess-32c','since 13:12',chips=('shared',))+row('sess-c19','since 13:14',chips=('isolated',)),'2'),full=True),'Capacity is shown by the running/max plate. Queue rows display holder, mode and since time; they are not provisioning forms.'),
    section('Stacks Pantry did not start',['Stray','useIntents','Press','Banner'],
        sample('Running stray · explicit stop',plate('Stacks Pantry did not start',row('legacy-preview','6 of 8 containers running',buttons=button('Stop','quiet','square',size='sm')),'1'))+
        sample('Stopping / stopped',plate('Stacks Pantry did not start',row('legacy-preview','stopping',buttons=button('Stop','quiet','square',busy=True,size='sm'))+row('older-preview','0 of 8 containers running',buttons=button('Stop','quiet','square',disabled=True,size='sm')),'2'))+
        sample('Stray discovery unavailable',notice('Could not read the Supabase container list.',tone='warning'),full=True),'Stop { project } stops running containers; it does not remove their data.'),
    section('Lately',['Plate','PantryEvent','Tip'],sample('Latest events · bounded to eight rows',plate('Lately',row('Lease released','13:17 · sess-a7f released cd061e4b')+row('Database ready','13:14 · cd061e4b is ready')+row('Database starting','13:12 · Preparing the isolated instance'),'3'),full=True),'The implementation renders time and event text with a tooltip, not an agent activity feed.'),
    section('Authored settings · the actual four inputs',['PANTRY_SETTINGS','StationSettings','IntakeInput','IntakeField'],
        sample('Configure Pantry',stack(select('Where Pantry runs — the machine Workers runs on',['local','dev-example'],'local'),field('Most databases running at once','15'),field('Supabase containers left out of every database','studio\nmeta\ninbucket\nanalytics\nvector\nimgproxy',multiline=True),field('The Supabase CLI Pantry runs','supabase'),actions(button('Save','primary','check'),button('Cancel','quiet'))))+
        sample('Invalid maximum · refusal preserves draft',stack('<div class="invalid">'+field('Most databases running at once','100')+'</div>',notice('Pantry\'s most databases running at once is a whole number from 1 to 99 — got “100”.',tone='error'),actions(button('Save','primary','check'),button('Cancel','quiet'))),'Maximum instances is a text setting, not an invented numeric stepper. List entries are one per line; the machine list comes from existing machines.')),
    section('Empty, unavailable and refused',['EmptyState','Banner','HeaderState'],
        sample('Empty / not yet drawn',empty_icon('No databases — a Worker’s `database` call starts one','package'),'There is no Create Database control on this page.')+
        sample('Retained pool · framework unavailable',stack(notice('Unreachable','The station connection is unavailable.',tone='lost',controls=button('Retry connection','quiet','refresh-cw')),plate('Databases · 1 of 15 running',instance('cd061e4b','ready'),'1')),'Unavailable is shared station chrome; existing source values can remain visible.')+
        sample('Release action refused',notice('No lease lease-a7f stands.',tone='lost'),full=True)),
]
save('17-pantry.html','Pantry · pool, leases and authored settings','Database capacity and owned leases, with explicit release and stray-stop controls. Requests from Workers start databases; no manual provisioning workflow is introduced.',pantry_sections,'sage',['PantryView','Plate','Chip','Banner','Press','StationSettings','IntakeField','IntakeInput','EmptyState'],['examples/stations/brian/stations/pantry/tend.view.tsx','examples/stations/brian/stations/pantry/view.ts','examples/stations/brian/stations/pantry/presentation.ts','examples/stations/brian/stations/pantry/settings.ts','examples/stations/brian/stations/pantry/station.ts','examples/stations/brian/stations/pantry/pool.ts','examples/stations/brian/stations/pantry/lib/pantry-protocol.ts','packages/kit/src/station-settings.tsx'])

# Retrospective
questions=['Another reviewer caught what we missed','A PR we pushed or approved introduced a bug','A decision we made alone did not hold','A builder reported a gap the spec should have covered','We were not aligned with what the ticket asked','We changed for a reviewer’s comment that was wrong','A fix blew past the scope of its ticket','A flow was awkward or went wrong']
def finding(severity,q,subject,what,since,discussion=''):
    tone={'High':'red','Medium':'amber','Low':'neutral'}[severity]
    return '<div style="display:grid;grid-template-columns:64px 40px 90px minmax(0,1.2fr) minmax(0,1fr) 95px;gap:10px;align-items:center;border-bottom:1px solid var(--line);padding:12px 0">'+chip(severity,tone)+f'<span title="{esc(questions[q-1])}">'+chip('Q'+str(q))+'</span>'+f'<span class="mono">{esc(subject)}</span><span>{esc(what)}</span><span class="caption">{esc(since)}</span>'+state(discussion,'green' if discussion in ['Discussing','Discussed'] else 'neutral')+'</div>'
edit_card=lambda copied=False,busy=False: stack('<span class="eyebrow">PROPOSED EDIT</span>','<strong>The evidence is thin.</strong>','<p class="prose muted"><s>Tests do not cover what changed, CI has not spoken, or the work could not be verified.</s></p>',prose('Tests do not cover what changed, CI has not spoken on main, or the work could not be verified.'),inline(chip('#5190'),chip('#5201')),actions(button('Copied' if copied else 'Copy','primary','copy'),button('Discard','danger','x',busy=busy)))
retro_sections = [
    section('Runs · empty and in progress',['RetrospectiveView','RunLine','RunPress','StateWord'],
        sample('First run',empty_icon('No retrospective yet','clock',controls=actions(button('Run','primary','play'))))+
        sample('Latest first · selected run',plate('Runs',row('2026-10-07','The worker is reading the ledger and what happened since.','Running',button('Open','quiet','terminal'),selected=True)+row('2026-10-06','3 findings','Reported')+row('2026-10-05','session no longer on the daemon','Gone'),'3',button('Run','quiet','play'))),'A run row selects it and opens its worker beside when it exists. Gone runs remain selectable, with no Open action.'),
    section('Reported findings',['FindingLine','SeverityChip','DiscussionWord','Tip'],sample('Ordered by severity, then question',plate('Findings',finding('High',2,'#5190','The bump broke the relay handshake','Reverted in #5203','Discussing')+finding('Medium',1,'#5172','The migration’s down step was missed','Caught in the next review','Discussed')+finding('Low',8,'THE-4290','The sidebar flow went wrong','The fold was reopened','Discussion gone'),'3'),full=True),'Subject, finding and later evidence are separate columns. The row opens the finding’s authored desk.'),
    section('The eight question chips',['QUESTION_WORD','Chip','Tip'],''.join(sample('Question '+str(q),inline(chip('Q'+str(q)),prose(text))) for q,text in enumerate(questions,1)),columns=4,note='The actual view defines Q1–Q8. Older action descriptions saying seven do not remove the eighth view state.'),
    section('Criteria proposals · Copy or Discard',['EditCard','Press','Tip'],
        sample('Standing proposal',edit_card())+
        sample('Copied / discard pending',edit_card(True,True))+
        sample('Discard refusal · tooltip', '<div title="Run run-7 proposes no edit 0.">'+edit_card()+'</div>','The existing discard refusal is a control tooltip, not an invented Apply dialog.')+
        sample('No proposals / all discarded',stack(prose('No edit proposed: the criteria held.'),prose('2 discarded.'))),'There is no Apply button on these cards. Copy makes proposal Markdown available; discard preserves the original filed report.'),
    section('Kept facts and friction reports',['KeptCard','FrictionCard','ImprovementCard'],
        sample('Kept · tagged evidence',stack('<span class="eyebrow">KEPT · 1</span>',prose('The relay handshake test is skipped on CI; a green run says nothing about it.'),inline(chip('acme/repo'),chip('relay'))))+
        sample('Station-specific friction',stack('<span class="eyebrow">FRICTION · PRS · 3 RECORDS</span>',prose('Review handoffs required reopening the same surface.'),'<hr><span class="eyebrow">PROPOSED IMPROVEMENT · PRS</span>','<strong>Keep the review handoff visible</strong>',prose('Show the settled answer beside the work it belongs to.'),inline(icon('check'),'<span class="caption">Lands only on your Allow, in Day’s Needs you under PRs.</span>')),'Improvement cards are readonly here. Their approval belongs to Day, not to a new Retrospective Apply control.')+
        sample('No findings / no kept facts',stack(prose('None: nothing in the window went wrong.'),prose('Nothing was missing.')),full=True)),
    section('Finding desk and first words',['Desk','FindingHead','FirstWords','Composer','Refusal'],
        sample('A finding without a discussion',stack(inline('<strong>Retrospective</strong>','<span class="muted">› Q2</span>','<span class="spacer"></span>',button('More','ghost','ellipsis')), '<span class="eyebrow">Q2 · A PR WE PUSHED OR APPROVED INTRODUCED A BUG</span>',inline(chip('High','red'),'<a href="#source-reference" class="mono">#5190</a>'),'<h3>The bump broke the relay handshake</h3>',prose('Reverted in #5203 a day later.'),'<span class="caption">Retrospective of 2026-10-06</span>','<div class="composer">'+field('Message','I think the down migration deserves its own check.',multiline=True)+actions(button('Send','primary','send'))+'</div>'),'The first message starts discussion; success clears the composer. No station-specific model picker is authored in this first-words form.')+
        sample('Busy and refused discussion',stack('<div class="composer">'+field('Message','Keep this question about the migration.',multiline=True)+actions(button('Send','primary','send',busy=True,disabled=True))+'</div>',notice('No finding run-6:f1.',tone='error'),menu(['Close'])))),
    section('Conversation continuation and recovery',['WorkerDesk','Conversation','Banner','EmptyState'],
        sample('Existing discussion · standard conversation',stack(inline(icon('message-circle'),'<strong>The bump broke the relay handshake</strong>',state('Discussing','green')), '<div class="turn user">Can we add a check for the down migration?</div><div class="turn agent">The reported regression makes that the first place to inspect.</div>','<div class="composer">'+field('Message','',placeholder='Message',multiline=True)+actions(button('Send','primary','send'))+'</div>'),'The real wrapper supplies FindingHead above the shared Conversation surface.')+
        sample('Finding / worker missing',stack(empty_icon('Finding run-6:f1 is not on the board','list',controls=actions(button('Back to the board','quiet','x'))),empty_icon('This worker is no longer on the board','terminal',controls=actions(button('Back to the board','quiet','x')))))+
        sample('Run action refused',notice('Retrospective could not read its saved ledger.',tone='lost',controls=button('Retry','quiet','play')),full=True),'Before draw, the authored body is blank; generic loading and unavailable chrome belongs to Tend.'),
]
save('18-retrospective.html','Retrospective · findings, proposals and discussion','A filed report stays inspectable. Findings open a discussion; criteria proposals are copied or discarded, and station improvements stay readonly until their existing approval owner answers.',retro_sections,'lavender',['RetrospectiveView','Desk','FindingHead','SeverityChip','DiscussionWord','StateWord','Chip','Press','Composer','Refusal','EmptyState'],['examples/stations/brian/stations/retrospective/tend.view.tsx','examples/stations/brian/stations/retrospective/region.tsx','examples/stations/brian/stations/retrospective/desk.tsx','examples/stations/brian/stations/retrospective/marks.tsx','examples/stations/brian/stations/retrospective/presentation.ts','examples/stations/brian/stations/retrospective/view.ts','examples/stations/brian/stations/retrospective/station.ts'])

# Platform companions
home_header=lambda: inline(wordmark(),'<span class="spacer"></span>',icon_button('Jump to…','search'),icon_button('Archive','archive'),icon_button('Settings','settings'))
phone_home=lambda body: phone(stack(home_header(),body))
navrows=plate('Shells',row('Review sandbox','dev-example','settled',leading=icon('terminal'))+row('Old build','dev-example','resting',leading=icon('terminal')),'2')+plate('Pantry',row('Pantry','3 of 15 databases running',leading=icon('package')))+plate('Retrospective',row('Retrospective','3 runs · last 2026-10-07',leading=icon('clock')))
def term(body,caption=''):
    return (f'<div class="caption" style="margin-bottom:8px">{esc(caption)}</div>' if caption else '')+'<div class="terminal">'+body+'</div>'
def keys(ready=True,armed=False):
    items=[button(label,'quiet',disabled=not ready,size='touch') for label in ['Esc','Tab','^C','↑','↓']]
    items += [button('Ctrl','accent' if armed else 'quiet',size='touch'),button('Keyboard','quiet','keyboard',size='touch')]
    return '<div class="terminal-bar">'+''.join(items)+'</div>'
pair_logo=lambda: '<div style="display:flex;justify-content:center;margin-bottom:24px">'+wordmark()+'</div>'
pair=lambda body:phone('<div style="padding:30px 6px;text-align:center">'+pair_logo()+stack(body,'<span class="mono muted">Settings › Connections on your computer</span>')+'</div>')
qr_path=ROOT/'assets/qr.svg'
qr=qr_path.read_text() if qr_path.exists() else ''
qr_card=stack('<span class="eyebrow">PAIRING QR</span>','<div style="width:136px;max-width:100%">'+qr+'</div>',prose('Scan this QR with the Tend app on your phone.'),actions(button('New QR','quiet','qr-code'))) if qr else stack('<span class="eyebrow">PAIRING QR</span>',prose('There is no pairing QR right now.'),actions(button('New QR','quiet','qr-code')))
platform_sections = [
    section('Phone Home · full-width navigation',['Sidebar','SidebarSection','Opening'],
        sample('Authenticated Home',phone_home(navrows),'Phone opens a full-width Home list. It is not a slide-over navigation drawer.')+
        sample('Opening / no stations',phone_home(stack(inline(icon('loader-circle'),'<span class="muted">Opening Tend…</span>'),empty_icon('No stations yet','leaf',controls=actions(button('New station…','primary','plus',size='touch'))))),'Opening and empty are separate runtime states displayed together here for comparison.')),
    section('Tablet navigation drawer',['Shell','Sidebar','PageHeader'],
        sample('Closed · stage remains visible','<div style="min-height:250px;background:var(--paper);padding:12px">'+actions(button('Sidebar','quiet','panel-left'))+'<div style="padding:45px 24px">'+heading('Shells','terminal','2 sessions · 1 live')+'</div></div>')+
        sample('Open · scrim and navigation column','<div style="position:relative;min-height:310px;background:#ddd8e1;border-radius:8px;overflow:hidden"><aside style="position:relative;width:260px;min-height:310px;background:var(--paper);padding:14px;box-shadow:6px 0 18px #29243012">'+wordmark()+navrows+'</aside></div>','Tablet-only slideOver. Toggle, outside scrim and left-edge swipe dismiss/open the same sidebar.')),
    section('Phone board plus conversation tray',['Stage','SheetSplit','SessionSurface'],
        sample('Closed transcript · composer tray',phone('<div class="chart-zone" style="min-height:180px">'+inline('<span class="shape">Inspect</span>',icon('arrow-right'),'<span class="shape">Check</span>')+'</div><div style="margin-top:-18px;position:relative;border-radius:16px 16px 0 0;background:var(--surface);border:1px solid var(--line);padding:12px">'+actions(button('Open the transcript','ghost','chevron-right'))+field('Message','',placeholder='Message',multiline=True)+'</div>'))+
        sample('Open transcript · bottom 70% tray',phone('<div class="chart-zone" style="min-height:105px">'+chip('Board stays underneath')+'</div><div style="position:relative;margin-top:-15px;border-radius:16px 16px 0 0;border:1px solid var(--line);background:var(--surface);padding:12px">'+actions(button('Close the transcript','ghost','chevron-down'))+'<div class="turn user">Please inspect the last test result.</div><div class="turn agent">The failing case is ready to compare with the implementation.</div>'+field('Message','',placeholder='Message',multiline=True)+'</div>'),'This bottom chat tray is separate from the tablet navigation drawer; Show chat restores a fully hidden tray.')),
    section('Terminal output and touch input',['TerminalAttachmentPanel','TerminalInputQueue'],
        sample('Ready · semantic ANSI',term('<span class="ansi-green">brian@dev-example</span>:<span class="ansi-blue">~/workspace</span>$ bun test<br><span class="ansi-green">✓ 18 passed</span><br><span class="ansi-amber">2 pending integration checks</span><br>$ <span style="border-left:2px solid #e4dce9">&nbsp;</span>')+keys(True))+
        sample('Connecting · keys disabled',stack(inline(icon('loader-circle'),'<span class="muted">opening</span>'),term(''),keys(False)))+
        sample('Ctrl next key · armed',term('$ <span style="border-left:2px solid #e4dce9">&nbsp;</span>')+keys(True,True))+
        sample('Closed / attach failed',stack(notice('closed · dev-example',tone='warning',controls=button('Retry','quiet','refresh-cw')),notice('attach failed · dev-example',tone='lost',controls=button('Retry','quiet','refresh-cw')),term('<span style="opacity:.5">Last terminal output remains visible.</span>'),keys(False))),'The terminal stays dark, mono and ANSI-based. No leafy chat or decorative agent treatment is applied to terminal output.'),
    section('Resting shell and revive',['Stage','EmptyState','Press','Banner'],
        sample('Resting',empty_icon('resting','terminal',controls=actions(button('Revive','primary','play'))))+
        sample('Waking',stack(inline(icon('loader-circle'),'<span class="muted">opening</span>'),term('')))+
        sample('Revive refused / session gone',stack(notice('Tend could not wake this session.',tone='error'),notice('This session left the board',tone='lost')),full=True)),
    section('QR-only mobile enrollment',['PairedRoot','MobilePairingScreen','PairingScreen','AppOutdated'],
        sample('Unpaired · scanner available',pair(stack(prose('Scan the pairing QR shown by Tend on your computer.'),button('Scan','primary','scan-line',size='touch'))))+
        sample('Opening camera / connecting',pair(stack(prose('Scan the pairing QR shown by Tend on your computer.'),button('Scan','primary','scan-line',disabled=True,size='touch'),inline(icon('loader-circle'),'<span class="muted">Opening camera…</span>'),inline(icon('loader-circle'),'<span class="muted">Connecting…</span>'))),'Two pending phases for comparison; they are not shown simultaneously at runtime.')+
        sample('Camera refusal',pair(stack(prose('Scan the pairing QR shown by Tend on your computer.'),button('Scan','primary','scan-line',size='touch'),'<p class="reason">The camera could not open.</p>')))+
        sample('App proof outdated',pair(prose('This phone’s Tend app is out of date. Update Tend on this phone, then open it again.')),'No manual code / URL form or retry button is invented. The native scanner itself is outside these JS specimens.')),
    section('Connections · devices, QR and trust',['PhoneSettings','PairingQr','KeyLine','Switch','Confirm'],
        sample('Reading / connections off',stack(switch('Allow connections',False,'Reading whether connections are allowed…'),inline(state('reading…','neutral')),switch('Allow connections',False,'Turn on to let paired phones reach this computer and to make a pairing QR.')))+
        sample('Connected · QR / no QR yet',stack(switch('Allow connections',True),state('connected · relay build alpha.75','green'),qr_card),'The QR, if present, uses a design-only payload and does not enroll a device.')+
        sample('Paired devices and convergence',stack(row('Brian’s phone','paired 2026-10-06 · local','connected',button('Revoke','ghost',size='sm')),row('Tablet','paired 2026-10-05','offline',button('Revoke','ghost',size='sm')),notice('Phone grants are pending on some machines.','An offline machine may still accept an earlier phone grant until it confirms this change.',tone='warning'),inline(chip('local · confirmed'),chip('dev-example · pending'))))+
        sample('Relay and key controls',stack(field('Relay','wss://relay.example/hosts'),'<span class="mono muted">yours</span>',inline('<span class="mono">key 8fa029c1…</span>',button('New key…','quiet')),prose('Every paired device will need to scan again.'),actions(button('New key','quiet'),button('Keep it','quiet'))))+
        sample('Revoke confirmation',stack('<h3>Revoke Brian’s phone?</h3>',prose('The device is removed here first. An offline machine may retain its old grant until it reconnects and confirms the removal. Pair it again by scanning a new QR.'),actions(button('Revoke','danger'),button('Cancel','quiet'))))+
        sample('Away link unavailable / operation refused',stack(state('connecting','amber'),state('away link unavailable','red'),notice('Connection status is unavailable.',tone='lost')))),
    section('Connection loss and keyboard clearance',['Shell','Banner','PhonePageViewport','NativeEditMenu'],
        sample('Retained stage · disabled after daemon loss',stack(notice('daemon lost','The local service could not be reached.',tone='lost',controls=button('Retry','quiet','refresh-cw')),'<div style="opacity:.6;pointer-events:none">'+plate('Shells',row('Review sandbox','dev-example','settled'))+'</div>'),'The retained stage is inert and dimmed; normal connection loss does not erase the device credential.')+
        sample('Build skew / restarted recovery',stack(notice('build skew','The client and daemon builds do not match.',tone='lost'),notice('daemon restarted','The local service stopped unexpectedly and was started again.',tone='warning',controls=button('Opening','quiet',busy=True))))+
        sample('Reduced visible viewport · focused input',phone(stack(heading('Session','message-circle'),'<div class="turn agent">The source is ready for your next message.</div>','<div style="outline:2px solid var(--focus);outline-offset:3px;border-radius:8px">'+field('Message','Keep these unsent words.',multiline=True)+'</div>',actions(button('Send','primary','send')))),'The entry adapts to VisualViewport and system insets, keeping the focused field visible. OS keyboard chrome and native edit menus remain platform-owned.')),
]
save('19-platform.html','Platform · phone, tablet, terminal and enrollment','Companion surfaces from the imported mobile and shared renderer paths. Existing navigation, terminal input and QR enrollment states remain distinct from station-specific controls.',platform_sections,'neutral',['PairedRoot','MobilePairingScreen','PairingScreen','AppOutdated','Sidebar','Shell','SheetSplit','SessionSurface','Stage','TerminalAttachmentPanel','PhoneSettings','PairingQr','KeyLine','Opening','Banner'],['apps/mobile/web/src/main.tsx','apps/mobile/web/src/PairedRoot.tsx','apps/mobile/web/src/MobilePairingScreen.tsx','apps/mobile/web/src/native-pairing.ts','apps/mobile/web/src/native-edit-menu.ts','packages/renderer/src/shell/PairingScreen.tsx','packages/renderer/src/shell/Sidebar.tsx','packages/renderer/src/shell/Shell.tsx','packages/renderer/src/sheet/SheetSplit.tsx','packages/renderer/src/sessions/SessionSurface.tsx','packages/renderer/src/boards/Stage.tsx','packages/renderer/src/platform/TerminalAttachmentPanel.tsx','packages/renderer/src/shell/PhoneSettings.tsx','packages/renderer/src/client/phone-page-viewport.ts','packages/renderer/src/client/use-phone-credential.ts'])

(ROOT/'station-support.json').write_text(json.dumps(results,indent=2)+'\n')
print(json.dumps(results,indent=2))
