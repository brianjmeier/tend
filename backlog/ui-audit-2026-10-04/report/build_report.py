from pathlib import Path
import hashlib
import html
import json
import re
import subprocess
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent
REPO = '/Users/brianmeier/dev/tend'
COMMIT = '4c95ba1a47f6cd7d73864cbe64d9f3ea74f5ee47'

def read(name):
    return json.loads((ROOT / name).read_text())

def write_json(name, value):
    (ROOT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')

library = json.loads((ROOT.parent / 'design-fieldnotes/library.json').read_text())
review = read('reviews/astra-ia.json')
skills = read('reviews/skill-assessments.json')['assessments']
source_map = read('reviews/coverage-map.json')
provenance = read('build-provenance.json')
captures = read('captures.json')
remaining_plan = read('reviews/remaining-flow-plan.json')
for item in remaining_plan['flows']:
    for ref in item['sourceRefs']:
        ref['reference'] = str(Path(ref['path']).relative_to(remaining_plan['sourceRoot'])) + ':' + str(ref['line'])

# This ledger records task families, not a claim that dynamic branches were tested.
families = [
    ('shell', 'Home, station picker and global search', [], 'pending', 'Home, search results/no match, station picker, keyboard return/focus.'),
    ('shell', 'Sidebar, health and machine disclosures', ['067-001-day-main', '067-006-workers-main'], 'partial', 'Visible sidebar only; hover/focus, collapse, retry and recovery still need inspection.'),
    ('shell', 'Tabs, page menus, history and pane navigation', ['067-002-day-page-menu'], 'partial', 'Day page menu captured; other page/tab/session menus, history, split and close paths pending.'),
    ('shell', 'Archive, restore, terminal take-over and window menus', [], 'pending', 'Inspect read-only entries and confirmation boundaries; do not alter existing sessions.'),
    ('settings', 'Appearance', [], 'pending', 'Theme, type/scale, motion and persistence controls; source inventory available.'),
    ('settings', 'Stations', [], 'pending', 'All eight entries, schema Configure, authored More settings, source/reload and error states.'),
    ('settings', 'Agents', [], 'pending', 'Program/provider/model/effort/account, station overrides, unknown model, fallback and host scope.'),
    ('settings', 'Credentials', [], 'pending', 'Machine/account scope, add/edit/remove forms and refusal; never grant or expose secret values.'),
    ('settings', 'Phone / connections', [], 'pending', 'Gateway, paired devices, code/QR, connection recovery; enrollment is a persistent grant.'),
    ('settings', 'Machines', [], 'pending', 'Local/remote state, configure/retry and failure explanation.'),
    ('settings', 'Keyboard', [], 'pending', 'Shortcut groups, discoverability and actual focus/keyboard behavior.'),
    ('settings', 'Updates', [], 'pending', 'Current version, update state and confirmation; do not install an update.'),
    ('day', 'Work landing and Today rail', ['067-001-day-main'], 'partial', 'Top-level Goals, Needs you, Today, Later and Log visible; zoom/scroll/block gestures pending.'),
    ('day', 'Goal creation and editing', ['067-005-day-add-goal'], 'partial', 'Empty Add Goal draft captured; visible commit, repository popup and edit/cancel paths require replay.'),
    ('day', 'Day menu and configuration', ['067-002-day-page-menu', '067-003-day-settings-inline', '067-004-day-settings-scroll'], 'partial', 'Menu, schema middle and settings→work continuation captured. Form top, calendars and reach disclosures pending.'),
    ('day', 'Needs you details, row menus and scheduling', [], 'pending', 'Read complete rationale, original/replacement span and menus. Take/skip/replan actions remain unexecuted.'),
    ('day', 'Calendars, meetings and assistant permissions', ['067-003-day-settings-inline', '067-004-day-settings-scroll'], 'partial', 'Partial settings view. Connection, group expansion and capability semantics pending; no permissions changed.'),
    ('day', 'Log, report, catch-up and Later planning', [], 'pending', 'Read existing report/detail and inspect planning form without submitting live work.'),
    ('day', 'AFK, Night and Wrap up outcomes', [], 'guarded', 'Current controls visible; executing changes workflow behavior. Source-only until safe fixture evidence.'),
    ('workers', 'Roster and pending questions', ['067-006-workers-main'], 'partial', 'Needs you and Done roster captured. Full question, nested groups, scroll and request detail pending.'),
    ('workers', 'Grouping, folders, filters and row menus', [], 'pending', 'Inspect every offered grouping/folder/selection/session menu; avoid live archive/move/rename.'),
    ('workers', 'Configure and New worker intake', [], 'pending', 'Authored settings and intake/draft states pending. Opening New worker may create a durable draft.'),
    ('workers', 'Draft rest/revive/send, refusal and retry', [], 'guarded', 'Requires a disposable worker or isolated real daemon state; no live work submission claimed.'),
    ('prs', 'List, filter/count scope and status strips', ['067-007-prs-main'], 'partial', 'Landing captured; filter menu, stages, long titles and scroll pending.'),
    ('prs', 'PR desk, review/fix worker and menus', [], 'pending', 'Read existing details/worker conversation and menu boundaries; no Post/Push/Merge.'),
    ('prs', 'Review/Fix automation and action outcomes', [], 'guarded', 'Source-only; live automation, repository mutation and external publication deliberately not executed.'),
    ('backlog', 'List, Now/Next and filter scope', ['067-008-backlog-main'], 'partial', 'Landing captured; Filters command center, nested facets and filtered empty/results pending.'),
    ('backlog', 'Ticket/project/refinement desks and map', [], 'pending', 'Read existing ticket/spec/project/map destinations and contextual menus.'),
    ('backlog', 'New ticket, Spec/Start and lifecycle', [], 'guarded', 'Inspect entry/form boundaries where reversible; submit/spec/start require safe fixture evidence.'),
    ('shells', 'Resting shell list and intake', ['067-009-shells-main'], 'partial', 'Resting row captured; Open shell form and machine selection pending, no shell started.'),
    ('shells', 'Terminal, attachment and session menus', [], 'pending', 'Read-only terminal/attachment navigation and controls pending.'),
    ('tunnels', 'Empty state and port intake', ['067-010-tunnels-main'], 'partial', 'Empty state captured; both Open tunnel entry points, port form and menus pending.'),
    ('tunnels', 'Live tunnel, close and refused connection', [], 'guarded', 'No live tunnels exist in captured state. Stop/start/error outcomes need a safe fixture.'),
    ('retrospective', 'Run list, finding detail and report', ['067-011-retrospective-main'], 'partial', 'Landing captured; full finding and existing report Open pending.'),
    ('retrospective', 'Configure, menu and Run', [], 'pending', 'Settings/menu pending; no analysis run started.'),
    ('pantry', 'Owned databases and stray stacks', ['067-012-pantry-main'], 'partial', 'Empty owned resources and mixed stray resources captured; details/configuration pending.'),
    ('pantry', 'Start/Stop confirmation and failures', [], 'guarded', 'No database/container changed. Confirm target, ownership and action consequence in safe state.'),
    ('chat', 'Conversation navigation and transcript states', [], 'pending', 'Existing working/settled/resting/needs-you/broken sessions, mail, questions, code/diff and scroll.'),
    ('chat', 'Composer, model/effort/account and attachments', [], 'pending', 'Read-only menus, empty/disabled composer, attachment chooser and focus; no chat sent.'),
    ('chat', 'Submit, abort, permission and refusal outcomes', [], 'guarded', 'Use a disposable conversation; never approve a real permission or send unrequested work.'),
    ('files', 'Tree, root/path, filter, Find and file modes', [], 'pending', 'Existing worker tree, expand/collapse, breadcrumbs, file view and search; current focus code changed.'),
    ('files', 'Changes, edit/save/conflict and resource menus', [], 'guarded', 'Inspect current menus first. Edit/save/conflict/share need a disposable file and exact comparison basis.'),
    ('boards', 'Board selection, toolbar and view navigation', [], 'pending', 'Global board vs session whiteboard, pan/zoom/mode, presence, menus and library.'),
    ('boards', 'Selection, object menus, carry and sharing', [], 'guarded', 'Live board mutation avoided. Use a disposable board for gestures/undo/drop/retry and agent sharing.'),
    ('mobile', 'Current Tend on iPhone emulator', [], 'blocked', 'Mac locked. Existing simulator shell is build1098; current1109 shell not established. No Tend phone pixels accepted.'),
    ('mobile', 'Current Tend on iPad emulator', [], 'blocked', 'Mac locked. Current Tend iPad not opened; no tablet flow or touch behavior claim.'),
    ('mobile', 'Pairing, offline, keyboard, orientation and touch alternatives', [], 'blocked', 'Needs current emulator UI and an authorized existing enrollment or explicit approval for a new grant.'),
]
flow = [dict(id=f'flow-{i:02}', area=a, title=t, evidenceRefs=e, status=s, remaining=r) for i,(a,t,e,s,r) in enumerate(families,1)]
if (ROOT / 'flow-overrides.json').exists():
    overrides = read('flow-overrides.json')
    for item in flow:
        item.update(overrides.get(item['id'], {}))
write_json('flow-coverage.json', flow)

findings = review['findings'] + [f for f in review['visual_findings'] if f['id'] != 'VIA-04']
for f in findings:
    f['kind'] = 'Architecture' if f['id'].startswith('IA') else 'Visual / interaction'
    f['status'] = 'Observed composition' if any(e['type']=='screenshot' for e in f['evidence']) else 'Source-only proposal'
    if f['id']=='VIA-03': f['status']='Hypothesis to test'
    f['priority'] = 'First' if f['id'] in ['IA-01','IA-02','VIA-05','VIA-06'] else 'Next'
findings.append({
    'id':'UI-01','title':'Give Goal drafts visible commit and cancel actions',
    'kind':'Visual / interaction','status':'Observed composition + source','priority':'First',
    'observation':'The Add Goal state shows an input and repository picker without a visible Add or Cancel. Source commits on Enter and discards the draft when focus leaves the group. Editing and time-block drafts similarly rely on keyboard shortcuts.',
    'evidence':[{'type':'screenshot','id':'067-005-day-add-goal','build':'0.0.1-alpha.67'}, {'type':'source','commit':COMMIT,'reference':'examples/stations/brian/stations/day/tend.view.tsx:242'}, {'type':'source','commit':COMMIT,'reference':'examples/stations/brian/stations/day/tend.view.tsx:184'}],
    'proposal':'Add explicit Add/Save and Cancel next to the draft; preserve Enter/Escape and a short keyboard hint. A click or tap outside should not silently destroy substantive text. Keep pending/refused text attached to the draft until the operation resolves.',
    'destination_owner':'Day authored fields; shared kit can supply a reusable compact edit pattern.',
    'tradeoffs':'Extra controls consume width; narrow layouts can put actions on a second line. Changing blur behavior requires an explicit dirty-draft policy.',
    'risks':'No live Goal was submitted or changed. Touch keyboard behavior remains untested; source confirms event handlers, not a successful task.',
    'confidence':'High for visible absence and source handlers; actual abandonment impact unmeasured',
    'skill_ids':['component-states','hidden-ui','mobile-navigation','intent-and-flow'],
    'falsifiable_verification':['With pointer and touch, enter a Goal, choose a repository, commit and see the saved result. Enter and Escape remain functional.', 'Click outside with unsaved text, then return. The preservation/discard result agrees with the visible promise; refusal retains typed text.']
})

for c in captures:
    c['file'] = 'screenshots/' + Path(c['path']).name
    c['axFile'] = re.sub(r'\.(?:png|jpe?g)$', '.txt', c['file'])
    c['sha256'] = hashlib.sha256((ROOT/c['file']).read_bytes()).hexdigest()
    c['flows'] = [f['id'] for f in flow if c['id'] in f['evidenceRefs']]
    c['areas'] = sorted({f['area'] for f in flow if c['id'] in f['evidenceRefs']})
    if not c['areas']: c['areas'] = ['mobile' if c['id'].startswith('mobile-') else 'shell']
    c['health'] = 'Connection blocked; renderer flow not reached.' if c['id'].startswith('mobile-') else 'Observed state; outcome coverage is listed in the linked flows.'

source_targets = set()
for item in findings:
    for e in item['evidence']:
        if e['type']=='source': source_targets.add((e.get('commit',COMMIT),e['reference'].split(':')[0]))
for item in review.get('destination_migration',[]):
    for ref in item['sourceRefs']:source_targets.add((COMMIT,ref.split(':')[0]))
for item in skills:
    for ref in item.get('sourceRefs',[]):
        if isinstance(ref,str): source_targets.add((COMMIT,ref.split(':')[0]))
for record in source_map['source_records']:source_targets.add((COMMIT,record['path']))
for item in remaining_plan['flows']:
    for ref in item['sourceRefs']:
        source_targets.add((COMMIT, ref['reference'].split(':')[0]))
source_links={}
source_style='body{font:14px/1.6 ui-monospace,SFMono-Regular,monospace;margin:0;color:#e9ebed;background:#16191e}header{padding:24px;background:#23272e;position:sticky;top:0}a{color:#9fc9fe}h1{font:20px system-ui;margin:8px 0}p{margin:4px 0}table{border-collapse:collapse;width:100%}td{vertical-align:top;padding:0 14px;white-space:pre}td:first-child{user-select:none;text-align:right;width:50px;color:#777}tr:target{background:#403616}code{font:inherit}'
for commit,path in sorted(source_targets):
    result=subprocess.run(['git','-C',REPO,'show',f'{commit}:{path}'],capture_output=True,text=True)
    if result.returncode: continue
    token=hashlib.sha256(path.encode()).hexdigest()[:12]
    target=Path('sources')/commit[:8]/f'{token}.html'
    (ROOT/target).parent.mkdir(parents=True,exist_ok=True)
    rows=''.join(f'<tr id="L{i}"><td><a href="#L{i}">{i}</a></td><td><code>{html.escape(line)}</code></td></tr>' for i,line in enumerate(result.stdout.splitlines(),1))
    (ROOT/target).write_text(f'<!doctype html><html lang="en"><meta charset="utf-8"><title>{html.escape(path)}</title><style>{source_style}</style><header><a href="../../index.html#evidence">← Audit</a><h1>{html.escape(path)}</h1><p>Repository source • {commit}</p><p>Implementation evidence; runtime execution is separately recorded.</p></header><table>{rows}</table></html>')
    source_links[f'{commit}:{path}']=str(target)

data={
    'title':'Tend • Interface & information architecture audit',
    'generatedAt':datetime.now(timezone.utc).isoformat(),'status':'In progress — live flow capture resumed',
    'build':'0.0.1-alpha.67','commit':COMMIT,'provenance':{k:v for k,v in provenance.items() if k!='results'},
    'remainingFlowPlan':remaining_plan,'captures':captures,'findings':findings,'flows':flow,'skills':skills,'librarySkills':library['skills'],
    'destinations':review['destination_migration'],'positives':review['positive_observations'],
    'challenges':review['independent_challenges'],'landingNotes':review['remaining_landing_review'],
    'buildDelta':review.get('build_delta_review',{}),'sourceMap':source_map,'sourceLinks':source_links,
    'mobileProvenance':read('mobile-build-provenance.json'), 'checks':library['checks'], 'reviewer':'Primary audit + Astra Medium independent second opinion',
    'limits':[
        'Desktop evidence is current alpha.67. QA iPhone shell1109 was built from exact4c95 source and opened. Current launcher evidence does not establish connected mobile renderer behavior. Superseded alpha.66 and mobile1098 image/TXT files were deleted; hash ledgers are retained.',
        'Installed core files match the 4c95ba1 installation ledger. Source references to authored stations describe repository examples; daily-driver authored copies were not compared directly.',
        'Source branches enumerate candidate controls and states. They are not evidence that those flows were exercised.',
        'All twelve discovered station landing pages and all eight general settings categories are captured. Worker chat, file browsing/Find, board navigation and selected menus have current evidence. The flow ledger names remaining branches.',
        'Screenshots cannot establish contrast conformance, hit target dimensions, screen reader support, motion quality or task completion.',
        'Live workflow actions, sending messages, permission grants, resource Stop, archive/delete, update installation and external publishing were not executed.',
        'Computer use resumed after memory interruption; desktop Retry restored the renderer. Mobile enrollment requires explicit approval for a new persistent device grant; confirmation remains pending.'
    ]
}
write_json('audit.json',data)
write_json('source-links.json',source_links)
payload=json.dumps(data,ensure_ascii=False).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
template=(ROOT/'report-template.html').read_text()
(ROOT/'index.html').write_text(template.replace('__AUDIT_DATA__',payload))
print(json.dumps({'html':str(ROOT/'index.html'),'screenshots':len(captures),'skills':len(skills),'findings':len(findings),'flowFamilies':len(flow),'sourceFiles':len(source_links)},indent=2))
